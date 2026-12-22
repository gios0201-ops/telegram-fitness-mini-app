// Демо-режим: пример данных в памяти (MemoryDb). Тот же интерфейс и та же логика, что у личных записей,
// но ничего не пишется ни на диск, ни в облако. Расписание строится от текущей даты устройства.
import { MemoryDb } from "../data/db";
import type { Collection, Data, Entity, ProgramItem } from "../data/schema";
import { Store } from "../data/store";
import { addDays, mondayIndex } from "../shared/lib/dates";

export const demoStates = ["planned", "active", "done", "rest", "none"] as const;
export type DemoState = (typeof demoStates)[number];

const P = "demo-prog";
const upperA: ProgramItem[] = [
  { id: "a1", exId: "c-bench", target: { sets: 4, reps: 5, kg: 82.5, rest: 150 } },
  { id: "a2", exId: "c-row-barbell", target: { sets: 4, reps: 8, kg: 60, rest: 120 } },
  { id: "a3", exId: "c-db-ohp", target: { sets: 3, reps: 10, kg: 20, rest: 90 } },
  { id: "a4", exId: "c-pullup", target: { sets: 3, reps: 8, rest: 90 } },
  { id: "a5", exId: "c-curl", target: { sets: 3, reps: 12, kg: 12, rest: 60 } },
  { id: "a6", exId: "c-walk", target: { sec: 480 } },
];
const lowerA: ProgramItem[] = [
  { id: "b1", exId: "c-squat", target: { sets: 4, reps: 6, kg: 90, rest: 150 } },
  { id: "b2", exId: "c-rdl", target: { sets: 3, reps: 8, kg: 70, rest: 120 } },
  { id: "b3", exId: "c-lunge", target: { sets: 3, reps: 10, rest: 90 } },
  { id: "b4", exId: "c-plank", target: { sets: 3, sec: 45 } },
];
const names: Record<string, [string, Data<"session">["items"][number]["kind"]]> = {
  "c-bench": ["Жим штанги лёжа", "weight"],
  "c-row-barbell": ["Тяга штанги в наклоне", "weight"],
  "c-db-ohp": ["Жим гантелей сидя", "weight"],
  "c-pullup": ["Подтягивания", "reps"],
  "c-curl": ["Сгибание рук с гантелями", "weight"],
  "c-walk": ["Ходьба", "distance"],
  "c-squat": ["Приседание со штангой", "weight"],
  "c-rdl": ["Румынская тяга", "weight"],
  "c-lunge": ["Выпады", "reps"],
  "c-plank": ["Планка", "time"],
  "c-run": ["Бег", "distance"],
};

