// Синхронизация через Telegram CloudStorage.
// Страница: ключ r2_p_<коллекция>_<месяц>_<устройство>_<n>, значение ≤ 4096 символов {"v":1,"e":[[id,rev,at,del,d,b]…]}.
// Каждое устройство пишет ТОЛЬКО свои страницы → нет гонок записи без CAS. Манифест r2_m_<устройство>_<n> хранит хеши страниц,
// поэтому при загрузке читаются только изменившиеся страницы, а запись подхода затрагивает одну страницу и манифест.
// Каждая запись проверяется повторным чтением; таймаут оставляет изменения в очереди до следующей проверки.
// Ключи fit_v* только читаются (перенос); ничего, кроме r2_*, не пишется и не удаляется.
// Запись больше страницы (крупная программа, длинное занятие) уходит частями r2_x_<устройство>_<хеш id>_<ревизия>_<i>:
// сначала части с проверкой чтением, затем строка-указатель в странице {"$p":n,"$h":хеш}; старые части удаляются только после
// подтверждения новой страницы. Читатель применяет запись, лишь собрав все части с совпавшим хешем.
// Поколение облачной копии r2_gen меняется при удалении всех записей: устройство с записями прежнего поколения
// (было офлайн) не отправляет и не принимает ничего, пока человек не выберет, что делать с его копией.
// 09.2: страницы, манифесты и части живут в пространстве ключей своего поколения: до первого удаления — исходный формат
// r2_p_/r2_m_/r2_x_, после — r2_g<поколение>_p_/…_m_/…_x_. Цикл берёт поколение в начале и пишет и читает только в его
// пространстве, поэтому запоздалая запись устройства прежнего поколения попадает в прежнее пространство: новые клиенты
// его не читают, а актуальные ключи она перезаписать не может. Перед применением прочитанного и перед снятием очереди
// поколение сверяется ещё раз.
import type { CloudApi } from "../shared/telegram/telegram";
import { TimeoutError } from "../shared/telegram/telegram";
import type { OutboxItem } from "./db";
import { parseEntity, syncedCollections, type Collection, type Entity } from "./schema";
import type { Store } from "./store";

export const PAGE_LIMIT = 4096;
const PAGE_SOFT = 4000;
/** Пока у пользователя есть ключи действующей версии, она отказывает в записи при 900 ключах всех префиксов. */
export const budgetLimit = (legacy: boolean) => (legacy ? 870 : 960);

export type SyncStatus = "off" | "idle" | "syncing" | "pending" | "error" | "full" | "partial" | "conflict" | "wiped";
export type SyncState = { status: SyncStatus; message?: string; lastOk?: number; legacyKeys: number; keyCount: number; corruptPages: string[] };
export const GEN_KEY = "r2_gen";
export const syncLabels: Record<SyncStatus, string> = {
  off: "Облако Telegram не используется",
  idle: "Синхронизировано",
  syncing: "Синхронизация…",
  pending: "Ожидает синхронизации",
  error: "Ошибка синхронизации",
  full: "Облако заполнено",
  partial: "Синхронизировано частично",
  conflict: "Нужно выбрать версию",
  wiped: "Записи удалены на другом устройстве",
};

const WIPED = "Записи этого аккаунта удалены на другом устройстве. Записи этого устройства сохранены здесь и в облако не отправляются, пока вы не выберете, что с ними делать.";

export function hash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** Месяц записи для группировки страниц: дата записи (ГГММ) или «0» для записей без даты. */
export function bucketOf(e: Entity): string {
  const d = e.d as { date?: string } | undefined;
  const date = d?.date ?? e.b;
  return date && /^\d{4}-\d{2}/.test(date) ? date.slice(2, 4) + date.slice(5, 7) : (e.b && /^\d{4}$/.test(e.b) ? e.b : "0");
}

