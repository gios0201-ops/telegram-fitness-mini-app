// Слой данных: хранилище (транзакции, идемпотентность, отказы), синхронизация через эмулятор CloudStorage,
// резервный файл. Всё на MemoryDb — тот же интерфейс Db, что и IndexedDB (IndexedDB проверяется в e2e).
import { describe, expect, it } from "vitest";
import { MemoryDb } from "../../src/data/db";
import { CorruptionError, type Entity } from "../../src/data/schema";
import { Store, StoreError, type Change } from "../../src/data/store";
import { CloudSync, PAGE_LIMIT, buildPages } from "../../src/data/sync";
import { applyBackup, makeBackup, readBackup } from "../../src/data/backup";
import { CloudEmu } from "./cloud-emu";

const set = (i: number, date = "2026-12-10", extra: Partial<{ kg: number; reps: number }> = {}): Change => ({
  c: "set",
  id: `s${i}`,
  d: { sid: "w1", item: "i1", exId: "c-bench", date, n: 1000 + i, kg: 80, reps: 8, ...extra },
});
const open = async (db = new MemoryDb()) => ({ db, store: await Store.open(db) });

describe("хранилище", () => {
  it("повтор той же записи не создаёт изменений и дублей", async () => {
    const { store } = await open();
    expect(await store.commit([set(1)])).toBe(1);
    expect(await store.commit([set(1)])).toBe(0);
    expect(store.list("set")).toHaveLength(1);
    expect(store.entity("set", "s1")!.rev).toBe(1);
  });
  it("отказ записи на устройстве: ошибка, память и очередь не меняются", async () => {
    const { db, store } = await open();
    db.failWrites = true;
    await expect(store.commit([set(1)])).rejects.toBeInstanceOf(StoreError);
    expect(store.list("set")).toHaveLength(0);
    expect(store.pending).toBe(0);
    db.failWrites = false;
    expect(await store.commit([set(1)])).toBe(1);
  });
  it("неверные данные отклоняются проверкой схемы", async () => {
    const { store } = await open();
    await expect(store.commit([{ c: "set", id: "x", d: { ...(set(1).d as object), kg: -5 } } as Change])).rejects.toBeInstanceOf(StoreError);
  });
  it("транзакция: несколько записей сохраняются вместе и читаются после повторного открытия", async () => {
    const { db, store } = await open();
    await store.commit([set(1), set(2), { c: "weight", id: "wt1", d: { date: "2026-12-10", kg: 80 } }]);
    const again = await Store.open(db);
    expect(again.count()).toBe(3);
    expect(again.dev).toBe(store.dev);
  });
  it("повреждённая запись при открытии — ошибка, а не пустой профиль", async () => {
    const db = new MemoryDb();
    db.ents.set("profile/me", { c: "profile", id: "me", rev: 1, at: 1, dev: "abc", d: { name: 5 } } as unknown as Entity);
    await expect(Store.open(db)).rejects.toBeInstanceOf(CorruptionError);
  });
  it("данные более новой версии не открываются и не перезаписываются", async () => {
    const db = new MemoryDb();
    await db.setMeta("schema", 99);
    await expect(Store.open(db)).rejects.toBeInstanceOf(StoreError);
    expect(await db.getMeta("schema")).toBe(99);
  });
  it("удаление — надгробие с новой ревизией, запись исчезает из списков", async () => {
    const { store } = await open();
    await store.commit([set(1)]);
    await store.commit([{ c: "set", id: "s1", d: null }]);
    expect(store.list("set")).toHaveLength(0);
    expect(store.entity("set", "s1")).toMatchObject({ del: 1, rev: 2, b: "2026-12-10" });
  });
});

