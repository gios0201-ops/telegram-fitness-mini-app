// Перенос данных действующей версии (fit_v1_*, fit_v2_*, fit_v3_*) — ТОЛЬКО ЧТЕНИЕ.
// Чтение выполняет та же функция Repository.load(), что и в действующей версии (src/storage.ts), через адаптер,
// который запрещает запись и удаление. Идентификаторы переносимых записей выводятся из исходных — повторный перенос не создаёт дублей.
import type { Data as LegacyData, Exercise as LegacyExercise } from "../../../src/domain";
import { matchCatalog } from "../domain/catalog";
import type { CloudApi } from "../shared/telegram/telegram";
import { hash } from "./sync";
import type { Data } from "./schema";
import type { Change, Store } from "./store";

export type LegacyPreview = {
  sessions: number;
  sets: number;
  tonnage: number;
  weights: number;
  foodDays: number;
  foods: number;
  kcal: number;
  conflicts: number;
  programDays: number;
  changes: Change[];
};

/** Хранилище только для чтения: любая попытка записи — ошибка, исходные ключи не меняются. */
function readOnlyStore(cloud: Pick<CloudApi, "getKeys" | "getItems">) {
  return {
    keys: () => cloud.getKeys(),
    get: (keys: string[]) => cloud.getItems(keys),
    set: async () => {
      throw new Error("Перенос только читает данные прежней версии.");
    },
    remove: async () => {
      throw new Error("Перенос только читает данные прежней версии.");
    },
  };
}

export async function readLegacy(cloud: Pick<CloudApi, "getKeys" | "getItems">): Promise<LegacyData> {
  const { Repository } = await import("../../../src/storage");
  return new Repository(readOnlyStore(cloud)).load();
}

const dayTitles: Record<string, string> = { Push: "Push (жимы)", Pull: "Pull (тяги)", Legs: "Legs (ноги)" };
const sid = (s: string) => `lg${hash(s)}${s.length.toString(36)}`;