type PageRow = [id: string, rev: number, at: number, del: 0 | 1, d: unknown, b?: string];
/** Пространство ключей поколения: «0» (до первого удаления) — исходный формат r2_…, иначе r2_g<поколение>_…. */
export const genNs = (gen: string) => (gen === "0" ? "r2_" : `r2_g${/^[a-z0-9]{1,16}$/.test(gen) ? gen : hash(gen)}_`);
const OLD = "r2_";
const pagePrefix = (c: string, bucket: string, dev: string, ns = OLD) => `${ns}p_${c}_${bucket}_${dev}_`;
const reCache = new Map<string, { page: RegExp; manifest: RegExp; part: RegExp }>();
const res = (ns: string) => {
  let r = reCache.get(ns);
  if (!r)
    reCache.set(
      ns,
      (r = {
        page: new RegExp(`^${ns}p_([a-z]+)_(\\d{1,4})_([a-z0-9]{1,12})_(\\d{1,4})$`),
        manifest: new RegExp(`^${ns}m_([a-z0-9]{1,12})_(\\d{1,3})$`),
        part: new RegExp(`^${ns}x_([a-z0-9]{1,12})_([a-z0-9]{1,8})_(\\d{1,9})_(\\d{1,4})$`),
      }),
    );
  return r;
};
const PART = 4000;
export const partKey = (dev: string, c: string, id: string, rev: number, i: number, ns = OLD) => `${ns}x_${dev}_${hash(`${c}/${id}`)}_${rev}_${i}`;
/** Поколение облака сменилось посреди цикла: прочитанное не применяется, очередь не снимается. */
export class GenerationMoved extends Error {
  constructor() {
    super("поколение облачной копии сменилось во время синхронизации");
  }
}
type Ref = { $p: number; $h: string };
const isRef = (d: unknown): d is Ref => !!d && typeof d === "object" && typeof (d as Ref).$p === "number" && typeof (d as Ref).$h === "string";

/**
 * Страницы группы и части крупных записей. Запись, не помещающаяся в страницу, заменяется указателем,
 * а её данные режутся на части по 4000 символов (ключи детерминированы ревизией — повтор пишет то же самое).
 */
export function buildGroup(entities: Entity[], c: string, bucket: string, dev: string, ns = OLD): { pages: [string, string][]; parts: [string, string][] } {
  const parts: [string, string][] = [];
  const rows = entities.map((e) => {
    if (e.del) return e;
    const row = JSON.stringify([e.id, e.rev, e.at, 0, e.d]);
    if (`{"v":1,"e":[${row}]}`.length <= PAGE_SOFT) return e;
    const text = JSON.stringify(e.d);
    const n = Math.ceil(text.length / PART);
    for (let i = 0; i < n; i++) parts.push([partKey(dev, c, e.id, e.rev, i, ns), text.slice(i * PART, (i + 1) * PART)]);
    return { ...e, d: { $p: n, $h: hash(text) } as never };
  });
  return { pages: buildPages(rows, c, bucket, dev, ns), parts };
}

export function buildPages(entities: Entity[], c: string, bucket: string, dev: string, ns = OLD): [string, string][] {
  const rows: PageRow[] = entities
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((e) => (e.del ? [e.id, e.rev, e.at, 1, null, bucketOf(e)] : [e.id, e.rev, e.at, 0, e.d]));
  const pages: string[] = [];
  let cur: string[] = [];
  const wrap = (parts: string[]) => `{"v":1,"e":[${parts.join(",")}]}`;
  for (const r of rows) {
    const s = JSON.stringify(r);
    if (wrap([s]).length > PAGE_LIMIT) throw new Error(`Запись ${c}/${r[0]} больше 4096 символов — её нельзя синхронизировать.`);
    if (cur.length && wrap([...cur, s]).length > PAGE_SOFT) {
      pages.push(wrap(cur));
      cur = [];
    }
    cur.push(s);
  }
  if (cur.length) pages.push(wrap(cur));
  return pages.map((v, i) => [pagePrefix(c, bucket, dev, ns) + i, v]);
}

export function parsePage(key: string, value: string, ns = OLD): Entity[] {
  const m = res(ns).page.exec(key);
  if (!m) throw new Error("bad key");
  const [, c, , dev] = m;
  const page = JSON.parse(value) as { v: number; e: PageRow[] };
  if (page.v !== 1 || !Array.isArray(page.e)) throw new Error("bad page");
  return page.e.map(([id, rev, at, del, d, b]) => (del ? { c: c as Collection, id, rev, at, dev, del: 1 as const, b } : { c: c as Collection, id, rev, at, dev, d: d as never }));
}