describe("синхронизация через CloudStorage", () => {
  const device = async (cloud: CloudEmu) => {
    const { db, store } = await open();
    const sync = new CloudSync(store, cloud.api());
    await sync.init();
    return { db, store, sync };
  };

  it("два устройства: записи доходят без дублей, каждое пишет только свои страницы r2_*", async () => {
    const cloud = new CloudEmu();
    cloud.map.set("fit_v1_profile", '{"legacy":true}');
    const a = await device(cloud), b = await device(cloud);
    await a.store.commit(Array.from({ length: 60 }, (_, i) => set(i)));
    await a.sync.run();
    expect(a.sync.state.status).toBe("idle");
    expect(a.store.pending).toBe(0);
    await b.sync.run({ pull: true });
    expect(b.store.list("set")).toHaveLength(60);
    await b.sync.run({ pull: true });
    expect(b.store.list("set")).toHaveLength(60);
    for (const [k, v] of cloud.map) {
      if (k.startsWith("fit_v")) continue;
      expect(k.startsWith("r2_")).toBe(true);
      expect(v.length).toBeLessThanOrEqual(PAGE_LIMIT);
    }
    expect(cloud.map.get("fit_v1_profile")).toBe('{"legacy":true}');
    expect(a.sync.state.legacyKeys).toBe(1);
  });

  it("новый подход переписывает одну страницу и манифест, а не всё облако", async () => {
    const cloud = new CloudEmu();
    const a = await device(cloud);
    await a.store.commit(Array.from({ length: 40 }, (_, i) => set(i, i < 20 ? "2026-11-10" : "2026-12-10")));
    await a.sync.run();
    cloud.writes = [];
    await a.store.commit([set(100, "2026-12-11")]);
    await a.sync.run();
    expect(cloud.writes.filter((k) => k.startsWith("r2_p_"))).toHaveLength(1);
    expect(cloud.writes.every((k) => k.includes("_2612_") || k.startsWith("r2_m_"))).toBe(true);
  });

  it("таймаут после записи: изменения остаются в очереди, повтор не создаёт дублей", async () => {
    const cloud = new CloudEmu();
    const a = await device(cloud), b = await device(cloud);
    await a.store.commit([set(1)]);
    cloud.timeoutAfterWrite = 1;
    await a.sync.run();
    expect(a.sync.state.status).toBe("pending");
    expect(a.store.pending).toBe(1);
    await a.sync.run();
    expect(a.sync.state.status).toBe("idle");
    expect(a.store.pending).toBe(0);
    await b.sync.run({ pull: true });
    expect(b.store.list("set")).toHaveLength(1);
  });

  it("отказ облака — ошибка видна, локальные записи целы", async () => {
    const cloud = new CloudEmu();
    const a = await device(cloud);
    await a.store.commit([set(1)]);
    cloud.failWrites = true;
    await a.sync.run();
    expect(a.sync.state.status).toBe("error");
    expect(a.store.list("set")).toHaveLength(1);
    expect(a.store.pending).toBe(1);
  });

  it("переполнение: при ключах прежней версии предел 870, записи остаются на устройстве", async () => {
    const cloud = new CloudEmu();
    for (let i = 0; i < 869; i++) cloud.map.set(`fit_v1_x${i}`, "1");
    const a = await device(cloud);
    await a.store.commit([set(1, "2026-01-10"), set(2, "2026-02-10")]);
    await a.sync.run();
    expect(a.sync.state.status).toBe("full");
    expect(a.store.list("set")).toHaveLength(2);
    expect(a.store.pending).toBeGreaterThan(0);
    expect(cloud.map.size).toBeLessThanOrEqual(870);
  });

  it("конфликт двух устройств: обе версии сохраняются, выбор человека побеждает", async () => {
    const cloud = new CloudEmu();
    const a = await device(cloud), b = await device(cloud);
    await a.store.commit([{ c: "weight", id: "wt20261210", d: { date: "2026-12-10", kg: 80 } }]);
    await a.sync.run();
    await b.sync.run({ pull: true });
    await a.store.commit([{ c: "weight", id: "wt20261210", d: { date: "2026-12-10", kg: 81 } }]);
    await b.store.commit([{ c: "weight", id: "wt20261210", d: { date: "2026-12-10", kg: 82 } }]);
    await a.sync.run();
    await b.sync.run({ pull: true });
    expect(b.store.conflicts).toHaveLength(1);
    expect(b.store.get("weight", "wt20261210")!.kg).toBe(82);
    await b.store.resolve(b.store.conflicts[0], "remote");
    expect(b.store.get("weight", "wt20261210")!.kg).toBe(81);
    await b.sync.run();
    await a.sync.run({ pull: true });
    expect(a.store.get("weight", "wt20261210")!.kg).toBe(81);
    expect(a.store.conflicts).toHaveLength(0);
  });

  it("повреждённая страница другого устройства пропускается, местные данные не трогаются", async () => {
    const cloud = new CloudEmu();
    const a = await device(cloud);
    await a.store.commit([set(1)]);
    cloud.map.set("r2_p_set_2612_zzzzz_0", "{not json");
    cloud.map.set("r2_p_weight_2612_yyyyy_0", JSON.stringify({ v: 1, e: [["wt1", 1, 1, 0, { date: "2026-12-10", kg: -3 }]] }));
    await a.sync.run({ pull: true });
    // 09.1: страница, где хотя бы одна строка не прошла проверку, тоже не считается полученной — её прочитают снова.
    expect(a.sync.state.corruptPages.sort()).toEqual(["r2_p_set_2612_zzzzz_0", "r2_p_weight_2612_yyyyy_0"]);
    expect(a.sync.state.status).toBe("partial");
    expect(a.store.list("set")).toHaveLength(1);
    expect(a.store.list("weight")).toHaveLength(0);
  });

  it("запись больше страницы не отправляется молча", () => {
    const big = { c: "program", id: "p1", rev: 1, at: 1, dev: "aaaaa", d: { title: "x", source: "manual", days: [{ id: "d", title: "д", weekdays: [], items: [{ id: "i", exId: "e", target: {}, note: "я".repeat(5000) }] }] } } as unknown as Entity;
    expect(() => buildPages([big], "program", "0", "aaaaa")).toThrow(/4096/);
  });
});

