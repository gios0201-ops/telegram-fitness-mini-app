// Опыт, уровни, серия и достижения — ВЫЧИСЛЯЮТСЯ из записей, а не копятся в журнале.
// Поэтому опыт нельзя получить дважды за одно действие, а правка или удаление записи сразу пересчитывает итог.
import { levelFromXp } from "./profile";
import { addDays, mondayIndex, weekStart } from "../shared/lib/dates";
import { totals, type SessionRec, type SetRec } from "./workout";

export type Inputs = {
  sessions: SessionRec[];
  sets: SetRec[];
  weights: { date: string }[];
  foods: { date: string }[];
  water: { date: string; ml: number }[];
  measures: { date: string }[];
  /** Дни недели (0 = Пн), в которые человек планирует тренироваться; пусто — свободный график. */
  plannedWeekdays: number[];
};

export type XpLine = { title: string; count: number; xp: number };

export const XP = { session: 50, set: 2, setCap: 30, weightDay: 5, foodDay: 10, waterDay: 5, measureDay: 10, waterGoalMl: 1500, weeklyTask: 20 } as const;

export type WeeklyTask = { id: string; title: string; progress: number; goal: number; done: boolean };

/**
 * Задания недели (пн–вс). Вычисляются из записей этой недели: выполнение нельзя «получить» дважды, а удаление записи
 * снимает выполнение. Цель по тренировкам — число плановых дней недели (свободный график — 3).
 */
export function weeklyTasks(i: Inputs, anyDayOfWeek: string): WeeklyTask[] {
  const from = weekStart(anyDayOfWeek), to = addDays(from, 6);
  const inWeek = (d: string) => d >= from && d <= to;
  const days = (l: { date: string }[]) => new Set(l.filter((x) => inWeek(x.date)).map((x) => x.date)).size;
  const water = new Map<string, number>();
  for (const w of i.water) if (inWeek(w.date)) water.set(w.date, (water.get(w.date) ?? 0) + w.ml);
  const t = (id: string, title: string, progress: number, goal: number): WeeklyTask => ({ id, title, progress: Math.min(progress, goal), goal, done: progress >= goal });
  const goalTrain = i.plannedWeekdays.length || 3;
  return [
    t("train", `Тренировки: ${goalTrain} за неделю`, i.sessions.filter((s) => s.status === "done" && inWeek(s.date)).length, goalTrain),
    t("food", "Питание: записи 5 дней", days(i.foods), 5),
    t("water", `Вода от ${XP.waterGoalMl / 1000} л: 4 дня`.replace(".", ","), [...water.values()].filter((ml) => ml >= XP.waterGoalMl).length, 4),
    t("weight", "Вес: 2 записи", days(i.weights), 2),
  ];
}

/** Все недели, в которых есть записи, → число выполненных заданий (каждое задание недели считается один раз). */
export function weeklyTasksDone(i: Inputs) {
  const weeks = new Set([...i.sessions.map((s) => s.date), ...i.foods.map((f) => f.date), ...i.water.map((w) => w.date), ...i.weights.map((w) => w.date)].map(weekStart));
  let n = 0;
  for (const w of weeks) n += weeklyTasks(i, w).filter((t) => t.done).length;
  return n;
}