/**
 * mine — свои ключи (страницы и части) и хеши; seen — полностью полученные чужие страницы; gen — поколение облачной копии;
 * pendingGen — удаление с этого устройства записало (или не успело записать) новое поколение, но ответ не пришёл:
 * пока облако не сверено, очередь не отправляется.
 */
type Meta = { mine: Record<string, string>; seen: Record<string, string>; manifest: Record<string, string>; gen?: string; pendingGen?: { gen: string; prev: string } };

export class CloudSync {
  state: SyncState = { status: "idle", legacyKeys: 0, keyCount: 0, corruptPages: [] };
  private listeners = new Set<() => void>();
  private running: Promise<void> | undefined;
  private again = false;
  /** Запрошенная загрузка не теряется, даже если пришла во время уже идущего цикла. */
  private wantPull = false;
  private retryPull = false;
  private suspended = false;
  private disposed = false;
  /** Последняя загрузка прошла целиком (все страницы получены и сохранены). */
  lastPullOk = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private meta: Meta = { mine: {}, seen: {}, manifest: {} };
  private keys = new Set<string>();
  /** Поколение и пространство ключей текущего цикла (взяты в его начале). */
  private cycleGen = "0";
  private ns = OLD;

  constructor(
    readonly store: Store,
    readonly cloud: CloudApi,
  ) {}

  on(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private set(p: Partial<SyncState>) {
    if (this.disposed) return; // завершённый экземпляр (удалённый или сменённый аккаунт) не меняет статус нового
    this.state = { ...this.state, ...p };
    for (const l of this.listeners) l();
  }

  async init() {
    this.meta = { mine: {}, seen: {}, manifest: {}, ...((await this.store.db.getMeta<Meta>("cloud")) ?? {}) };
  }
  private saveMeta() {
    return this.store.db.setMeta("cloud", this.meta);
  }

  /** Остановить отложенные и дождаться начатого цикла (перед удалением всех записей). */
  async suspend() {
    this.suspended = true;
    clearTimeout(this.timer);
    await this.running?.catch(() => undefined);
  }
  resume() {
    if (!this.disposed) this.suspended = false;
  }
  /** Экземпляр больше не используется: ни таймер, ни запоздалый ответ не изменят ни облако, ни статус. */
  async dispose() {
    this.disposed = true;
    await this.suspend();
    this.listeners.clear();
  }
  get generation() {
    return this.meta.gen;
  }
  /** Устройство принимает поколение облака (после удаления всех записей с этого устройства или по выбору человека). */
  async adoptGeneration(gen: string) {
    this.meta = { mine: {}, seen: {}, manifest: {}, gen };
    await this.saveMeta();
  }
  /** Текущее поколение облачной копии (нет ключа — «0», как у копий до введения поколений; Telegram отдаёт "" за отсутствующий ключ). */
  async cloudGeneration() {
    return (await this.cloud.getItems([GEN_KEY]))[GEN_KEY] || "0";
  }
  /**
   * Удаление на этом устройстве не получило ответа на запись поколения: результат неизвестен. Запоминаем кандидата и
   * прежнее значение; очередь сохраняется и уходит только после сверки с облаком (см. cycle).
   */
  async markPendingGeneration(gen: string, prev: string) {
    this.meta = { ...this.meta, pendingGen: { gen, prev } };
    await this.saveMeta();
  }
  private async assertGeneration() {
    if ((await this.cloudGeneration()) !== this.cycleGen) throw new GenerationMoved();
  }

  /**
   * Облако лишилось части страниц этого устройства (например, удаление всех записей прервалось на середине):
   * забываем, что считали отправленным, и ставим свои записи в очередь — следующий цикл запишет их заново.
   */
  async forgetSent() {
    this.meta = { mine: {}, seen: {}, manifest: {}, gen: this.meta.gen };
    await this.saveMeta();
    await this.store.requeueOwn();
    this.schedule(0);
  }

  /** Отложенная отправка после изменений: несколько подходов подряд уходят одной записью страницы. */
  schedule(ms = 1500) {
    if (this.suspended) return;
    // Пока изменения ждут отправки, статус не может быть «синхронизировано».
    if (this.state.status === "idle") this.set({ status: "pending", message: undefined });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.run(), ms);
  }

