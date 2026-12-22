// Главная: «Что мне сделать сейчас?». Состояние дня вычисляется из записей: идущее занятие, завершённое сегодня,
// день программы по расписанию, день отдыха, первый шаг по ответу анкеты. Демо — тот же экран на данных в памяти.
import { useMemo, type ReactNode } from "react";
import { useApp, useExInfo, useList } from "../../app/ctx";
import { nutritionTarget, weekDays } from "../../domain/profile";
import { dayForWeekday, plannedSets, sessionMinutes, sessionRecords, targetLabel, totals, type ProgramRec, type SessionRec, type SetRec } from "../../domain/workout";
import { foodTotals } from "../../domain/nutrition";
import { addDays, fromIso, greeting, longDate, mondayIndex, relativeDay, weekStart } from "../../shared/lib/dates";
import { fmt, plural } from "../../shared/lib/format";
import { Icon } from "../../shared/ui/icons";
import { Avatar, Button } from "../../shared/ui/kit";
import { activeSession, startSession, TotalsLine } from "../workout/parts";
import type { HomeSheet } from "./sheets";

export type DayMark = "done" | "active" | "plan" | "missed" | "none";

export function useDayInfo() {
  const app = useApp();
  const profile = useList("profile")[0];
  const programs = useList("program") as ProgramRec[];
  const sessions = useList("session") as SessionRec[];
  const program = programs.find((p) => p.id === profile?.activeProgramId && !p.archived);
  return useMemo(() => {
    const planned = (date: string) => {
      const wd = mondayIndex(date);
      if (program && program.days.some((d) => d.weekdays.length)) return !!dayForWeekday(program, wd);
      return profile?.answers.scheduleMode === "days" && profile.answers.days.includes(wd);
    };
    const mark = (date: string): DayMark => {
      const list = sessions.filter((s) => s.date === date);
      if (list.some((s) => s.status === "done")) return "done";
      if (list.some((s) => s.status === "active")) return "active";
      if (planned(date)) return date < app.today ? "missed" : "plan";
      return "none";
    };
    return { program, planned, mark };
  }, [program, profile, sessions, app.today]);
}

export function Home({ open }: { open: (s: HomeSheet) => void }) {
  const app = useApp();
  const profile = useList("profile")[0];
  const name = profile?.name ?? "";
  return (
    <div className="home">
      <header className="top">
        <div className="top__text">
          <p className="top__date">{longDate(app.today)}</p>
          <h1 className="top__hello">{name ? `${greeting()}, ${name}` : greeting()}</h1>
        </div>
        <button type="button" className="top__me" onClick={() => app.tab("profile")} aria-label="Профиль">
          <Avatar name={name} photo={app.demo ? undefined : app.user.photo} size={40} />
        </button>
      </header>
      <Week open={open} />
      <Hero />
      <Today open={open} />
    </div>
  );
}

const markText = { done: "есть запись", active: "занятие идёт", plan: "по плану", missed: "по плану, не отмечено", none: "без плана" } as const;