describe("резервный файл", () => {
  it("экспорт → восстановление на чистых данных даёт те же записи", async () => {
    const src = await open();
    await src.store.commit([set(1), set(2), { c: "weight", id: "wt1", d: { date: "2026-12-10", kg: 80 } }, { c: "draft", id: "onb", d: { kind: "onboarding", body: {} } }]);
    await src.store.commit([{ c: "set", id: "s2", d: null }]);
    const { text } = await makeBackup(src.store, "acc1");
    const dst = await open();
    const r = await readBackup(text, dst.store, "acc1");
    if (!r.ok) throw new Error(r.error);
    expect(r.preview).toMatchObject({ added: 2, otherAccount: false });
    await applyBackup(dst.store, r.preview, "merge", "acc1");
    expect(dst.store.list("set").map((s) => s.id)).toEqual(["s1"]);
    expect(dst.store.list("weight")).toHaveLength(1);
    expect(dst.store.list("draft")).toHaveLength(0);
  });
  it("изменённый файл, чужой формат и более новая версия отклоняются без изменений", async () => {
    const src = await open();
    await src.store.commit([set(1)]);
    const { text } = await makeBackup(src.store, "acc1");
    const dst = await open();
    const tampered = text.replace('"kg":80', '"kg":90');
    expect((await readBackup(tampered, dst.store, "acc1")).ok).toBe(false);
    expect((await readBackup("{}", dst.store, "acc1")).ok).toBe(false);
    expect((await readBackup(text.replace('"v":1', '"v":7'), dst.store, "acc1")).ok).toBe(false);
    expect(dst.store.count()).toBe(0);
  });
  it("замена сохраняет снимок текущих данных", async () => {
    const a = await open();
    await a.store.commit([set(1)]);
    const { text } = await makeBackup(a.store, "acc1");
    const b = await open();
    await b.store.commit([set(5), set(6)]);
    const r = await readBackup(text, b.store, "acc1");
    if (!r.ok) throw new Error(r.error);
    await applyBackup(b.store, r.preview, "replace", "acc1");
    expect(b.store.list("set").map((s) => s.id)).toEqual(["s1"]);
    const snap = await b.db.getMeta<{ text: string }>("snapshot");
    expect(JSON.parse(snap!.text).entities.filter((e: Entity) => !e.del)).toHaveLength(2);
  });
  it("файл другого аккаунта помечается в предпросмотре", async () => {
    const a = await open();
    await a.store.commit([set(1)]);
    const { text } = await makeBackup(a.store, "acc1");
    const r = await readBackup(text, (await open()).store, "acc2");
    expect(r.ok && r.preview.otherAccount).toBe(true);
  });
});
