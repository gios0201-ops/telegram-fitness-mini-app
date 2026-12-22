// Листы главной: вес, вода, календарь месяца, день (тот же лист из недели и месяца), демо-меню.
import { useRef, useState } from "react";
import { useApp, useExInfo, useList } from "../../app/ctx";
import { newId } from "../../data/store";
import { sessionMinutes, totals, type SessionRec, type SetRec } from "../../domain/workout";
import { weekDays } from "../../domain/profile";
import { foodTotals } from "../../domain/nutrition";
import { addDays, fromIso, longDate, monthTitle, shortDate, todayIso } from "../../shared/lib/dates";
import { fmt, parseDec, parseInt10, plural } from "../../shared/lib/format";
import { Icon } from "../../shared/ui/icons";
import { Button, Field, FormError, Sheet } from "../../shared/ui/kit";
import { startSession } from "../workout/parts";
import { useDayInfo, type DayMark } from "./Home";

export type HomeSheet = { kind: "weight" } | { kind: "water" } | { kind: "calendar"; month?: { y: number; m: number } } | { kind: "day"; date: string; from?: HomeSheet } | { kind: "demo" };

export function WeightSheet({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const weights = useList("weight").sort((a, b) => a.date.localeCompare(b.date));
  const todays = weights.find((w) => w.date === app.today);
  const prev = weights.filter((w) => w.date !== app.today).at(-1);
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const [err, setErr] = useState("");
  const busy = useRef(false);
  const save = async () => {
    const r = parseDec(text, 20, 400, "кг");
    if (r.error || r.value === undefined) return setError(r.error ?? "Укажите вес");
    if (busy.current) return;
    busy.current = true;
    // Одна запись веса на дату: id из даты — повтор и двойное нажатие не создают дубль.
    const e = await app.save([{ c: "weight", id: todays?.id ?? `wt${app.today.replace(/-/g, "")}`, d: { date: app.today, kg: r.value } }], "Вес записан");
    busy.current = false;
    if (e) setErr(e);
    else onClose();
  };
  return (
    <Sheet title="Записать вес" onClose={onClose}>
      {todays ? (
        <p className="context context--warn">
          Сегодня уже записано <b>{fmt(todays.kg)} кг</b>. Новое значение заменит эту запись.
        </p>
      ) : prev ? (
        <p className="context">
          Предыдущий замер: <b>{fmt(prev.kg)} кг</b> — {shortDate(prev.date)}
        </p>
      ) : (
        <p className="context">Это будет первый замер.</p>
      )}
      <Field label="Вес сегодня" unit="кг" inputMode="decimal" maxLength={6} value={text} onChange={(v) => (setText(v), setError(undefined))} error={error} autoFocus />
      <FormError text={err} />
      <Button wide onClick={() => void save()}>
        {todays ? "Заменить запись за сегодня" : "Сохранить"}
      </Button>
    </Sheet>
  );
}

export function WaterSheet({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();
  const [err, setErr] = useState("");
  const id = useRef(newId("wa")).current;
  const add = async (ml: number) => {
    const e = await app.save([{ c: "water", id, d: { date: app.today, ml } }], `Вода: +${ml} мл`);
    if (e) setErr(e);
    else onClose();
  };
  return (
    <Sheet title="Вода" onClose={onClose}>
      <div className="chips">
        {[150, 330, 500, 750].map((ml) => (
          <button key={ml} type="button" className="chip" onClick={() => void add(ml)}>
            {ml} мл
          </button>
        ))}
      </div>
      <Field label="Объём" unit="мл" inputMode="numeric" maxLength={4} value={text} onChange={(v) => (setText(v), setError(undefined))} error={error} />
      <FormError text={err} />
      <Button
        wide
        onClick={() => {
          const r = parseInt10(text, 10, 3000, "мл");
          if (r.error || r.value === undefined) return setError(r.error ?? "Укажите объём");
          void add(r.value);
        }}
      >
        Добавить
      </Button>
    </Sheet>
  );
}

export function CalendarSheet({ month, onMonth, onDay, onClose }: { month?: { y: number; m: number }; onMonth: (m: { y: number; m: number }) => void; onDay: (date: string) => void; onClose: () => void }) {
  const app = useApp();
  const { mark } = useDayInfo();
  const cur = { y: Number(app.today.slice(0, 4)), m: Number(app.today.slice(5, 7)) - 1 };
  const { y, m } = month ?? cur;
  const first = new Date(y, m, 1);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(y, m + 1, 0).getDate();
  const iso = (d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const shift = (k: number) => {
    const d = new Date(y, m + k, 1);
    onMonth({ y: d.getFullYear(), m: d.getMonth() });
  };
  const isCur = y === cur.y && m === cur.m;
  return (
    <Sheet title="Календарь" onClose={onClose}>
      <div className="month__nav">
        <Button variant="ghost" icon="chevronLeft" label="Предыдущий месяц" onClick={() => shift(-1)} />
        <p className="month__title">{monthTitle(y, m)}</p>
        <Button variant="ghost" icon="chevronRight" label="Следующий месяц" onClick={() => shift(1)} />
      </div>
      {!isCur && (
        <button type="button" className="link month__today" onClick={() => onMonth(cur)}>
          Сегодня
        </button>
      )}
      <div className="month__grid">
        {weekDays.map((w) => (
          <span key={w} className="month__wd">
            {w}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={"e" + i} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const date = iso(i + 1);
          const mk: DayMark = mark(date);
          return (
            <button key={date} type="button" className={`mday is-${mk}${date === app.today ? " is-today" : ""}`} aria-label={`${longDate(date)}`} onClick={() => onDay(date)}>
              {i + 1}
              <span className="day__lane" aria-hidden="true" />
            </button>
          );
        })}
      </div>
      <p className="legend">
        <span className="legend__done" /> есть запись <span className="legend__plan" /> по плану
      </p>
    </Sheet>
  );
}

export function DaySheet({ date, onClose, back }: { date: string; onClose: () => void; back?: () => void }) {
  const app = useApp();
  const info = useExInfo();
  const sessions = (useList("session") as SessionRec[]).filter((s) => s.date === date);
  const sets = useList("set") as SetRec[];
  const foods = useList("food").filter((f) => f.date === date);
  const water = useList("water").filter((w) => w.date === date);
  const weight = useList("weight").find((w) => w.date === date);
  const { planned } = useDayInfo();
  const ft = foodTotals(foods);
  const future = date > app.today;
  return (
    <Sheet title={longDate(date)} onClose={onClose} back={back}>
      {sessions.length ? (
        <ul className="list">
          {sessions.map((s) => (
            <li key={s.id}>
              <button type="button" className="row" onClick={() => (onClose(), app.go(s.status === "active" ? { k: "session", id: s.id } : { k: "history", id: s.id }))}>
                <Icon name="dumbbell" />
                <span className="row__main">
                  <span className="row__title">{s.title}</span>
                  <span className="row__sub num">
                    {s.status === "active" ? "идёт" : `${sessionMinutes(s)} мин`} · {totals(sets.filter((x) => x.sid === s.id)).sets} подх.
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{planned(date) ? (date < app.today ? "Было по плану, записей нет." : "По плану.") : "Занятий нет."}</p>
      )}
      {(foods.length > 0 || water.length > 0 || weight) && (
        <ul className="facts">
          {weight && (
            <li>
              <Icon name="scale" /> Вес: {fmt(weight.kg)} кг
            </li>
          )}
          {foods.length > 0 && (
            <li>
              <Icon name="food" /> {foods.length} {plural(foods.length, "запись", "записи", "записей")} питания{!ft.kcal.none && ` · ${ft.kcal.partial ? "≥ " : ""}${Math.round(ft.kcal.sum)} ккал`}
            </li>
          )}
          {water.length > 0 && (
            <li>
              <Icon name="drop" /> Вода: {fmt(water.reduce((n, w) => n + w.ml, 0) / 1000)} л
            </li>
          )}
        </ul>
      )}
      {!future && (
        <Button wide variant="secondary" icon="plus" onClick={() => (onClose(), void startSession(app, { info, date }))}>
          {date === app.today ? "Записать занятие" : "Записать занятие за этот день"}
        </Button>
      )}
    </Sheet>
  );
}

export function DemoSheet({ state, onState, onClose }: { state: string; onState: (s: string) => void; onClose: () => void }) {
  const app = useApp();
  const names: Record<string, string> = { planned: "Занятие по плану", active: "Тренировка идёт", done: "Тренировка завершена", rest: "День отдыха", none: "Без программы" };
  return (
    <Sheet title="Демо-режим" onClose={onClose}>
      <p className="muted">Пример данных в памяти. Ваши записи не меняются.</p>
      <div className="choices" role="radiogroup" aria-label="Состояние демо">
        {Object.entries(names).map(([k, v]) => (
          <button key={k} type="button" role="radio" aria-checked={state === k} className={`choice${state === k ? " is-selected" : ""}`} onClick={() => onState(k)}>
            <span className="choice__text">
              <span className="choice__title">{v}</span>
            </span>
          </button>
        ))}
      </div>
      <Button wide variant="secondary" onClick={app.exitDemo}>
        Выйти из демо
      </Button>
    </Sheet>
  );
}

export { addDays, fromIso, todayIso };
