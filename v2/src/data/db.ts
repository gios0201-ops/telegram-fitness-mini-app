// Локальная рабочая база. Две реализации одного интерфейса:
// IdbDb — IndexedDB (личные данные, отдельная база на аккаунт), MemoryDb — память (демо и модульные тесты).
// Запись сущностей и очереди синхронизации выполняется ОДНОЙ транзакцией: либо всё, либо ничего.
import type { Collection, Entity } from "./schema";

export type OutboxItem = { k: string; c: Collection; id: string; rev: number };

export interface Db {
  readonly kind: "idb" | "memory";
  loadAll(): Promise<unknown[]>;
  /** Атомарно записывает сущности и добавляет их в очередь синхронизации. */
  write(entities: Entity[], outbox: OutboxItem[]): Promise<void>;
  outbox(): Promise<OutboxItem[]>;
  /** Снимает из очереди подтверждённые записи (только если ревизия в очереди не новее подтверждённой). */
  ack(items: OutboxItem[]): Promise<void>;
  getMeta<T>(key: string): Promise<T | undefined>;
  setMeta(key: string, value: unknown): Promise<void>;
  putBlob(id: string, blob: Blob): Promise<void>;
  getBlob(id: string): Promise<Blob | undefined>;
  delBlob(id: string): Promise<void>;
  /** Полная очистка этой базы (удаление данных по запросу пользователя). */
  destroy(): Promise<void>;
}

const key = (e: { c: string; id: string }) => `${e.c}/${e.id}`;

export class MemoryDb implements Db {
  readonly kind = "memory" as const;
  ents = new Map<string, Entity>();
  box = new Map<string, OutboxItem>();
  meta = new Map<string, unknown>();
  blobs = new Map<string, Blob>();
  /** Для тестов: имитация отказа записи. */
  failWrites = false;
  async loadAll() {
    return [...this.ents.values()].map((e) => structuredClone(e));
  }
  async write(entities: Entity[], outbox: OutboxItem[]) {
    if (this.failWrites) throw new Error("write failed");
    for (const e of entities) this.ents.set(key(e), structuredClone(e));
    for (const o of outbox) this.box.set(o.k, o);
  }
  async outbox() {
    return [...this.box.values()];
  }
  async ack(items: OutboxItem[]) {
    for (const o of items) {
      const cur = this.box.get(o.k);
      if (cur && cur.rev <= o.rev) this.box.delete(o.k);
    }
  }
  async getMeta<T>(k: string) {
    return structuredClone(this.meta.get(k)) as T | undefined;
  }
  async setMeta(k: string, v: unknown) {
    if (this.failWrites) throw new Error("write failed");
    this.meta.set(k, structuredClone(v));
  }
  async putBlob(id: string, b: Blob) {
    this.blobs.set(id, b);
  }
  async getBlob(id: string) {
    return this.blobs.get(id);
  }
  async delBlob(id: string) {
    this.blobs.delete(id);
  }
  async destroy() {
    this.ents.clear();
    this.box.clear();
    this.meta.clear();
    this.blobs.clear();
  }
}

const DB_VERSION = 1;
const req = <T>(r: IDBRequest<T>) =>
  new Promise<T>((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error ?? new Error("IndexedDB error"));
  });
const done = (t: IDBTransaction) =>
  new Promise<void>((res, rej) => {
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error ?? new Error("IndexedDB transaction error"));
    t.onabort = () => rej(t.error ?? new Error("IndexedDB transaction aborted"));
  });

export class IdbDb implements Db {
  readonly kind = "idb" as const;
  private constructor(
    private db: IDBDatabase,
    readonly name: string,
  ) {}

  static async open(name: string): Promise<IdbDb> {
    if (typeof indexedDB === "undefined") throw new Error("Хранилище браузера недоступно (IndexedDB).");
    const open = indexedDB.open(name, DB_VERSION);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains("ent")) db.createObjectStore("ent", { keyPath: "k" });
      if (!db.objectStoreNames.contains("outbox")) db.createObjectStore("outbox", { keyPath: "k" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
      if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
    };
    const db = await new Promise<IDBDatabase>((res, rej) => {
      open.onsuccess = () => res(open.result);
      open.onerror = () => rej(open.error ?? new Error("Не удалось открыть локальную базу."));
      open.onblocked = () => rej(new Error("Локальная база занята другой вкладкой. Закройте её и повторите."));
    });
    db.onversionchange = () => db.close();
    return new IdbDb(db, name);
  }

  async loadAll() {
    const t = this.db.transaction("ent", "readonly");
    const rows = await req(t.objectStore("ent").getAll());
    return rows.map((r: Entity & { k?: string }) => {
      const { k: _k, ...e } = r;
      void _k;
      return e;
    });
  }
  async write(entities: Entity[], outbox: OutboxItem[]) {
    const t = this.db.transaction(["ent", "outbox"], "readwrite");
    const ent = t.objectStore("ent");
    const box = t.objectStore("outbox");
    for (const e of entities) ent.put({ ...e, k: key(e) });
    for (const o of outbox) box.put(o);
    await done(t);
  }
  async outbox() {
    const t = this.db.transaction("outbox", "readonly");
    return (await req(t.objectStore("outbox").getAll())) as OutboxItem[];
  }
  async ack(items: OutboxItem[]) {
    if (!items.length) return;
    const t = this.db.transaction("outbox", "readwrite");
    const box = t.objectStore("outbox");
    for (const o of items) {
      const cur = (await req(box.get(o.k))) as OutboxItem | undefined;
      if (cur && cur.rev <= o.rev) box.delete(o.k);
    }
    await done(t);
  }
  async getMeta<T>(k: string) {
    const t = this.db.transaction("meta", "readonly");
    return (await req(t.objectStore("meta").get(k))) as T | undefined;
  }
  async setMeta(k: string, v: unknown) {
    const t = this.db.transaction("meta", "readwrite");
    t.objectStore("meta").put(v, k);
    await done(t);
  }
  async putBlob(id: string, b: Blob) {
    const t = this.db.transaction("blobs", "readwrite");
    t.objectStore("blobs").put(b, id);
    await done(t);
  }
  async getBlob(id: string) {
    const t = this.db.transaction("blobs", "readonly");
    return (await req(t.objectStore("blobs").get(id))) as Blob | undefined;
  }
  async delBlob(id: string) {
    const t = this.db.transaction("blobs", "readwrite");
    t.objectStore("blobs").delete(id);
    await done(t);
  }
  async destroy() {
    this.db.close();
    await new Promise<void>((res, rej) => {
      const r = indexedDB.deleteDatabase(this.name);
      r.onsuccess = () => res();
      r.onerror = () => rej(r.error ?? new Error("Не удалось удалить локальную базу."));
      r.onblocked = () => rej(new Error("Удаление заблокировано другой вкладкой."));
    });
  }
}