/** Преобразование прочитанных данных в записи РОСТ 2.0. Ничего не записывает. */
export function convertLegacy(data: LegacyData, store: Store, now = new Date()): LegacyPreview {
  const changes: Change[] = [];
  const exMap = new Map<string, string>();
  const customs = new Map<string, Data<"exercise">>();
  const exFor = (id: string, name: string, muscle: string) => {
    const key = `${id}|${name}`;
    if (exMap.has(key)) return exMap.get(key)!;
    const c = matchCatalog(name);
    let exId: string;
    if (c) exId = c.id;
    else {
      exId = `xl${hash(key)}`;
      const m = { chest: ["chest"], back: ["lats"], shoulders: ["shoulders"], arms: ["biceps", "triceps"], legs: ["quads", "glutes"] }[muscle] ?? [];
      customs.set(exId, { name: name.slice(0, 80), kind: "weight", muscles: m, secondary: [], equipment: [], places: ["gym"] });
    }
    exMap.set(key, exId);
    return exId;
  };

  // Профиль — только если в РОСТ 2.0 его ещё нет.
  if (!store.list("profile")[0]) {
    const p = data.profile;
    changes.push({
      c: "profile",
      id: "me",
      d: { name: "", createdAt: now.toISOString(), answers: { goal: p.goal === "gain" ? "muscle" : "maintain", sex: p.sex, age: p.age, height: p.height, weight: p.weight, activities: ["strength"], places: ["gym"], equipment: [], days: [], nutrition: "macros", program: "have" } },
    });
  }

  // Программа: дни Push/Pull/Legs как обычные дни своей программы (без привязки в РОСТ 2.0).
  const schedule = data.schedule ?? [];
  // Стандартная программа прежней версии, которую человек не сохранял, не переносится (и не порождает «своих» упражнений).
  const days = (data.savedPlan ? (["Push", "Pull", "Legs"] as const) : []).map((day) => ({
    id: `lgd${day}`,
    title: dayTitles[day],
    weekdays: schedule.map((d, i) => (d === day ? i : -1)).filter((i) => i >= 0),
    items: (data.plan[day] as LegacyExercise[]).map((e) => ({ id: `lgi${hash(day + e.id)}`, exId: exFor(e.id, e.name, e.muscle), target: { sets: e.sets, reps: e.reps } })),
  }));
  if (data.savedPlan) changes.push({ c: "program", id: "lgprog", d: { title: "Перенесённая программа", source: "legacy", days } });

  // Подходы журнала → занятия по workoutId.
  const groups = new Map<string, NonNullable<LegacyData["journal"]>>();
  for (const s of data.journal ?? []) groups.set(s.workoutId, [...(groups.get(s.workoutId) ?? []), s]);
  let sets = 0, tonnage = 0;
  for (const [wid, list] of groups) {
    const id = sid(wid);
    const first = list.reduce((a, b) => (a.createdAt < b.createdAt ? a : b));
    const last = list.reduce((a, b) => (a.createdAt > b.createdAt ? a : b));
    const items: Data<"session">["items"] = [];
    for (const s of [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      const exId = exFor(s.exerciseId, s.name, s.muscle);
      if (!items.some((i) => i.exId === exId)) items.push({ id: `lgi${hash(wid + exId)}`, exId, name: s.name.slice(0, 80), kind: "weight", target: {} });
    }
    const startedAt = Date.parse(first.createdAt);
    changes.push({ c: "session", id, d: { date: first.date, title: dayTitles[first.day] ?? first.day, status: "done", startedAt, endedAt: Math.max(startedAt + 60000, Date.parse(last.createdAt)), items, cur: 0 } });
    for (const s of list) {
      const exId = exFor(s.exerciseId, s.name, s.muscle);
      changes.push({ c: "set", id: `ls${hash(s.id)}${s.id.length.toString(36)}`, d: { sid: id, item: items.find((i) => i.exId === exId)!.id, exId, date: s.date, n: Date.parse(s.createdAt), kg: s.kg, reps: s.reps } });
      sets++;
      tonnage += s.kg * s.reps;
    }
  }
  for (const [id, d] of customs) changes.unshift({ c: "exercise", id, d });

  // Вес.
  const haveW = new Set(store.list("weight").map((w) => w.date));
  let weights = 0;
  for (const w of data.weights) {
    if (haveW.has(w.value.date)) continue;
    changes.push({ c: "weight", id: `wt${w.value.date.replace(/-/g, "")}`, d: { date: w.value.date, kg: w.value.kg } });
    weights++;
  }
  // Питание: в прежней версии значения на 100 г — переводим в значения порции.
  let foods = 0, kcal = 0;
  for (const page of data.foods ?? []) {
    for (const f of page.value.foods) {
      const k = f.grams / 100;
      const r = (v: number) => Math.round(v * k * 10) / 10;
      changes.push({ c: "food", id: `lf${hash(f.id)}`, d: { date: page.value.date, meal: 0, name: f.name, grams: f.grams, kcal: r(f.calories), p: r(f.protein), f: r(f.fat), c: r(f.carbs) } });
      foods++;
      kcal += r(f.calories);
    }
  }
  return { sessions: groups.size, sets, tonnage: Math.round(tonnage * 100) / 100, weights, foodDays: data.foods?.length ?? 0, foods, kcal: Math.round(kcal), conflicts: data.conflicts?.length ?? 0, programDays: data.savedPlan ? days.length : 0, changes };
}

/** Сверка после записи: количества и суммы в РОСТ 2.0 по перенесённым id. */
export function verifyLegacy(store: Store, p: LegacyPreview) {
  const ids = (c: string) => new Set(p.changes.filter((x) => x.c === c).map((x) => x.id));
  const sessions = ids("session"), sets = ids("set"), foods = ids("food");
  const gotSets = store.list("set").filter((s) => sets.has(s.id));
  const got = {
    sessions: store.list("session").filter((s) => sessions.has(s.id)).length,
    sets: gotSets.length,
    tonnage: Math.round(gotSets.reduce((n, s) => n + (s.kg ?? 0) * (s.reps ?? 0), 0) * 100) / 100,
    foods: store.list("food").filter((f) => foods.has(f.id)).length,
    kcal: Math.round(store.list("food").filter((f) => foods.has(f.id)).reduce((n, f) => n + (f.kcal ?? 0), 0)),
  };
  const ok = got.sessions === p.sessions && got.sets === p.sets && got.tonnage === p.tonnage && got.foods === p.foods && got.kcal === p.kcal;
  return { ok, got };
}
