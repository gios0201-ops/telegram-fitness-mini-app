// Общие части тренировок: итог в собственных единицах и запуск занятия.
import type { Ctx } from "../../app/ctx";
import { newId } from "../../data/store";
import type { Data } from "../../data/schema";
import { itemsFromDay, type ExInfo, type ProgramRec, type SessionRec, type Totals } from "../../domain/workout";
import { fmt, plural, secText } from "../../shared/lib/format";

export function TotalsLine({ t }: { t: Totals }) {
  const parts = [
    `${t.sets} ${plural(t.sets, "подход", "подхода", "подходов")}`,
    t.reps ? `${t.reps} повт.` : "",
    t.tonnage ? `${fmt(t.tonnage)} кг` : "",
    t.km ? `${fmt(t.km)} км` : "",
    t.sec ? secText(t.sec) : "",
  ].filter(Boolean);
  return (
    <p className="totals num" data-testid="totals">
      {parts.join(" · ")}
    </p>
  );
}

/** Активное занятие (не более одного): «Продолжить» ведёт к нему, новое не создаётся поверх. */
export const activeSession = (sessions: SessionRec[]) => sessions.filter((s) => s.status === "active").sort((a, b) => b.startedAt - a.startedAt)[0];

/** «Начать»: создаёт занятие из дня программы и сразу открывает первое упражнение. */
export async function startSession(app: Ctx, opts: { program?: ProgramRec; dayId?: string; title?: string; date?: string; info: (id: string) => ExInfo | undefined }) {
  const running = activeSession(app.store.list("session") as SessionRec[]);
  if (running) {
    app.toast("Сначала завершите идущее занятие");
    return app.go({ k: "session", id: running.id });
  }
  const day = opts.program?.days.find((d) => d.id === opts.dayId) ?? opts.program?.days[0];
  const d: Data<"session"> = {
    date: opts.date ?? app.today,
    title: opts.title ?? (opts.program && day ? (opts.program.days.length > 1 ? day.title : opts.program.title) : "Свободное занятие"),
    programId: opts.program?.id,
    dayId: day?.id,
    status: "active",
    startedAt: Date.now(),
    items: day ? itemsFromDay(day, opts.info) : [],
    cur: 0,
  };
  const id = newId("w");
  const err = await app.save([{ c: "session", id, d }]);
  if (err) return app.toast(err, true);
  app.go({ k: "session", id });
}
