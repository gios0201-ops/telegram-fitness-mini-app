// Хранилище РОСТ 2.0: все записи аккаунта в памяти + локальная база (Db).
// - commit(): проверка схемы → одна транзакция (сущности + очередь синхронизации) → только потом обновление памяти и UI.
//   Ошибка записи не меняет память: ложного успеха нет.
// - Идемпотентность: повтор той же записи (двойное нажатие, повторная доставка) ничего не меняет.
// - mergeRemote(): слияние версий с других устройств по ревизиям; одновременная правка одной записи → конфликт, а не «последний победил».
//   Версии группируются по записи и сравниваются со стабильным местным состоянием — результат не зависит от порядка страниц.
// - commit / mergeRemote / resolve выполняются строго по очереди (одна цепочка): облако не перетирает местную правку посреди записи.
// - suspendWrites(): на время удаления всех записей новые записи не принимаются, начатые — дожидаются.
import { useSyncExternalStore } from "react";
import type { Db, OutboxItem } from "./db";
import { CorruptionError, parseEntity, SCHEMA_VERSION, syncedCollections, validateData, type Collection, type Data, type Entity } from "./schema";

export type Change = { [C in Collection]: { c: C; id: string; d: Data<C> | null } }[Collection];

/**
 * Конфликт: local — версия, которая сейчас хранится на устройстве (на новом устройстве — предварительная, пока человек не выбрал),
 * remote и more — остальные конкурирующие версии. Ни одна версия не теряется.
 */
export type Conflict = { c: Collection; id: string; local: Entity; remote: Entity; more?: Entity[] };
export const conflictVersions = (c: Conflict) => [c.local, c.remote, ...(c.more ?? [])];

