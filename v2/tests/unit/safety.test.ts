// Ревью 09: сохранность данных под управляемыми сбоями. Только синтетические записи, эмулятор CloudStorage, MemoryDb.
import { describe, expect, it } from "vitest";
import { Repository, type Store as LegacyStore } from "../../../src/storage";
import { defaultPlan } from "../../../src/catalog";
import { scheduleSchema } from "../../../src/journal";
import { weightSchema } from "../../../src/domain";
import { MemoryDb } from "../../src/data/db";
import { Store, StoreError, type Change } from "../../src/data/store";
import { CloudSync, budgetLimit } from "../../src/data/sync";
import { applyBackup, makeBackup, readBackup } from "../../src/data/backup";
import { convertLegacy, readLegacy, verifyLegacy } from "../../src/data/legacy";
import { CloudEmu } from "./cloud-emu";

const set = (i: number, extra: Partial<{ kg: number; reps: number }> = {}): Change => ({
  c: "set",
  id: `s${i}`,
  d: { sid: "w1", item: "i1", exId: "c-bench", date: "2026-12-10", n: 1000 + i, kg: 80, reps: 8, ...extra },
});
const device = async (cloud: CloudEmu, db = new MemoryDb()) => {
  const store = await Store.open(db);
  const sync = new CloudSync(store, cloud.api());
  await sync.init();
  return { db, store, sync };
};
const ownKey = (k: string, dev: string) => new RegExp(`^r2_(p_[a-z]+_\\d+_${dev}_\\d+|m_${dev}_\\d+)$`).test(k);

describe("синхронизация: два устройства, сбои, перезапуск", () => {
  it("одновременные записи двух устройств сохраняются обе; каждое пишет и удаляет только свои ключи", async () => {
    const cloud = new CloudEmu();
    const a = await device(cloud), b = await device(cloud);
    await a.store.commit([set(1), set(2)]);
    await b.store.commit([set(3), set(4)]);
    cloud.writes = [];
    await Promise.all([a.sync.run(), b.sync.run()]);
    const writesA = cloud.writes.filter((k) => ownKey(k, a.store.dev)), writesB = cloud.writes.filter((k) => ownKey(k, b.store.dev));
    expect(writesA.length + writesB.length).toBe(cloud.writes.length);
    await a.sync.run({ pull: true });
    await b.sync.run({ pull: true });
    for (const d of [a, b]) expect(d.store.list("set").map((s) => s.id).sort()).toEqual(["s1", "s2", "s3", "s4"]);
    // Последняя синхронизация одного не затирает историю другого.
    await a.store.commit([set(1, { kg: 82.5 })]);
    await a.sync.run({ pull: true });
    await b.sync.run({ pull: true });
    expect(b.store.get("set", "s3")).toBeDefined();
    expect(b.store.get("set", "s1")?.kg).toBe(82.5);
  });

  it("правка одной записи на двух устройствах → конфликт с обеими версиями, без молчаливой потери", async () => {
    const cloud = new CloudEmu();
    const a = await device(cloud), b = await device(cloud);
    await a.store.commit([set(1)]);
    await a.sync.run();
    await b.sync.run({ pull: true });
    await a.store.commit([set(1, { reps: 10 })]);
    await b.store.commit([set(1, { reps: 6 })]);
    await a.sync.run();
    await b.sync.run({ pull: true });
    expect(b.store.conflicts).toHaveLength(1);
    expect([b.store.conflicts[0].local.d, b.store.conflicts[0].remote.d].map((d) => (d as { reps: number }).reps).sort()).toEqual([10, 6].sort());
    // До решения местная версия на экране остаётся своей.
    expect(b.store.get("set", "s1")?.reps).toBe(6);
  });

  it("удаление на A и устаревшая правка на B → конфликт, удалённая запись не воскресает молча", async () => {
    const cloud = new CloudEmu();
    const a = await device(cloud), b = await device(cloud);
    await a.store.commit([set(1)]);
    await a.sync.run();
    await b.sync.run({ pull: true });
    await b.store.commit([set(1, { reps: 12 })]); // B без сети правит старую версию
    await a.store.commit([{ c: "set", id: "s1", d: null }]);
    await a.sync.run();
    await b.sync.run(); // очередь B уходит после удаления на A
    await a.sync.run({ pull: true });
    expect(a.store.get("set", "s1")).toBeUndefined(); // у A запись остаётся удалённой
    expect(a.store.conflicts.map((c) => `${c.c}/${c.id}`)).toEqual(["set/s1"]);
    await b.sync.run({ pull: true });
    expect(b.store.conflicts.map((c) => `${c.c}/${c.id}`)).toEqual(["set/s1"]);
  });

  it("таймаут после фактической записи + перезапуск: изменения на устройстве, очередь переживает перезапуск, повтор без дублей", async () => {
    const cloud = new CloudEmu();
    const db = new MemoryDb();
    let a = await device(cloud, db);
    await a.store.commit([set(1), set(2)]);
    cloud.timeoutAfterWrite = 1;
    await a.sync.run();
    expect(a.sync.state.status).toBe("pending");
    // Перезапуск приложения: та же база.
    a = await device(cloud, db);
    expect(a.store.list("set")).toHaveLength(2);
    expect(a.store.pending).toBe(2);
    await a.sync.run();
    expect(a.store.pending).toBe(0);
    const b = await device(cloud);
    await b.sync.run({ pull: true });
    expect(b.store.list("set").map((s) => s.id).sort()).toEqual(["s1", "s2"]);
  });

  it("почти заполненное облако: новые ключи не пишутся сверх бюджета, записи остаются на устройстве, чужие ключи не тронуты", async () => {
    const cloud = new CloudEmu();
    cloud.map.set("fit_v1_profile", "{}");
    for (let i = 0; cloud.map.size < budgetLimit(true); i++) cloud.map.set(`r2_p_set_2611_zzzzz_${i}`, '{"v":1,"e":[]}');
    const before = new Map(cloud.map);
    const a = await device(cloud);
    await a.store.commit([set(1)]);
    await a.sync.run();
    expect(a.sync.state.status).toBe("full");
    expect(a.store.get("set", "s1")).toBeDefined();
    expect(a.store.pending).toBe(1);
    for (const [k, v] of before) expect(cloud.map.get(k)).toBe(v);
    // Место освободилось → очередь уходит.
    for (let i = 0; i < 10; i++) cloud.map.delete(`r2_p_set_2611_zzzzz_${i}`);
    await a.sync.run();
    expect(a.store.pending).toBe(0);
  });
});