export function xpBreakdown(i: Inputs): XpLine[] {
  const done = i.sessions.filter((s) => s.status === "done");
  const doneIds = new Set(done.map((s) => s.id));
  const setsBySession = new Map<string, number>();
  for (const s of i.sets) if (doneIds.has(s.sid)) setsBySession.set(s.sid, (setsBySession.get(s.sid) ?? 0) + 1);
  const setXp = [...setsBySession.values()].reduce((n, c) => n + Math.min(c, XP.setCap), 0);
  const days = (l: { date: string }[]) => new Set(l.map((x) => x.date)).size;
  const waterDays = new Map<string, number>();
  for (const w of i.water) waterDays.set(w.date, (waterDays.get(w.date) ?? 0) + w.ml);
  const waterGoal = [...waterDays.values()].filter((ml) => ml >= XP.waterGoalMl).length;
  return [
    { title: "Завершённые тренировки", count: done.length, xp: done.length * XP.session },
    { title: "Подходы (до 30 за занятие)", count: [...setsBySession.values()].reduce((a, b) => a + b, 0), xp: setXp * XP.set },
    { title: "Дни с записью питания", count: days(i.foods), xp: days(i.foods) * XP.foodDay },
    { title: "Дни с записью веса", count: days(i.weights), xp: days(i.weights) * XP.weightDay },
    { title: "Дни с замерами", count: days(i.measures), xp: days(i.measures) * XP.measureDay },
    { title: `Дни с водой от ${XP.waterGoalMl / 1000} л`, count: waterGoal, xp: waterGoal * XP.waterDay },
    { title: "Выполненные задания недели", count: weeklyTasksDone(i), xp: weeklyTasksDone(i) * XP.weeklyTask },
  ];
}

export function xpTotal(i: Inputs) {
  const xp = xpBreakdown(i).reduce((n, l) => n + l.xp, 0);
  return { xp, ...levelFromXp(xp) };
}

/**
 * Серия активности в днях. Отдых не обрывает серию: при заданных днях недели обрывает только пропущенный плановый день,
 * при свободном графике — больше двух дней подряд без тренировки. Сегодняшний несделанный день не считается пропуском.
 */
export function streak(i: Inputs, today: string): { days: number; workouts: number } {
  const trained = new Set(i.sessions.filter((s) => s.status === "done").map((s) => s.date));
  if (!trained.size) return { days: 0, workouts: 0 };
  let days = 0, workouts = 0, gap = 0;
  // Сегодня ещё можно потренироваться: если занятия нет, отсчёт идёт со вчера.
  let d = trained.has(today) ? today : addDays(today, -1);
  for (let n = 0; n < 3660; n++, d = addDays(d, -1)) {
    if (trained.has(d)) {
      days += 1 + gap;
      gap = 0;
      workouts++;
      continue;
    }
    const planned = i.plannedWeekdays.length ? i.plannedWeekdays.includes(mondayIndex(d)) : false;
    if (i.plannedWeekdays.length ? planned : gap >= 2) break;
    gap++;
  }
  return { days, workouts };
}

export type Badge = { id: string; title: string; hint: string; done: boolean; progress: number; goal: number; date?: string };

export function badges(i: Inputs): Badge[] {
  const done = i.sessions.filter((s) => s.status === "done").sort((a, b) => a.date.localeCompare(b.date));
  const doneIds = new Set(done.map((s) => s.id));
  const sets = i.sets.filter((s) => doneIds.has(s.sid));
  const tonnage = totals(sets).tonnage;
  const km = totals(sets).km;
  const foodDays = new Set(i.foods.map((f) => f.date)).size;
  const b = (id: string, title: string, hint: string, progress: number, goal: number, date?: string): Badge => ({ id, title, hint, progress: Math.min(progress, goal), goal, done: progress >= goal, date: progress >= goal ? date : undefined });
  return [
    b("first", "Первая тренировка", "Завершите одно занятие", done.length, 1, done[0]?.date),
    b("w10", "10 тренировок", "Завершите 10 занятий", done.length, 10, done[9]?.date),
    b("w50", "50 тренировок", "Завершите 50 занятий", done.length, 50, done[49]?.date),
    b("t10", "10 тонн", "Суммарный тоннаж 10 000 кг", Math.round(tonnage), 10000),
    b("t100", "100 тонн", "Суммарный тоннаж 100 000 кг", Math.round(tonnage), 100000),
    b("km42", "Марафон по частям", "Суммарно 42,2 км бега, ходьбы или плавания", Math.round(km * 10) / 10, 42.2),
    b("food7", "Неделя питания", "7 дней с записью питания", foodDays, 7),
    b("weight10", "Под контролем", "10 записей веса", new Set(i.weights.map((w) => w.date)).size, 10),
  ];
}
