// Перенос из действующей версии. Фикстуры создаются кодом самой действующей версии (src/storage.ts),
// поэтому проверяется настоящий формат fit_v*, а не его пересказ. Исходные ключи не должны измениться.
import { describe, expect, it } from "vitest";
import { Repository, type Store as LegacyStore } from "../../../src/storage";
import { foodPageSchema, weightSchema } from "../../../src/domain";
import type { JournalEvent, SetValue } from "../../../src/journal";
import { MemoryDb } from "../../src/data/db";
import { Store } from "../../src/data/store";
import { convertLegacy, readLegacy, verifyLegacy } from "../../src/data/legacy";
import { CloudEmu } from "./cloud-emu";

function legacyOn(cloud: CloudEmu): LegacyStore {
  return {
    keys: async () => [...cloud.map.keys()],
    get: async (keys) => Object.fromEntries(keys.map((k) => [k, cloud.map.get(k) ?? ""])),
    set: async (k, v) => void cloud.map.set(k, v),
    remove: async (k) => void cloud.map.delete(k),
  };
}
const value = (date: string, kg: number, reps: number, name = "Жим лёжа", exerciseId = "bench"): SetValue => ({
  id: crypto.randomUUID(),
  exerciseId,
  name,
  muscle: "chest",
  date,
  day: "Push",
  workoutId: `${date}_Push`,
  kg,
  reps,
  note: "",
  createdAt: new Date(`${date}T18:00:00Z`).toISOString(),
});
const add = (v: SetValue): JournalEvent => ({ id: crypto.randomUUID(), target: v.id, parents: [], value: v });

async function fixture() {
  const cloud = new CloudEmu();
  const repo = new Repository(legacyOn(cloud));
  await repo.appendEvent("2026-11-02", add(value("2026-11-02", 80, 8)));
  await repo.appendEvent("2026-11-02", add(value("2026-11-02", 80, 8)));
  await repo.appendEvent("2026-11-02", add(value("2026-11-02", 30, 12, "Разводка с канатом", "cable-fly-x")));
  await repo.appendEvent("2026-11-05", add(value("2026-11-05", 85, 5)));
  await repo.save("fit_v1_weight_2026-11-02", { date: "2026-11-02", kg: 81.4 }, weightSchema);
  await repo.save("fit_v1_food_2026-11-02_page", { date: "2026-11-02", foods: [{ id: crypto.randomUUID(), name: "Овсянка", grams: 150, calories: 370, protein: 13, fat: 7, carbs: 60 }] }, foodPageSchema);
  return cloud;
}

describe("перенос fit_v* → РОСТ 2.0", () => {
  it("предпросмотр, запись, сверка; исходные ключи не меняются; повтор без дублей", async () => {
    const cloud = await fixture();
    const before = new Map(cloud.map);
    const store = await Store.open(new MemoryDb());
    const data = await readLegacy(cloud.api());
    const p = convertLegacy(data, store);
    expect(p).toMatchObject({ sessions: 2, sets: 4, tonnage: 80 * 8 * 2 + 30 * 12 + 85 * 5, weights: 1, foods: 1 });
    expect(p.kcal).toBe(555);
    await store.commit(p.changes);
    expect(verifyLegacy(store, p).ok).toBe(true);
    expect(store.list("session")).toHaveLength(2);
    expect(store.list("profile")).toHaveLength(1);
    // Неизвестное упражнение стало своим, известное — из каталога.
    expect(store.list("exercise").map((e) => e.name)).toEqual(["Разводка с канатом"]);
    expect(store.list("set").filter((s) => s.exId === "c-bench")).toHaveLength(3);
    // Только чтение.
    expect(cloud.map).toEqual(before);
    expect(cloud.writes.filter((k) => !k.startsWith("fit_v"))).toEqual([]);
    // Повторный перенос: те же id → ни одной новой записи.
    const again = convertLegacy(await readLegacy(cloud.api()), store);
    expect(await store.commit(again.changes)).toBe(0);
  });

  it("чтение работает при облаке, запрещающем запись: переносу запись не нужна", async () => {
    const cloud = await fixture();
    cloud.failWrites = true;
    const writes = cloud.writes.length;
    const data = await readLegacy(cloud.api());
    expect(data.journal).toHaveLength(4);
    expect(cloud.writes.length).toBe(writes);
  });
});