function Week({ open }: { open: (s: HomeSheet) => void }) {
  const app = useApp();
  const { mark } = useDayInfo();
  const start = weekStart(app.today);
  return (
    <section className="week" aria-labelledby="week-title">
      <div className="week__head">
        <h2 id="week-title" className="label">
          Неделя
        </h2>
        {app.demo && (
          <button type="button" className="demo-tag" onClick={() => open({ kind: "demo" })} aria-label="Демо-режим: выбрать состояние или выйти">
            Демо
          </button>
        )}
        <button type="button" className="link link--inline" onClick={() => open({ kind: "calendar" })}>
          <Icon name="calendar" size={18} /> Месяц
        </button>
      </div>
      <div className="week__days">
        {weekDays.map((label, i) => {
          const date = addDays(start, i);
          const m = mark(date);
          return (
            <button key={date} type="button" className={`day is-${m}${date === app.today ? " is-today" : ""}`} aria-label={`${longDate(date)}: ${markText[m]}`} aria-current={date === app.today ? "date" : undefined} onClick={() => open({ kind: "day", date })}>
              <span className="day__name">{label}</span>
              <span className="day__num">{fromIso(date).getDate()}</span>
              <span className="day__lane" aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </section>
  );
}

function HeroBox({ eyebrow, title, tone, children }: { eyebrow: string; title: string; tone?: string; children: ReactNode }) {
  return (
    <section className={`hero${tone ? " hero--" + tone : ""}`} aria-labelledby="hero-title">
      <p className="hero__eyebrow">{eyebrow}</p>
      <h2 id="hero-title">{title}</h2>
      {children}
    </section>
  );
}

function Hero() {
  const app = useApp();
  const info = useExInfo();
  const profile = useList("profile")[0];
  const sessions = useList("session") as SessionRec[];
  const sets = useList("set") as SetRec[];
  const { program, planned } = useDayInfo();
  const active = activeSession(sessions);

  if (active) {
    const it = active.items[active.cur];
    const mine = sets.filter((s) => s.sid === active.id);
    const n = it ? mine.filter((s) => s.item === it.id && !s.drop).length : 0;
    return (
      <HeroBox tone="active" eyebrow="Тренировка идёт" title={it?.name ?? active.title}>
        {it && <p className="hero__now num">{n >= plannedSets(it) ? `Выполнено подходов: ${n}` : it.target.work ? "Интервалы" : `Подход ${n + 1} из ${plannedSets(it)}`}</p>}
        <p className="hero__text">
          {active.title}
          {active.items.length > 0 && ` · упражнение ${active.cur + 1} из ${active.items.length}`}
        </p>
        {active.items.length > 1 && (
          <div className="track" role="progressbar" aria-label="Упражнения" aria-valuemin={0} aria-valuemax={active.items.length} aria-valuenow={active.cur}>
            {active.items.map((x, i) => (
              <span key={x.id} className={mine.filter((s) => s.item === x.id && !s.drop).length >= plannedSets(x) ? "is-done" : i === active.cur ? "is-now" : ""} />
            ))}
          </div>
        )}
        <Button wide icon="play" onClick={() => app.go({ k: "session", id: active.id })}>
          Продолжить
        </Button>
      </HeroBox>
    );
  }

  const doneToday = sessions.filter((s) => s.status === "done" && s.date === app.today).sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))[0];
  if (doneToday) {
    const mine = sets.filter((s) => s.sid === doneToday.id);
    const recs = sessionRecords(doneToday, sets, (id) => info(id)?.kind ?? "weight");
    return (
      <HeroBox tone="done" eyebrow="Тренировка завершена" title={doneToday.title}>
        <p className="hero__now num">{sessionMinutes(doneToday)} мин</p>
        <TotalsLine t={totals(mine)} />
        {recs[0] && (
          <p className="hero__note">
            <Icon name="trophy" size={18} /> Рекорд: {recs[0].label} — {info(recs[0].exId)?.name.toLowerCase()}
          </p>
        )}
        <Button wide variant="secondary" onClick={() => app.go({ k: "history", id: doneToday.id })}>
          Посмотреть итог
        </Button>
      </HeroBox>
    );
  }

  const day = program ? dayForWeekday(program, mondayIndex(app.today)) : undefined;
  if (program && day) {
    const shown = day.items.slice(0, 2);
    return (
      <HeroBox eyebrow="Сегодня по плану" title={program.days.length > 1 ? day.title : program.title}>
        <p className="hero__text">
          {day.items.length} {plural(day.items.length, "упражнение", "упражнения", "упражнений")}
          {program.days.length > 1 ? ` · ${program.title}` : ""}
        </p>
        <ol className="mini-list">
          {shown.map((e) => (
            <li key={e.id}>
              <span>{info(e.exId)?.name}</span>
              <span className="num">{targetLabel(e.target, info(e.exId)?.kind ?? "weight", e.exId)}</span>
            </li>
          ))}
          {day.items.length > shown.length && <li className="mini-list__more">и ещё {day.items.length - shown.length}</li>}
        </ol>
        <Button wide icon="play" onClick={() => void startSession(app, { program, dayId: day.id, info })}>
          Начать
        </Button>
      </HeroBox>
    );
  }

  if (program && program.days.some((d) => d.weekdays.length)) {
    let next: string | undefined;
    for (let i = 1; i <= 7 && !next; i++) if (planned(addDays(app.today, i))) next = addDays(app.today, i);
    const nextDay = next ? dayForWeekday(program, mondayIndex(next)) : undefined;
    return (
      <HeroBox tone="rest" eyebrow="Сегодня" title="День отдыха">
        {next && (
          <p className="hero__text">
            Следующее занятие: <b>{nextDay?.title ?? program.title}</b> — {longDate(next).toLowerCase()}
          </p>
        )}
        <Button wide icon="plus" onClick={() => void startSession(app, { info })}>
          Записать активность
        </Button>
      </HeroBox>
    );
  }

  if (program)
    return (
      <HeroBox eyebrow="Ваша программа" title={program.title}>
        <p className="hero__text">Дни недели не выбраны — начните любой день.</p>
        {program.days.map((d) => (
          <Button key={d.id} wide icon="play" variant={d === program.days[0] ? "primary" : "secondary"} onClick={() => void startSession(app, { program, dayId: d.id, info })}>
            {program.days.length > 1 ? `Начать: ${d.title}` : "Начать"}
          </Button>
        ))}
      </HeroBox>
    );

  const last = sessions.filter((s) => s.status === "done").sort((a, b) => b.startedAt - a.startedAt)[0];
  if (last)
    return (
      <HeroBox eyebrow="Последнее занятие" title={`${last.title} · ${sessionMinutes(last)} мин`}>
        <p className="hero__text">{capital(relativeDay(last.date, app.today))}</p>
        <Button wide icon="plus" onClick={() => void startSession(app, { info })}>
          Записать занятие
        </Button>
        <button type="button" className="link link--start" onClick={() => app.go({ k: "program" })}>
          Создать программу
        </button>
      </HeroBox>
    );

  const p = profile?.answers.program;
  if (p === "have")
    return (
      <HeroBox eyebrow="Первый шаг" title="Добавьте свою программу">
        <p className="hero__text">Вставьте текст или загрузите таблицу — распознаем, покажем и сохраним после вашего подтверждения.</p>
        <Button wide icon="import" onClick={() => app.go({ k: "import" })}>
          Вставить программу
        </Button>
      </HeroBox>
    );
  if (p === "build")
    return (
      <HeroBox eyebrow="Первый шаг" title="Создайте первое занятие">
        <p className="hero__text">Название и упражнения из каталога или свои. Остальное добавите потом.</p>
        <Button wide icon="plus" onClick={() => app.go({ k: "program" })}>
          Создать занятие
        </Button>
      </HeroBox>
    );
  if (p === "learn")
    return (
      <HeroBox eyebrow="Первый шаг" title="Как составить программу">
        <p className="hero__text">Короткий гайд о структуре занятия и подбор упражнений под ваш инвентарь.</p>
        <Button wide icon="book" onClick={() => app.go({ k: "guide" })}>
          Открыть гайд
        </Button>
      </HeroBox>
    );
  return (
    <HeroBox eyebrow="Первый шаг" title="Запишите занятие">
      <p className="hero__text">Пробежка, тренировка в зале или дома — программа для этого не нужна.</p>
      <Button wide icon="plus" onClick={() => void startSession(app, { info })}>
        Записать занятие
      </Button>
    </HeroBox>
  );
}
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Today({ open }: { open: (s: HomeSheet) => void }) {
  const profile = useList("profile")[0];
  const showFood = profile?.answers.nutrition !== "off";
  return (
    <section className="today" aria-label="Записи за сегодня">
      <WeightRow open={open} />
      {showFood && <FoodBlock />}
      {showFood && <WaterRow open={open} />}
    </section>
  );
}

function WeightRow({ open }: { open: (s: HomeSheet) => void }) {
  const app = useApp();
  const w = useList("weight").sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  return (
    <button type="button" className="row" onClick={() => open({ kind: "weight" })}>
      <Icon name="scale" />
      <span className="row__main">
        <span className="row__title">Вес</span>
        <span className="row__sub">{w ? `${fmt(w.kg)} кг · ${relativeDay(w.date, app.today)}` : "Записать первый замер"}</span>
      </span>
      <Icon name="plus" size={20} />
    </button>
  );
}

function FoodBlock() {
  const app = useApp();
  const profile = useList("profile")[0];
  const foods = useList("food").filter((f) => f.date === app.today);
  const mode = profile?.answers.nutrition ?? "diary";
  const target = profile ? nutritionTarget(profile.answers) : undefined;
  const t = foodTotals(foods);
  return (
    <section className="food" aria-labelledby="food-title">
      <div className="food__head">
        <h2 id="food-title" className="label">
          Питание
        </h2>
        <Button variant="secondary" icon="plus" onClick={() => app.go({ k: "food" })}>
          Продукт
        </Button>
      </div>
      {foods.length === 0 ? (
        <p className="muted">Сегодня записей нет.</p>
      ) : mode === "diary" ? (
        <p className="food__line">
          {foods.length} {plural(foods.length, "запись", "записи", "записей")}: {foods.map((f) => f.name).join(", ")}
        </p>
      ) : (
        <>
          <p className="food__kcal">
            <b className="num">{t.kcal.none ? "—" : Math.round(t.kcal.sum).toLocaleString("ru-RU")}</b>
            {target ? <span className="num"> из {target.calories.toLocaleString("ru-RU")} ккал</span> : <span> ккал</span>}
          </p>
          {t.kcal.partial && !t.kcal.none && <p className="note">Неполный итог: не у всех записей указаны калории.</p>}
          {mode === "macros" && (
            <dl className="macros">
              {(["p", "f", "c"] as const).map((k) => (
                <div key={k} className={`macro tone-${{ p: "protein", f: "fat", c: "carbs" }[k]}`}>
                  <dt>{{ p: "Белки", f: "Жиры", c: "Углеводы" }[k]}</dt>
                  <dd className="num">
                    {t[k].none ? "—" : `${t[k].partial ? "≥ " : ""}${Math.round(t[k].sum)}`}
                    {target && <small> / {target[{ p: "protein", f: "fat", c: "carbs" }[k] as "protein"]} г</small>}
                    {!target && !t[k].none && <small> г</small>}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </>
      )}
    </section>
  );
}

function WaterRow({ open }: { open: (s: HomeSheet) => void }) {
  const app = useApp();
  const todays = useList("water").filter((w) => w.date === app.today).sort((a, b) => a.at - b.at);
  const ml = todays.reduce((n, w) => n + w.ml, 0);
  return (
    <section className="water" aria-label="Вода">
      <div className="water__info">
        <Icon name="drop" />
        <span>
          <span className="row__title">Вода</span>
          <span className="row__sub num" aria-live="polite">
            {ml ? `${fmt(ml / 1000)} л · ${todays.length} ${plural(todays.length, "запись", "записи", "записей")}` : "Сегодня не записано"}
          </span>
        </span>
      </div>
      <div className="water__actions">
        <Button variant="secondary" onClick={() => void app.save([{ c: "water", id: `wa${Date.now().toString(36)}`, d: { date: app.today, ml: 250 } }])} label="Добавить 250 мл воды">
          +250 мл
        </Button>
        <Button variant="ghost" onClick={() => open({ kind: "water" })}>
          Другой объём
        </Button>
        {todays.length > 0 && <Button variant="ghost" icon="undo" label="Отменить последнюю запись воды" onClick={() => void app.save([{ c: "water", id: todays.at(-1)!.id, d: null }], "Последняя запись воды отменена")} />}
      </div>
    </section>
  );
}