  /** Один цикл: загрузка изменившихся страниц других устройств и отправка своей очереди. */
  run(opts: { pull?: boolean } = {}): Promise<void> {
    if (this.suspended) return Promise.resolve();
    if (opts.pull) this.wantPull = true;
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        const pull = this.wantPull || this.retryPull;
        this.wantPull = false;
        await this.cycle(pull);
      } while (this.again && !this.suspended);
    })().finally(() => (this.running = undefined));
    return this.running;
  }

  private async cycle(pull: boolean) {
    this.set({ status: "syncing", message: undefined });
    try {
      const keys = await this.cloud.getKeys();
      if (this.suspended) return;
      this.keys = new Set(keys);
      this.set({ legacyKeys: keys.filter((k) => /^fit_v[123]_/.test(k)).length, keyCount: keys.length });
      // Поколение облачной копии: записи прежнего поколения не отправляются и не смешиваются с новыми.
      const gen = keys.includes(GEN_KEY) ? await this.cloudGeneration() : "0";
      if (this.suspended) return;
      const pg = this.meta.pendingGen;
      if (pg) {
        // Сверка после неопределённого ответа при удалении: облако в нашем новом поколении — устройство переходит в него
        // и заново отправляет свою копию (записи здесь не удалены); в прежнем — запись не состоялась, всё как было;
        // в чужом — решает человек (статус ниже), чужое поколение само не принимается.
        if (gen === pg.gen) {
          await this.adoptGeneration(gen);
          await this.store.requeueOwn();
        } else {
          this.meta = { ...this.meta, pendingGen: undefined };
          await this.saveMeta();
        }
      }
      if (this.meta.gen === undefined && !Object.keys(this.meta.mine).length && !Object.keys(this.meta.seen).length) await this.adoptGeneration(gen);
      else if ((this.meta.gen ?? "0") !== gen) {
        this.retryPull = false;
        return this.set({ status: "wiped", message: WIPED });
      }
      this.cycleGen = gen;
      this.ns = genNs(gen);
      let partial = 0;
      if (pull) {
        partial = await this.pull();
        this.lastPullOk = partial === 0;
      }
      if (this.suspended) return;
      const outcome = await this.push();
      if (outcome === "full") return this.set({ status: "full", message: "Облачное место для РОСТ заполнено. Записи сохраняются на устройстве; сохраните резервный файл." });
      if (outcome === "timeout") return this.set({ status: "pending", message: "Telegram не ответил. Изменения сохранены на устройстве и будут отправлены позже." });
      if (typeof outcome === "object") return this.set({ status: "error", message: `Часть записей не отправлена: ${outcome.failed.join("; ")}. Остальные записи отправлены; все записи сохранены на устройстве.` });
      if (partial) return this.set({ status: "partial", message: `Часть записей из облака ещё не получена (страниц: ${partial}). Повторим при следующей синхронизации; полученные записи сохранены.` });
      if (this.store.conflicts.length) return this.set({ status: "conflict", message: "Нужно выбрать версию: одну и ту же запись изменили на разных устройствах.", lastOk: Date.now() });
      this.set({ status: this.store.pending ? "pending" : "idle", lastOk: Date.now() });
    } catch (e) {
      if (e instanceof GenerationMoved) {
        this.retryPull = false;
        return this.set({ status: "wiped", message: WIPED });
      }
      this.set({ status: e instanceof TimeoutError ? "pending" : "error", message: e instanceof TimeoutError ? e.message : `Синхронизация не удалась: ${(e as Error).message}. Записи сохранены на устройстве.` });
    }
  }

  /**
   * Загрузка: читаются манифесты и только те страницы, хеш которых изменился.
   * Страница помечается полученной ТОЛЬКО после успешного сохранения слияния, и только если прочитана целиком
   * (все строки прошли проверку, все части крупных записей собраны). Иначе она будет прочитана снова.
   * Возвращает число страниц, полученных не полностью.
   */
  async pull(): Promise<number> {
    const re = res(this.ns);
    const manifests = [...this.keys].filter((k) => re.manifest.test(k));
    const listed = new Map<string, string>();
    if (manifests.length) {
      const mv = await this.cloud.getItems(manifests);
      for (const k of manifests) {
        try {
          const m = JSON.parse(mv[k] ?? "") as { v: number; p: Record<string, string> };
          for (const [pk, h] of Object.entries(m.p ?? {})) listed.set(pk, h);
        } catch {
          /* повреждённый манифест: страницы будут прочитаны напрямую */
        }
      }
    }
    const pages = [...this.keys].filter((k) => re.page.test(k) && !(this.meta.mine[k] && re.page.exec(k)![3] === this.store.dev));
    const toFetch = pages.filter((k) => !listed.has(k) || this.meta.seen[k] !== listed.get(k));
    this.retryPull = false;
    if (!toFetch.length) {
      this.set({ corruptPages: [] });
      return 0;
    }
    const values = await this.cloud.getItems(toFetch);
    const remote: Entity[] = [];
    const complete: [string, string][] = [];
    const bad: string[] = [];
    for (const k of toFetch) {
      const v = values[k];
      if (!v) {
        bad.push(k);
        continue;
      }
      try {
        const rows = parsePage(k, v, this.ns);
        let whole = true;
        for (const r of rows) {
          let e = r;
          if (!r.del && isRef(r.d)) {
            const got = await this.readParts(r);
            if (!got) {
              whole = false;
              continue;
            }
            e = { ...r, d: got as never };
          }
          try {
            remote.push(parseEntity(e));
          } catch {
            whole = false;
          }
        }
        if (whole) complete.push([k, hash(v)]);
        else bad.push(k);
      } catch {
        bad.push(k);
      }
    }
    // Пока читали, облако могло перейти в новое поколение: прочитанное тогда не применяется.
    await this.assertGeneration();
    await this.store.mergeRemote(remote); // ошибка записи — исключение: метки «получено» не меняются
    for (const [k, h] of complete) this.meta.seen[k] = h;
    await this.saveMeta();
    this.retryPull = bad.length > 0;
    this.set({ corruptPages: bad });
    return bad.length;
  }

  /** Собирает части крупной записи; при нехватке или несовпадении хеша — undefined (запись не применяется). */
  private async readParts(r: Entity): Promise<unknown> {
    const ref = r.d as unknown as Ref;
    if (ref.$p < 1 || ref.$p > 2000) return undefined;
    const keys = Array.from({ length: ref.$p }, (_, i) => partKey(r.dev, r.c, r.id, r.rev, i, this.ns));
    const got = await this.cloud.getItems(keys);
    if (keys.some((k) => typeof got[k] !== "string")) return undefined;
    const text = keys.map((k) => got[k]).join("");
    if (hash(text) !== ref.$h) return undefined;
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  }

  /** Отправка очереди. Возвращает ok / timeout / full или список групп, которые не ушли (остальные отправлены и подтверждены). */
  async push(): Promise<"ok" | "timeout" | "full" | { failed: string[] }> {
    const box = await this.store.db.outbox();
    if (!box.length) return "ok";
    const groups = new Map<string, { c: Collection; bucket: string; items: OutboxItem[] }>();
    for (const o of box) {
      const e = this.store.entity(o.c, o.id);
      if (!e || !syncedCollections.includes(o.c)) continue;
      const bucket = bucketOf(e);
      const k = `${o.c}_${bucket}`;
      const g = groups.get(k) ?? { c: o.c, bucket, items: [] };
      g.items.push(o);
      groups.set(k, g);
    }
    // Пустые группы (запись заменена версией другого устройства) снимаем из очереди.
    const orphan = box.filter((o) => !this.store.entity(o.c, o.id));
    if (orphan.length) await this.store.acked(orphan);
    const limit = budgetLimit(this.state.legacyKeys > 0);
    const failed: string[] = [];
    for (const g of groups.values()) {
      if (this.suspended) return "timeout";
      let r: "ok" | "timeout" | "full";
      try {
        r = await this.pushGroup(g, limit);
      } catch (e) {
        if (e instanceof TimeoutError) return "timeout";
        if (e instanceof GenerationMoved) throw e;
        // Сбой одной группы не задерживает остальные: она остаётся в очереди.
        failed.push(`${g.c}: ${(e as Error).message}`);
        continue;
      }
      if (r !== "ok") return r;
    }
    if (!failed.length) await this.dropStaleParts();
    this.set({ keyCount: this.keys.size });
    return failed.length ? { failed } : "ok";
  }

  private async put(key: string, value: string, limit: number): Promise<"ok" | "timeout" | "full"> {
    const h = hash(value);
    if (this.meta.mine[key] === h) return "ok";
    if (!this.keys.has(key) && this.keys.size + 1 > limit) return "full";
    try {
      await this.cloud.setItem(key, value);
    } catch (e) {
      if (e instanceof TimeoutError) return "timeout";
      throw e;
    }
    const check = (await this.cloud.getItems([key]))[key];
    if (check !== value) return "timeout";
    this.keys.add(key);
    this.meta.mine[key] = h;
    await this.saveMeta();
    return "ok";
  }

  private async pushGroup(g: { c: Collection; bucket: string; items: OutboxItem[] }, limit: number): Promise<"ok" | "timeout" | "full"> {
    const mine = this.store.all((e) => e.c === g.c && e.dev === this.store.dev && bucketOf(e) === g.bucket);
    const { pages, parts } = buildGroup(mine, g.c, g.bucket, this.store.dev, this.ns);
    // Сначала части крупных записей, затем страница-указатель: читатель не увидит указатель без частей.
    for (const [key, value] of [...parts, ...pages]) {
      const r = await this.put(key, value, limit);
      if (r !== "ok") return r;
    }
    // Лишние страницы группы (данных стало меньше).
    const prefix = pagePrefix(g.c, g.bucket, this.store.dev, this.ns);
    for (const key of Object.keys(this.meta.mine).filter((k) => k.startsWith(prefix) && Number(k.slice(prefix.length)) >= pages.length)) {
      await this.cloud.removeItem(key);
      this.keys.delete(key);
      delete this.meta.mine[key];
      await this.saveMeta();
    }
    if ((await this.writeManifest(limit)) !== "ok") return "full";
    // Запись могла задержаться и прийти уже после удаления на другом устройстве: тогда очередь не снимается.
    await this.assertGeneration();
    await this.store.acked(g.items);
    return "ok";
  }

  /** Части прежних ревизий удаляются только после того, как все страницы-указатели подтверждены. */
  private async dropStaleParts() {
    const live = new Set<string>();
    const own = this.store.all((e) => e.dev === this.store.dev && syncedCollections.includes(e.c) && !e.del);
    for (const e of own) {
      const text = JSON.stringify(e.d);
      if (`{"v":1,"e":[${JSON.stringify([e.id, e.rev, e.at, 0, e.d])}]}`.length <= PAGE_SOFT) continue;
      const n = Math.ceil(text.length / PART);
      for (let i = 0; i < n; i++) live.add(partKey(this.store.dev, e.c, e.id, e.rev, i, this.ns));
    }
    const re = res(this.ns);
    for (const key of Object.keys(this.meta.mine).filter((k) => re.part.test(k) && !live.has(k))) {
      await this.cloud.removeItem(key);
      this.keys.delete(key);
      delete this.meta.mine[key];
      await this.saveMeta();
    }
  }

  private async writeManifest(limit: number): Promise<"ok" | "full"> {
    const entries = Object.entries(this.meta.mine).map(([k, h]) => `${JSON.stringify(k)}:${JSON.stringify(h)}`);
    const chunks: string[] = [];
    let cur: string[] = [];
    const wrap = (p: string[]) => `{"v":1,"dev":"${this.store.dev}","p":{${p.join(",")}}}`;
    for (const s of entries) {
      if (cur.length && wrap([...cur, s]).length > PAGE_SOFT) (chunks.push(wrap(cur)), (cur = []));
      cur.push(s);
    }
    chunks.push(wrap(cur));
    for (let i = 0; i < chunks.length; i++) {
      const key = `${this.ns}m_${this.store.dev}_${i}`;
      if (this.meta.manifest[key] === hash(chunks[i])) continue;
      if (!this.keys.has(key) && this.keys.size + 1 > limit) return "full";
      await this.cloud.setItem(key, chunks[i]);
      if ((await this.cloud.getItems([key]))[key] !== chunks[i]) throw new TimeoutError();
      this.keys.add(key);
      this.meta.manifest[key] = hash(chunks[i]);
      await this.saveMeta();
    }
    return "ok";
  }
}