export async function demoStore(state: DemoState, today: string): Promise<Store> {
  const db = new MemoryDb();
  const ents: Entity[] = [];
  let n = 0;
  const put = <C extends Collection>(c: C, id: string, d: Data<C>) => ents.push({ c, id, rev: 1, at: 1_700_000_000_000 + n++, dev: "demo", d } as Entity);
  const wd = mondayIndex(today);
  // В «отдыхе» сегодня не тренировочный день; в остальных — тренировочный.
  const daysA = state === "rest" ? [(wd + 2) % 7] : [wd];
  const daysB = [(daysA[0] + 3) % 7];
  put("profile", "me", {
    name: "Алексей",
    createdAt: "2026-09-01T09:00:00.000Z",
    activeProgramId: state === "none" ? undefined : P,
    answers: { goal: "strength", sex: "male", age: 31, height: 182, weight: 79, level: "1to3y", activities: ["strength", "run"], places: ["gym"], equipment: ["barbell", "dumbbells", "pullup"], scheduleMode: "days", days: [...daysA, ...daysB].sort(), duration: 60, nutrition: "macros", program: "have" },
  });
  if (state !== "none")
    put("program", P, { title: "Сила 2 дня", source: "manual", days: [{ id: "dA", title: "Верх А", weekdays: daysA, items: upperA }, { id: "dB", title: "Низ А", weekdays: daysB, items: lowerA }] });

  const at = (date: string, h: number) => new Date(`${date}T${String(h).padStart(2, "0")}:00:00`).getTime();
  const session = (id: string, date: string, title: string, items: typeof upperA, status: "active" | "done", minutes: number, cur = 0) => {
    const startedAt = at(date, 18);
    put("session", id, {
      date,
      title,
      programId: state === "none" ? undefined : P,
      dayId: title === "Верх А" ? "dA" : "dB",
      status,
      startedAt,
      endedAt: status === "done" ? startedAt + minutes * 60000 : undefined,
      items: items.map((it) => ({ id: it.id, exId: it.exId, name: names[it.exId][0], kind: names[it.exId][1], target: it.target })),
      cur,
    });
    return startedAt;
  };
  const sets = (sid: string, date: string, start: number, item: string, exId: string, list: [kg: number | undefined, reps?: number, sec?: number, km?: number][]) =>
    list.forEach(([kg, reps, sec, km], i) => put("set", `${sid}-${item}-${i}`, { sid, item, exId, date, n: start + (n + i) * 1000, ...(kg !== undefined ? { kg } : {}), ...(reps ? { reps } : {}), ...(sec ? { sec } : {}), ...(km ? { km } : {}) }));

  // Прошлая неделя: «Верх А» — прошлые результаты для сравнения и рекорда.
  const prev = addDays(today, -7);
  const ps = session("demo-prev", prev, "Верх А", upperA, "done", 61);
  sets("demo-prev", prev, ps, "a1", "c-bench", [[80, 5], [80, 5], [80, 5], [80, 4]]);
  sets("demo-prev", prev, ps, "a2", "c-row-barbell", [[60, 8], [60, 8], [60, 8], [60, 7]]);
  sets("demo-prev", prev, ps, "a4", "c-pullup", [[undefined, 8], [undefined, 7], [undefined, 6]]);
  const lp = addDays(today, -4);
  const ls = session("demo-prev-b", lp, "Низ А", lowerA, "done", 52);
  sets("demo-prev-b", lp, ls, "b1", "c-squat", [[87.5, 6], [87.5, 6], [87.5, 6], [87.5, 5]]);
  sets("demo-prev-b", lp, ls, "b4", "c-plank", [[undefined, undefined, 45], [undefined, undefined, 40]]);

  if (state === "active") {
    const s = session("demo-today", today, "Верх А", upperA, "active", 0, 3);
    sets("demo-today", today, s, "a1", "c-bench", [[82.5, 5], [82.5, 5], [82.5, 5], [82.5, 5]]);
    sets("demo-today", today, s, "a2", "c-row-barbell", [[60, 8], [60, 8], [60, 8], [60, 8]]);
    sets("demo-today", today, s, "a3", "c-db-ohp", [[20, 10], [20, 10], [20, 9]]);
    sets("demo-today", today, s, "a4", "c-pullup", [[undefined, 8]]);
  }
  if (state === "done") {
    const s = session("demo-today", today, "Верх А", upperA, "done", 58, 5);
    sets("demo-today", today, s, "a1", "c-bench", [[82.5, 5], [82.5, 5], [82.5, 5], [82.5, 5]]);
    sets("demo-today", today, s, "a2", "c-row-barbell", [[60, 8], [60, 8], [60, 8], [60, 8]]);
    sets("demo-today", today, s, "a3", "c-db-ohp", [[20, 10], [20, 10], [20, 10]]);
    sets("demo-today", today, s, "a4", "c-pullup", [[undefined, 8], [undefined, 8], [undefined, 7]]);
    sets("demo-today", today, s, "a5", "c-curl", [[12, 12], [12, 12], [12, 11]]);
    sets("demo-today", today, s, "a6", "c-walk", [[undefined, undefined, 480, 0.8]]);
  }
  if (state === "none") {
    const y = addDays(today, -1);
    const s = at(y, 8);
    put("session", "demo-run", { date: y, title: "Бег", status: "done", startedAt: s, endedAt: s + 35 * 60000, items: [{ id: "r1", exId: "c-run", name: "Бег", kind: "distance", target: {} }], cur: 0 });
    put("set", "demo-run-1", { sid: "demo-run", item: "r1", exId: "c-run", date: y, n: s + 1, km: 6.2, sec: 2100 });
  }
  for (let i = 20; i >= 0; i -= 2) put("weight", `demo-w${i}`, { date: addDays(today, -i), kg: Math.round((79.6 - (20 - i) * 0.06) * 10) / 10 });
  put("food", "demo-f1", { date: today, meal: 0, name: "Овсянка на молоке", grams: 250, kcal: 310, p: 11, f: 8, c: 48 });
  put("food", "demo-f2", { date: today, meal: 1, name: "Курица с рисом", grams: 350, kcal: 560, p: 45, f: 12, c: 62 });
  put("food", "demo-f3", { date: today, meal: 3, name: "Яблоко", grams: 180 });
  for (let i = 0; i < 5; i++) put("water", `demo-wa${i}`, { date: today, ml: 250 });
  await db.write(ents, []);
  await db.setMeta("dev", "demo");
  return Store.open(db);
}