export class StoreError extends Error {}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** JSON с упорядоченными ключами: одинаковые данные с разным порядком полей считаются одинаковыми. */
export function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object")
    return `{${Object.keys(v as object)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(v) ?? "null";
}
const sameContent = (a: Entity, b: Entity) => !!a.del === !!b.del && (a.del ? true : canon(a.d) === canon(b.d));
const sig = (e: Entity) => `${e.rev}|${e.del ? 1 : 0}|${e.del ? "" : canon(e.d)}`;
const keyOf = (x: { c: string; id: string }) => `${x.c}/${x.id}`;
let seq = 0;
export function newId(prefix = "") {
  const rnd = crypto.getRandomValues(new Uint32Array(1))[0].toString(36).padStart(6, "0").slice(0, 6);
  return `${prefix}${Date.now().toString(36)}${(seq++ % 1296).toString(36).padStart(2, "0")}${rnd}`;
}

export class Store {
  private data = new Map<Collection, Map<string, Entity>>();
  private listeners = new Set<() => void>();
  private chain: Promise<unknown> = Promise.resolve();
  private version = 0;
  /** Причина, по которой записи сейчас не принимаются (удаление всех записей); после db.destroy — навсегда. */
  private lock: string | undefined;
  closed = false;
  conflicts: Conflict[] = [];
  /** Сколько записей ждут отправки в облако (обновляется после commit/ack). */
  pending = 0;

  private constructor(
    readonly db: Db,
    readonly dev: string,
    readonly readOnly = false,
  ) {}

  /** Открывает хранилище: читает и проверяет ВСЕ записи. Повреждённая запись — ошибка, а не пустой профиль. */
  static async open(db: Db, opts: { readOnly?: boolean } = {}): Promise<Store> {
    let dev = await db.getMeta<string>("dev");
    if (!dev) {
      dev = crypto.getRandomValues(new Uint32Array(1))[0].toString(36).slice(0, 5).padEnd(5, "0");
      await db.setMeta("dev", dev);
    }
    const schema = (await db.getMeta<number>("schema")) ?? 0;
    if (schema > SCHEMA_VERSION) throw new StoreError("Записи созданы более новой версией приложения. Обновите Telegram и откройте приложение снова — ничего не изменено.");
    if (schema < SCHEMA_VERSION) await db.setMeta("schema", SCHEMA_VERSION);
    const s = new Store(db, dev, opts.readOnly);
    for (const raw of await db.loadAll()) s.put(parseEntity(raw));
    s.conflicts = (await db.getMeta<Conflict[]>("conflicts")) ?? [];
    s.pending = (await db.outbox()).length;
    return s;
  }

  private col(c: Collection) {
    let m = this.data.get(c);
    if (!m) this.data.set(c, (m = new Map()));
    return m;
  }
  private put(e: Entity) {
    this.col(e.c).set(e.id, e);
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    for (const l of this.listeners) l();
  }

  /** Живые (не удалённые) записи коллекции. */
  list<C extends Collection>(c: C): (Data<C> & { id: string; at: number })[] {
    const out: (Data<C> & { id: string; at: number })[] = [];
    for (const e of this.col(c).values()) if (!e.del && e.d) out.push({ ...(e.d as Data<C>), id: e.id, at: e.at });
    return out;
  }
  get<C extends Collection>(c: C, id: string): (Data<C> & { id: string }) | undefined {
    const e = this.col(c).get(id);
    return e && !e.del && e.d ? { ...(e.d as Data<C>), id } : undefined;
  }
  entity(c: Collection, id: string) {
    return this.col(c).get(id);
  }
  /** Все сущности, включая надгробия (для синхронизации и резерва). */
  all(filter?: (e: Entity) => boolean): Entity[] {
    const out: Entity[] = [];
    for (const m of this.data.values()) for (const e of m.values()) if (!filter || filter(e)) out.push(e);
    return out;
  }
  count() {
    let n = 0;
    for (const m of this.data.values()) for (const e of m.values()) if (!e.del) n++;
    return n;
  }

  /** Одна очередь для записи, слияния и разрешения конфликтов. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.chain.then(fn, fn);
    this.chain = p.catch(() => undefined);
    return p;
  }

  /** Перестать принимать записи и дождаться уже начатых. Возвращает функцию возобновления. */
  async suspendWrites(reason: string) {
    this.lock = reason;
    await this.serial(async () => undefined);
    return () => {
      if (!this.closed) this.lock = undefined;
    };
  }
  /** База уничтожена (удаление всех записей): экземпляр больше не используется. */
  close() {
    this.closed = true;
    this.lock = "Записи этого аккаунта удалены.";
  }
  get writable() {
    return !this.lock && !this.readOnly;
  }

  /**
   * Записывает изменения одной транзакцией. Возвращает число реально изменённых записей.
   * Повтор того же содержимого — 0 изменений (идемпотентно). Ошибка — StoreError, память и экран не меняются.
   * expectRevs: ревизии, на которых основано решение (предпросмотр файла); если запись успела измениться — отказ без изменений.
   */
  commit(changes: Change[], opts: { expectRevs?: Map<string, number> } = {}): Promise<number> {
    // Запись, начатая до остановки (удаление всех записей), доводится до конца — удаление дожидается её; новые отклоняются.
    const lockedAtCall = this.lock;
    const run = async () => {
      if (this.readOnly) throw new StoreError("Записи открыты только для чтения.");
      if (lockedAtCall || this.closed) throw new StoreError(lockedAtCall ?? this.lock ?? "Записи недоступны.");
      if (opts.expectRevs)
        for (const [k, rev] of opts.expectRevs) {
          const [c, ...rest] = k.split("/");
          if ((this.col(c as Collection).get(rest.join("/"))?.rev ?? 0) !== rev) throw new StoreError("Записи изменились после предпросмотра. Откройте файл заново — ничего не изменено.");
        }
      const now = Date.now();
      const next: Entity[] = [];
      for (const ch of changes) {
        const cur = this.col(ch.c).get(ch.id);
        if (ch.d === null) {
          if (!cur || cur.del) continue;
          next.push({ c: ch.c, id: ch.id, rev: cur.rev + 1, at: now, dev: this.dev, del: 1, b: (cur.d as { date?: string } | undefined)?.date ?? cur.b ?? "0" });
          continue;
        }
        let d: unknown;
        try {
          d = validateData(ch.c, ch.d);
        } catch (e) {
          throw new StoreError((e as Error).message);
        }
        if (cur && !cur.del && same(cur.d, d)) continue;
        next.push({ c: ch.c, id: ch.id, rev: (cur?.rev ?? 0) + 1, at: now, dev: this.dev, d: d as never });
      }
      if (!next.length) return 0;
      const box: OutboxItem[] = next.filter((e) => syncedCollections.includes(e.c)).map((e) => ({ k: `${e.c}/${e.id}`, c: e.c, id: e.id, rev: e.rev }));
      try {
        await this.db.write(next, box);
      } catch {
        throw new StoreError("Не удалось сохранить на устройстве: браузер отказал в записи. Введённое осталось в форме — повторите.");
      }
      for (const e of next) this.put(e);
      this.pending = (await this.db.outbox().catch(() => [])).length;
      this.emit();
      return next.length;
    };
    return this.serial(run);
  }

  /**
   * Слияние версий с других устройств. Все версии одной записи рассматриваются вместе и сравниваются с местной:
   * - побеждает единственная наибольшая ревизия (одинаковое содержимое с разным порядком полей — одна версия);
   * - несколько разных версий с наибольшей ревизией, удаление против правки с той же ревизией,
   *   или любая конкурирующая версия при неотправленной местной правке — конфликт со ВСЕМИ версиями, выбирает человек;
   * - неотправленная местная правка облаком не перезаписывается никогда.
   * Победитель не выбирается по порядку страниц или часам устройства. Ошибка записи — исключение, память не меняется.
   */
  mergeRemote(remote: Entity[], pendingKeys?: Set<string>): Promise<{ applied: number; conflicts: number; rejected: number }> {
    return this.serial(async () => {
      if (this.lock) throw new StoreError(this.lock);
      const pending = pendingKeys ?? new Set((await this.db.outbox()).map((o) => o.k));
      const groups = new Map<string, Entity[]>();
      let rejected = 0;
      for (const raw of remote) {
        let r: Entity;
        try {
          r = parseEntity(raw);
        } catch (e) {
          if (e instanceof CorruptionError) {
            rejected++; // повреждённая чужая строка не портит местные данные
            continue;
          }
          throw e;
        }
        const k = keyOf(r);
        groups.set(k, [...(groups.get(k) ?? []), r]);
      }
      const apply: Entity[] = [];
      const conflicts = new Map(this.conflicts.map((c) => [keyOf(c), c]));
      let changedConflicts = false;
      const addConflict = (stored: Entity, others: Entity[]) => {
        const k = keyOf(stored);
        const prev = conflicts.get(k);
        const rest: Entity[] = [];
        for (const v of [...(prev ? conflictVersions(prev) : []), ...others]) if (sig(v) !== sig(stored) && !rest.some((u) => sig(u) === sig(v))) rest.push(v);
        if (!rest.length) return;
        const c: Conflict = { c: stored.c, id: stored.id, local: stored, remote: rest[0], ...(rest.length > 1 ? { more: rest.slice(1) } : {}) };
        if (prev && same(prev, c)) return;
        conflicts.set(k, c);
        changedConflicts = true;
      };
      for (const [k, list] of groups) {
        const cur = this.col(list[0].c).get(list[0].id);
        const cands: Entity[] = [];
        for (const e of list) if (!cands.some((x) => sig(x) === sig(e))) cands.push(e);
        const fresh = cands.filter((e) => !cur || sig(e) !== sig(cur));
        if (!fresh.length) continue;
        if (cur && pending.has(k)) {
          const rivals = fresh.filter((e) => e.rev >= cur.rev && !sameContent(e, cur));
          if (rivals.length) addConflict(cur, rivals);
          continue;
        }
        const top = Math.max(cur?.rev ?? 0, ...fresh.map((e) => e.rev));
        const tops = fresh.filter((e) => e.rev === top);
        if (cur && cur.rev === top) {
          const rivals = tops.filter((e) => !sameContent(e, cur));
          if (rivals.length) addConflict(cur, rivals);
          continue;
        }
        const distinct: Entity[] = [];
        for (const e of tops) if (!distinct.some((d) => sameContent(d, e))) distinct.push(e);
        if (distinct.length === 1) {
          apply.push(distinct[0]);
          // Конфликт, все версии которого старше пришедшей, уже решён на другом устройстве.
          const open = conflicts.get(k);
          if (open && conflictVersions(open).every((v) => v.rev < top)) {
            conflicts.delete(k);
            changedConflicts = true;
          }
          continue;
        }
        if (cur) addConflict(cur, distinct);
        else {
          // Записи ещё нет: показываем одну версию предварительно (выбор по метке устройства — не по порядку и не по часам), остальные — в конфликте.
          const sorted = [...distinct].sort((a, b) => (a.dev < b.dev ? -1 : a.dev > b.dev ? 1 : 0));
          apply.push(sorted[0]);
          addConflict(sorted[0], sorted.slice(1));
        }
      }
      if (apply.length) await this.db.write(apply, []);
      const nextConflicts = [...conflicts.values()];
      if (changedConflicts) await this.db.setMeta("conflicts", nextConflicts);
      for (const e of apply) this.put(e);
      if (changedConflicts) this.conflicts = nextConflicts;
      if (apply.length || changedConflicts) this.emit();
      return { applied: apply.length, conflicts: changedConflicts ? nextConflicts.length : 0, rejected };
    });
  }

  /**
   * Решение конфликта: выбранная версия записывается новой ревизией поверх всех.
   * Если запись успела измениться после сравнения (новая местная правка или версия из облака), выбор не применяется:
   * конфликт обновляется текущей версией, человек сравнивает заново — свежая правка не перетирается старым снимком.
   */
  resolve(c: Conflict, pick: "local" | "remote" | Entity): Promise<void> {
    return this.serial(async () => {
      if (this.lock) throw new StoreError(this.lock);
      const k = keyOf(c);
      const open = this.conflicts.find((x) => keyOf(x) === k) ?? c;
      const versions = conflictVersions(open);
      const chosen = pick === "local" ? c.local : pick === "remote" ? c.remote : pick;
      const cur = this.col(c.c).get(c.id);
      if (cur && !versions.some((v) => sig(v) === sig(cur) && v.dev === cur.dev)) {
        const updated: Conflict = { ...open, local: cur, more: [...(open.more ?? []), open.local] };
        this.conflicts = this.conflicts.map((x) => (keyOf(x) === k ? updated : x));
        await this.db.setMeta("conflicts", this.conflicts);
        this.emit();
        throw new StoreError("Запись изменилась после сравнения. Сравните версии заново — ничего не изменено.");
      }
      const rev = Math.max(cur?.rev ?? 0, ...versions.map((v) => v.rev)) + 1;
      const e: Entity = { c: c.c, id: c.id, rev, at: Date.now(), dev: this.dev, ...(chosen.del ? { del: 1 as const, b: chosen.b ?? (cur?.d as { date?: string } | undefined)?.date ?? "0" } : { d: chosen.d }) };
      const rest = this.conflicts.filter((x) => keyOf(x) !== k);
      await this.db.write([e], syncedCollections.includes(e.c) ? [{ k, c: e.c, id: e.id, rev }] : []);
      await this.db.setMeta("conflicts", rest);
      this.put(e);
      this.conflicts = rest;
      this.pending = (await this.db.outbox()).length;
      this.emit();
    });
  }

  /** Поставить все свои синхронизируемые записи в очередь заново (облачная копия этого устройства утрачена частично). */
  async requeueOwn() {
    const box: OutboxItem[] = this.all((e) => e.dev === this.dev && syncedCollections.includes(e.c)).map((e) => ({ k: `${e.c}/${e.id}`, c: e.c, id: e.id, rev: e.rev }));
    if (box.length) await this.db.write([], box);
    this.pending = (await this.db.outbox()).length;
    this.emit();
  }

  /**
   * Явный выбор человека после удаления записей на другом устройстве: все живые записи этого устройства
   * становятся новыми версиями этого устройства и уходят в облако нового поколения.
   */
  requeueAll(): Promise<number> {
    return this.serial(async () => {
      if (this.lock) throw new StoreError(this.lock);
      const now = Date.now();
      const next: Entity[] = this.all((e) => !e.del && syncedCollections.includes(e.c)).map((e) => ({ ...e, rev: e.rev + 1, at: now, dev: this.dev }));
      if (!next.length) return 0;
      await this.db.write(next, next.map((e) => ({ k: keyOf(e), c: e.c, id: e.id, rev: e.rev })));
      for (const e of next) this.put(e);
      this.pending = (await this.db.outbox()).length;
      this.emit();
      return next.length;
    });
  }

  /** После подтверждения облаком. */
  async acked(items: OutboxItem[]) {
    await this.db.ack(items);
    this.pending = (await this.db.outbox()).length;
    this.emit();
  }
  touch() {
    this.emit();
  }
}

/** Подписка компонента на изменения хранилища. */
export function useStoreVersion(store: Store | undefined) {
  return useSyncExternalStore(
    store ? store.subscribe : noopSub,
    store ? store.getVersion : zero,
  );
}
const noopSub = () => () => {};
const zero = () => 0;
