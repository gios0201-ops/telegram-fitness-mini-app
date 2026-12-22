// Достижения и опыт: всё считается из записей. Удалили занятие — опыт уменьшился; повторного начисления нет.
import { useMemo } from "react";
import { useApp, useList } from "../../app/ctx";
import { badges, streak, weeklyTasks, xpBreakdown, xpTotal, type Inputs } from "../../domain/gamification";
import type { ProgramRec, SessionRec, SetRec } from "../../domain/workout";
import { shortDate } from "../../shared/lib/dates";
import { fmt, plural } from "../../shared/lib/format";
import { Icon } from "../../shared/ui/icons";
import { Button } from "../../shared/ui/kit";

export function useGameInputs(): Inputs {
  const sessions = useList("session") as SessionRec[];
  const sets = useList("set") as SetRec[];
  const weights = useList("weight");
  const foods = useList("food");
  const water = useList("water");
  const measures = useList("measure");
  const programs = useList("program") as ProgramRec[];
  const profile = useList("profile")[0];
  return useMemo(() => {
    const active = programs.find((p) => p.id === profile?.activeProgramId && !p.archived);
    const fromProgram = active ? [...new Set(active.days.flatMap((d) => d.weekdays))] : [];
    const plannedWeekdays = fromProgram.length ? fromProgram : profile?.answers.scheduleMode === "days" ? profile.answers.days : [];
    return { sessions, sets, weights, foods, water, measures, plannedWeekdays };
  }, [sessions, sets, weights, foods, water, measures, programs, profile]);
}

export function Achievements() {
  const app = useApp();
  const inputs = useGameInputs();
  const total = xpTotal(inputs);
  const lines = xpBreakdown(inputs);
  const st = streak(inputs, app.today);
  const list = badges(inputs);
  const week = weeklyTasks(inputs, app.today);
  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={app.back} />
        <h1>Достижения</h1>
        <span />
      </header>
      <section className="hero" aria-label="Уровень">
        <p className="hero__eyebrow">Уровень {total.level}</p>
        <h2 className="num">{fmt(total.xp)} XP</h2>
        <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={total.need} aria-valuenow={total.into} aria-label="До следующего уровня">
          <span style={{ width: `${Math.round((total.into / total.need) * 100)}%` }} />
        </div>
        <p className="muted num">
          До уровня {total.level + 1}: {fmt(total.need - total.into)} XP
        </p>
      </section>
      <p className="label">Серия</p>
      <p className="num">
        <Icon name="flame" size={18} /> {st.days} {plural(st.days, "день", "дня", "дней")} · {st.workouts} {plural(st.workouts, "тренировка", "тренировки", "тренировок")}
      </p>
      <p className="muted">Дни отдыха серию не прерывают. Обрывает её только пропущенный плановый день{inputs.plannedWeekdays.length ? "" : " (при свободном графике — больше двух дней подряд без занятий)"}.</p>
      <p className="label">Задания этой недели</p>
      <ul className="list" aria-label="Задания недели">
        {week.map((w) => (
          <li key={w.id} className={`row row--static${w.done ? " is-done" : ""}`}>
            <Icon name={w.done ? "check" : "target"} size={20} />
            <span className="row__main">
              <span className="row__title">{w.title}</span>
              <span className="row__sub num">
                {w.done ? "выполнено" : `${w.progress} из ${w.goal}`}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <p className="label">Откуда опыт</p>
      <ul className="list">
        {lines.map((l) => (
          <li key={l.title} className="row row--static">
            <span className="row__main">
              <span className="row__title">{l.title}</span>
              <span className="row__sub num">{l.count}</span>
            </span>
            <span className="num">+{fmt(l.xp)}</span>
          </li>
        ))}
      </ul>
      <p className="label">Награды</p>
      <ul className="badges">
        {list.map((b) => (
          <li key={b.id} className={b.done ? "is-done" : ""}>
            <Icon name={b.done ? "medal" : "lock"} size={22} />
            <span>
              <b>{b.title}</b>
              <small className="num">{b.done ? (b.date ? `получено ${shortDate(b.date)}` : "получено") : `${b.hint}: ${fmt(b.progress)} из ${fmt(b.goal)}`}</small>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
