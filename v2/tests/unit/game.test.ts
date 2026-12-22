import { describe, expect, it } from "vitest";
import { weeklyTasks, weeklyTasksDone, xpBreakdown, type Inputs } from "../../src/domain/gamification";
import type { SessionRec } from "../../src/domain/workout";

const sess = (id: string, date: string): SessionRec => ({ id, date, title: "З", status: "done", startedAt: 1, items: [], cur: 0 }) as unknown as SessionRec;
const base = (over: Partial<Inputs> = {}): Inputs => ({ sessions: [], sets: [], weights: [], foods: [], water: [], measures: [], plannedWeekdays: [], ...over });

describe("задания недели", () => {
  it("вычисляются из записей недели и не начисляются дважды", () => {
    // Неделя пн 2026-12-21 … вс 2026-12-27.
    const i = base({ sessions: [sess("a", "2026-12-21"), sess("b", "2026-12-23"), sess("c", "2026-12-25")], weights: [{ date: "2026-12-21" }, { date: "2026-12-21" }, { date: "2026-12-24" }] });
    const w = weeklyTasks(i, "2026-12-22");
    expect(w.find((t) => t.id === "train")).toMatchObject({ progress: 3, goal: 3, done: true });
    // Две записи веса в один день — один день.
    expect(w.find((t) => t.id === "weight")).toMatchObject({ progress: 2, done: true });
    expect(weeklyTasksDone(i)).toBe(2);
    const line = xpBreakdown(i).find((l) => l.title === "Выполненные задания недели")!;
    expect(line.xp).toBe(40);
    // Удалили занятие — задание снова не выполнено, опыт пересчитан.
    const after = base({ ...i, sessions: i.sessions.slice(1) });
    expect(weeklyTasksDone(after)).toBe(1);
    // Записи прошлой недели не попадают в текущую.
    expect(weeklyTasks(base({ sessions: [sess("x", "2026-12-20")] }), "2026-12-22")[0].progress).toBe(0);
  });
  it("цель по тренировкам — число плановых дней", () => {
    expect(weeklyTasks(base({ plannedWeekdays: [0, 2] }), "2026-12-22")[0].goal).toBe(2);
  });
});