describe("резервный файл: сбои", () => {
  it("повреждённый (обрезанный) файл и несовместимая схема отклоняются; база не меняется", async () => {
    const src = await Store.open(new MemoryDb());
    await src.commit([set(1)]);
    const { text } = await makeBackup(src, "acc1");
    const dst = await Store.open(new MemoryDb());
    await dst.commit([set(9)]);
    expect((await readBackup(text.slice(0, text.length - 40), dst, "acc1")).ok).toBe(false);
    const j = JSON.parse(text);
    j.schema = 99;
    expect((await readBackup(JSON.stringify(j), dst, "acc1")).ok).toBe(false);
    expect(dst.list("set").map((s) => s.id)).toEqual(["s9"]);
  });

  it("сбой записи в середине восстановления: исходная база цела и после перезапуска", async () => {
    const src = await Store.open(new MemoryDb());
    await src.commit([set(1), set(2), set(3)]);
    const { text } = await makeBackup(src, "acc1");
    class FailingDb extends MemoryDb {
      failEntityWrite = false;
      override async write(...a: Parameters<MemoryDb["write"]>) {
        if (this.failEntityWrite) throw new Error("disk full");
        return super.write(...a);
      }
    }
    const db = new FailingDb();
    const dst = await Store.open(db);
    await dst.commit([set(7), set(8)]);
    const r = await readBackup(text, dst, "acc1");
    if (!r.ok) throw new Error(r.error);
    db.failEntityWrite = true;
    await expect(applyBackup(dst, r.preview, "replace", "acc1")).rejects.toBeInstanceOf(StoreError);
    expect(dst.list("set").map((s) => s.id).sort()).toEqual(["s7", "s8"]);
    db.failEntityWrite = false;
    const reopened = await Store.open(db);
    expect(reopened.list("set").map((s) => s.id).sort()).toEqual(["s7", "s8"]);
    // Снимок перед заменой сохранён — к нему можно вернуться.
    expect(JSON.parse((await db.getMeta<{ text: string }>("snapshot"))!.text).entities.length).toBeGreaterThanOrEqual(2);
  });
});

describe("перенос fit_v1 + fit_v2 + fit_v3", () => {
  it("все три поколения ключей читаются; ключи и значения до и после совпадают; повтор без дублей", async () => {
    const cloud = new CloudEmu();
    const legacy: LegacyStore = {
      keys: async () => [...cloud.map.keys()],
      get: async (keys) => Object.fromEntries(keys.map((k) => [k, cloud.map.get(k) ?? ""])),
      set: async (k, v) => void cloud.map.set(k, v),
      remove: async (k) => void cloud.map.delete(k),
    };
    const repo = new Repository(legacy);
    await repo.load();
    await repo.save("fit_v1_weight_2026-11-02", { date: "2026-11-02", kg: 81.4 }, weightSchema); // v1
    await repo.save("fit_v2_schedule", ["Push", null, "Pull", null, "Legs", null, null], scheduleSchema); // v2
    const plan = (await repo.load()).plan;
    await repo.installFullPlan(plan); // v3: fit_v3_active_plan + fit_v3_plan_*
    const gens = new Set([...cloud.map.keys()].map((k) => k.slice(0, 6)));
    expect([...gens].sort()).toEqual(["fit_v1", "fit_v2", "fit_v3"]);
    const before = new Map(cloud.map);
    cloud.writes = [];

    const store = await Store.open(new MemoryDb());
    const p = convertLegacy(await readLegacy(cloud.api()), store);
    expect(p.weights).toBe(1);
    await store.commit(p.changes);
    expect(verifyLegacy(store, p).ok).toBe(true);
    const days = store.list("program")[0]?.days ?? [];
    expect(days.length).toBe(Object.keys(defaultPlan()).length); // сохранённая программа fit_v3 перенесена
    expect(days.find((d) => d.id === "lgdPush")?.weekdays).toEqual([0]); // расписание fit_v2_schedule перенесено
    expect(cloud.map).toEqual(before); // ни один исторический ключ не изменён, не удалён и не добавлен
    expect(cloud.writes).toEqual([]);
    expect(await store.commit(convertLegacy(await readLegacy(cloud.api()), store).changes)).toBe(0);
  });
});
