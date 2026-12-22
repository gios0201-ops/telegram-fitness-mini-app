// Идущая тренировка. Каждый подтверждённый подход записывается сразу (подход + положение в занятии — одной транзакцией).
// Просмотр упражнения ничего не записывает. Таймер отдыха и интервалов хранится как время окончания/старта —
// после сворачивания или перезапуска продолжается с правильного места.
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp, useList } from "../../app/ctx";
import { newId } from "../../data/store";
import type { Data, SessionItem } from "../../data/schema";
import { allDone, nextCursor, planProgress, plannedSets, previousResult, setLabel, sortSets, targetLabel, totals, type SessionRec, type SetRec } from "../../domain/workout";
import { inMeters } from "../../domain/catalog";
import { fmt, numText, parseDec, parseDuration, parseInt10, plural, secText } from "../../shared/lib/format";
import { shortDate } from "../../shared/lib/dates";
import { Icon } from "../../shared/ui/icons";
import { Button, Field, FormError, Sheet } from "../../shared/ui/kit";
import { TotalsLine } from "./parts";

type SetInput = { kg: string; reps: string; time: string; km: string; rpe: string; rir: string };
const emptyInput: SetInput = { kg: "", reps: "", time: "", km: "", rpe: "", rir: "" };
const DEFAULT_REST = 90;

export function useNow(active: boolean, ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), ms);
    const vis = () => setNow(Date.now());
    document.addEventListener("visibilitychange", vis);
    return () => (clearInterval(t), document.removeEventListener("visibilitychange", vis));
  }, [active, ms]);
  return now;
}

/** Проверка ввода подхода в единицах упражнения. Возвращает значения или ошибки у полей. */
export function readSet(kind: SessionItem["kind"], i: SetInput, meters = false) {
  const e: Partial<Record<keyof SetInput, string>> = {};
  const v: Partial<Pick<SetRec, "kg" | "reps" | "sec" | "km" | "rpe" | "rir">> = {};
  const take = <K extends keyof typeof v>(k: K, f: keyof SetInput, r: { value?: number; error?: string }, required: boolean, label: string) => {
    if (r.error) e[f] = r.error;
    else if (r.value === undefined && required) e[f] = label;
    else if (r.value !== undefined) v[k] = r.value as never;
  };
  if (kind === "weight") {
    take("kg", "kg", parseDec(i.kg, 0, 1000, "кг"), true, "Укажите вес (0 — без веса)");
    take("reps", "reps", parseInt10(i.reps, 1, 1000, "повт."), true, "Укажите повторы");
  } else if (kind === "reps") {
    take("reps", "reps", parseInt10(i.reps, 1, 1000, "повт."), true, "Укажите повторы");
    take("kg", "kg", parseDec(i.kg, 0, 1000, "кг"), false, "");
  } else if (kind === "time") {
    take("sec", "time", parseDuration(i.time), true, "Укажите время");
    take("reps", "reps", parseInt10(i.reps, 1, 1000, "повт."), false, "");
  } else {
    if (meters) {
      const m = parseInt10(i.km, 10, 100000, "м");
      take("km", "km", m.value !== undefined ? { value: m.value / 1000 } : m, true, "Укажите дистанцию");
    } else take("km", "km", parseDec(i.km, 0.01, 500, "км"), true, "Укажите дистанцию");
    take("sec", "time", parseDuration(i.time), false, "");
  }
  take("rpe", "rpe", parseDec(i.rpe, 1, 10, ""), false, "");
  take("rir", "rir", parseInt10(i.rir, 0, 10, ""), false, "");
  return { values: v, errors: e, ok: Object.keys(e).length === 0 };
}

const toInput = (s: Partial<SetRec>, meters = false): SetInput => ({ kg: numText(s.kg), reps: s.reps ? String(s.reps) : "", time: secText(s.sec), km: meters && s.km !== undefined ? String(Math.round(s.km * 1000)) : numText(s.km), rpe: numText(s.rpe), rir: s.rir !== undefined ? String(s.rir) : "" });

export function Session({ id }: { id: string }) {
  const app = useApp();
  const sessions = useList("session") as SessionRec[];
  const allSets = useList("set") as SetRec[];
  const s = sessions.find((x) => x.id === id);
  const sets = useMemo(() => sortSets(allSets.filter((x) => x.sid === id)), [allSets, id]);
  const [finish, setFinish] = useState(false);
  const [edit, setEdit] = useState<SetRec>();
  const [menu, setMenu] = useState<SessionItem>();
  const now = useNow(!!s && s.status === "active");

  if (!s) return <p className="muted">Занятие не найдено.</p>;
  const item = s.items[s.cur] ?? s.items[0];
  const t = totals(sets);
  const plan = planProgress(s.items, sets);
  // O-1: «now» обновляется раз в секунду и может отставать от момента записи — отсчёт не превышает заданный отдых.
  const restLeft = s.restUntil ? Math.min(s.restFor ?? Infinity, Math.ceil((s.restUntil - now) / 1000)) : 0;
  const goItem = (i: number) => app.save([{ c: "session", id: s.id, d: { ...strip(s), cur: i } }]);

  return (
    <div className="page session">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="На главную" onClick={app.back} />
        <div className="session__title">
          <h1>{s.title}</h1>
          <p className="muted num">
            {s.status === "done" ? "Завершено" : `Идёт ${secText(Math.max(0, Math.round((now - s.startedAt) / 1000)))}`}
          </p>
        </div>
        {s.status === "active" && (
          <Button variant="secondary" onClick={() => setFinish(true)}>
            Завершить
          </Button>
        )}
      </header>

      {s.items.length > 0 && (
        <nav className="items" aria-label="Упражнения занятия">
          {s.items.map((it, i) => {
            const n = sets.filter((x) => x.item === it.id && !x.drop).length;
            const full = n >= plannedSets(it);
            return (
              <button key={it.id} type="button" className={`items__btn${i === s.cur ? " is-now" : ""}${full ? " is-done" : ""}`} aria-current={i === s.cur ? "step" : undefined} onClick={() => i !== s.cur && goItem(i)}>
                <span className="items__name">{it.name}</span>
                <span className="items__n num">
                  {n}/{plannedSets(it)}
                </span>
              </button>
            );
          })}
        </nav>
      )}

      {item ? (
        <Current key={item.id} s={s} item={item} sets={sets} allSets={allSets} sessions={sessions} restLeft={restLeft} now={now} onEdit={setEdit} onMenu={setMenu} />
      ) : (
        <section className="now">
          <p className="now__name">Свободное занятие</p>
          <p className="muted">Добавьте упражнение или активность — например, бег. Подходы и время записываются по мере выполнения.</p>
        </section>
      )}

      {s.status === "active" && (
        <Button variant="secondary" icon="plus" wide onClick={() => app.go({ k: "catalog", pick: { to: "session", sessionId: s.id } })}>
          Добавить упражнение
        </Button>
      )}

      <section className="total-box" aria-label="Итог занятия">
        <p className="label">Итог сейчас</p>
        <TotalsLine t={t} />
        {plan.planned > 0 && (
          <p className="muted num" data-testid="plan-progress">
            По плану: {plan.done} из {plan.planned} {plural(plan.planned, "подхода", "подходов", "подходов")}
            {plan.done >= plan.planned && s.status === "active" ? " — всё выполнено, завершите занятие, когда будете готовы" : ""}
          </p>
        )}
      </section>

      {finish && <FinishSheet s={s} sets={sets} onClose={() => setFinish(false)} />}
      {edit && <EditSetSheet set={edit} kind={s.items.find((x) => x.id === edit.item)?.kind ?? "weight"} onClose={() => setEdit(undefined)} />}
      {menu && <ItemMenu s={s} item={menu} hasSets={sets.some((x) => x.item === menu.id)} onClose={() => setMenu(undefined)} />}
    </div>
  );
}

/** Сессия без служебных полей списка (id, at) — для записи. */
export function strip(s: SessionRec): Data<"session"> {
  const { id: _i, at: _a, ...rest } = s as SessionRec & { at?: number };
  void _i;
  void _a;
  return rest;
}

function Current({ s, item, sets, allSets, sessions, restLeft, now, onEdit, onMenu }: { s: SessionRec; item: SessionItem; sets: SetRec[]; allSets: SetRec[]; sessions: SessionRec[]; restLeft: number; now: number; onEdit: (x: SetRec) => void; onMenu: (x: SessionItem) => void }) {
  const app = useApp();
  const mine = sets.filter((x) => x.item === item.id);
  const work = mine.filter((x) => !x.drop);
  const planned = plannedSets(item);
  const prev = useMemo(() => previousResult(item.exId, s.id, sessions, allSets), [item.exId, s.id, sessions, allSets]);
  const [input, setInput] = useState<SetInput>(emptyInput);
  const [errors, setErrors] = useState<Partial<Record<keyof SetInput, string>>>({});
  const [err, setErr] = useState("");
  const [extra, setExtra] = useState(false);
  const pendingId = useRef(newId("s"));
  const busy = useRef(false);
  const kind = item.kind;
  const interval = !!(item.target.work && item.target.rounds);
  // План, факт этого занятия и факт прошлого раза — три разных действия (O-5): «Повторить» — только подход этого занятия.
  const lastHere = mine.at(-1);
  const lastPrev = lastHere ? undefined : prev?.sets.filter((x) => !x.drop)[Math.min(work.length, prev.sets.filter((x) => !x.drop).length - 1)];
  const planVals = planValues(item.target, kind);
  const isDone = work.length >= planned;
  const group = item.group ? s.items.filter((x) => x.group === item.group) : [];

  const log = async (values: Partial<SetRec>, drop = false) => {
    if (busy.current) return;
    busy.current = true;
    const set: Data<"set"> = { sid: s.id, item: item.id, exId: item.exId, date: s.date, n: Date.now(), ...values, ...(drop ? { drop: true } : {}) };
    const id = pendingId.current;
    const after = [...sets, { ...set, id, at: 0 } as SetRec];
    const cur = drop ? s.cur : nextCursor(s.items, after, s.cur);
    const lastInGroup = !item.group || group.at(-1)?.id === item.id;
    const rest = kind === "weight" || kind === "reps" ? (item.target.rest ?? DEFAULT_REST) : (item.target.rest ?? 0);
    const restUntil = rest && lastInGroup && !allDone(s.items, after) ? Date.now() + rest * 1000 : undefined;
    const err = await app.save(
      [
        { c: "set", id, d: set },
        { c: "session", id: s.id, d: { ...strip(s), cur, restUntil, restFor: restUntil ? rest : undefined, timer: undefined } },
      ],
      drop ? "Дроп-сет записан" : `Подход записан: ${setLabel(set, kind)}`,
    );
    busy.current = false;
    if (err) return setErr(err);
    pendingId.current = newId("s");
    setInput(emptyInput);
    setErrors({});
    setErr("");
  };

  const submit = (drop = false) => {
    const r = readSet(kind, input, inMeters(item.exId));
    setErrors(r.errors);
    if (!r.ok) return;
    void log(r.values, drop);
  };

  return (
    <section className={`now${s.status === "done" ? " is-done" : ""}`} aria-labelledby="now-name">
      <div className="now__top">
        <div>
          {item.group && <p className="hero__eyebrow">{item.groupKind === "circuit" ? "Круг" : "Суперсет"} · {group.findIndex((x) => x.id === item.id) + 1} из {group.length}</p>}
          <h2 id="now-name" className="now__name">
            {item.name}
          </h2>
        </div>
        {s.status === "active" && <Button variant="ghost" icon="more" label={`Действия с упражнением ${item.name}`} onClick={() => onMenu(item)} />}
      </div>
      <p className="now__set num">{isDone ? `Выполнено: ${work.length} ${plural(work.length, "подход", "подхода", "подходов")}` : interval ? "Интервалы" : `Подход ${work.length + 1} из ${planned}`}</p>
      <p className="now__target">План: {targetLabel(item.target, kind, item.exId)}</p>
      {prev ? (
        <p className="context">
          Прошлый раз ({shortDate(prev.session.date)}): {prev.sets.filter((x) => !x.drop).map((x) => setLabel(x, kind)).join(", ")}
        </p>
      ) : (
        <p className="context">Прошлых результатов нет — это первая запись.</p>
      )}

      {restLeft > 0 && s.status === "active" && (
        <div className="rest" role="timer" aria-live="off">
          <Icon name="clock" />
          <span>
            Отдых <b className="num">{secText(restLeft)}</b>
          </span>
          <Button variant="ghost" onClick={() => app.save([{ c: "session", id: s.id, d: { ...strip(s), restUntil: undefined, restFor: undefined } }])}>
            Пропустить
          </Button>
        </div>
      )}

      {mine.length > 0 && (
        <ol className="sets" aria-label="Записанные подходы">
          {mine.map((x, i) => (
            <li key={x.id}>
              <span className="num sets__n">{x.drop ? "↓" : i + 1 - mine.slice(0, i).filter((y) => y.drop).length}</span>
              <span className="num sets__v">{setLabel(x, kind)}</span>
              {s.status === "active" && <Button variant="ghost" icon="edit" label={`Исправить подход ${setLabel(x, kind)}`} onClick={() => onEdit(x)} />}
            </li>
          ))}
        </ol>
      )}

      {s.status === "active" && interval && <IntervalTimer s={s} item={item} now={now} onLog={(v) => void log(v)} />}

      {s.status === "active" && !interval && (
        <form
          className="setform"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <SetFields kind={kind} input={input} errors={errors} onChange={setInput} extra={extra} meters={inMeters(item.exId)} />
          {!extra && (
            <button type="button" className="link link--start" onClick={() => setExtra(true)}>
              Добавить RPE / RIR
            </button>
          )}
          <FormError text={err} />
          <Button type="submit" wide icon="check">
            Записать подход
          </Button>
          {planVals && !isDone && (
            // Подставляет план в поля для проверки; записывается только после «Записать подход».
            <Button variant="ghost" wide onClick={() => (setInput({ ...input, ...toInput(planVals, inMeters(item.exId)), rpe: input.rpe, rir: input.rir }), setErrors({}))}>
              {`По плану ${setLabel(planVals, kind, item.exId)}`}
            </Button>
          )}
          {lastHere && (
            <Button variant="secondary" wide icon="undo" onClick={() => void log(pick(lastHere))}>
              {`Повторить ${setLabel(pick(lastHere), kind, item.exId)}`}
            </Button>
          )}
          {lastPrev && (
            <Button variant="secondary" wide icon="undo" onClick={() => void log(pick(lastPrev))}>
              {`Как в прошлый раз: ${setLabel(pick(lastPrev), kind, item.exId)}`}
            </Button>
          )}
          {item.drop && isDone && (
            <Button variant="ghost" wide onClick={() => submit(true)}>
              Записать как дроп-сет
            </Button>
          )}
        </form>
      )}
    </section>
  );
}

/** Плановые значения подхода, если план их задаёт; вес 0 сохраняется как «без веса», а не как пустое поле. */
function planValues(t: SessionItem["target"], kind: SessionItem["kind"]): Partial<SetRec> | undefined {
  if (kind === "weight") return t.reps && t.kg !== undefined ? { kg: t.kg, reps: t.reps } : undefined;
  if (kind === "reps") return t.reps ? { reps: t.reps, ...(t.kg ? { kg: t.kg } : {}) } : undefined;
  if (kind === "time") return t.sec ? { sec: t.sec } : undefined;
  return t.km ? { km: t.km, ...(t.sec ? { sec: t.sec } : {}) } : undefined;
}

const pick = (x: Partial<SetRec>): Partial<SetRec> => {
  const out: Partial<SetRec> = {};
  for (const k of ["kg", "reps", "sec", "km"] as const) if (x[k] !== undefined) out[k] = x[k];
  return out;
};

export function SetFields({ kind, input, errors, onChange, target, extra, meters }: { kind: SessionItem["kind"]; input: SetInput; errors: Partial<Record<keyof SetInput, string>>; onChange: (i: SetInput) => void; target?: Data<"set"> | SessionItem["target"]; extra?: boolean; meters?: boolean }) {
  const set = (k: keyof SetInput) => (v: string) => onChange({ ...input, [k]: v });
  const t = target as SessionItem["target"] | undefined;
  return (
    <div className="numgrid">
      {kind === "weight" && <Field label="Вес" unit="кг" inputMode="decimal" maxLength={7} value={input.kg} onChange={set("kg")} error={errors.kg} placeholder={t?.kg !== undefined ? numText(t.kg) : undefined} />}
      {(kind === "weight" || kind === "reps") && <Field label="Повторы" inputMode="numeric" maxLength={4} value={input.reps} onChange={set("reps")} error={errors.reps} placeholder={t?.reps ? String(t.reps) : undefined} />}
      {kind === "reps" && <Field label="Доп. вес" unit="кг" inputMode="decimal" maxLength={7} value={input.kg} onChange={set("kg")} error={errors.kg} hint="Необязательно" />}
      {kind === "distance" && <Field label="Дистанция" unit={meters ? "м" : "км"} inputMode={meters ? "numeric" : "decimal"} maxLength={7} value={input.km} onChange={set("km")} error={errors.km} placeholder={t?.km ? (meters ? String(Math.round(t.km * 1000)) : numText(t.km)) : undefined} />}
      {(kind === "time" || kind === "distance") && <Field label="Время" unit="мм:сс" inputMode="text" maxLength={8} value={input.time} onChange={set("time")} error={errors.time} hint={kind === "distance" ? "Необязательно" : undefined} placeholder={t?.sec ? secText(t.sec) : undefined} />}
      {kind === "time" && <Field label="Повторы" inputMode="numeric" maxLength={4} value={input.reps} onChange={set("reps")} error={errors.reps} hint="Необязательно" />}
      {extra && <Field label="RPE" inputMode="decimal" maxLength={4} value={input.rpe} onChange={set("rpe")} error={errors.rpe} hint="1–10, необязательно" />}
      {extra && <Field label="RIR" inputMode="numeric" maxLength={2} value={input.rir} onChange={set("rir")} error={errors.rir} hint="Повторов в запасе" />}
    </div>
  );
}

/** Интервальный таймер: фазы считаются от времени старта, сохранённого в занятии. */
function IntervalTimer({ s, item, now, onLog }: { s: SessionRec; item: SessionItem; now: number; onLog: (v: Partial<SetRec>) => void }) {
  const app = useApp();
  const work = item.target.work!, rest = item.target.rest ?? 0, rounds = item.target.rounds!;
  const running = s.timer?.item === item.id ? s.timer : undefined;
  const cycle = work + rest;
  const elapsed = running ? Math.floor((now - running.start) / 1000) : 0;
  const total = rounds * work + (rounds - 1) * rest;
  const finished = running && elapsed >= total;
  const round = Math.min(rounds, Math.floor(elapsed / cycle) + 1);
  const inWork = elapsed % cycle < work;
  const left = inWork ? work - (elapsed % cycle) : cycle - (elapsed % cycle);
  return (
    <div className="interval">
      {!running ? (
        <Button wide icon="play" onClick={() => app.save([{ c: "session", id: s.id, d: { ...strip(s), timer: { item: item.id, start: Date.now() } } }])}>
          Старт интервалов
        </Button>
      ) : finished ? (
        <>
          <p className="now__set">Готово: {rounds} {plural(rounds, "раунд", "раунда", "раундов")}</p>
          <Button wide icon="check" onClick={() => onLog({ sec: rounds * work, reps: rounds })}>
            Записать интервалы
          </Button>
        </>
      ) : (
        <>
          <p className="now__set num" role="timer">
            Раунд {round} из {rounds} · {inWork ? "работа" : "отдых"} {secText(left)}
          </p>
          <Button variant="secondary" wide onClick={() => app.save([{ c: "session", id: s.id, d: { ...strip(s), timer: undefined } }])}>
            Остановить без записи
          </Button>
        </>
      )}
    </div>
  );
}

export function EditSetSheet({ set, kind, onClose }: { set: SetRec; kind: SessionItem["kind"]; onClose: () => void }) {
  const app = useApp();
  const meters = inMeters(set.exId);
  const [input, setInput] = useState(toInput(set, meters));
  const [errors, setErrors] = useState<Partial<Record<keyof SetInput, string>>>({});
  const [err, setErr] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const { id: _id, at: _at, ...base } = set as SetRec & { at: number };
  void _id;
  void _at;
  const save = async () => {
    const r = readSet(kind, input, meters);
    setErrors(r.errors);
    if (!r.ok) return;
    const d = { sid: base.sid, item: base.item, exId: base.exId, date: base.date, n: base.n, ...(base.drop ? { drop: true } : {}), ...r.values };
    const e = await app.save([{ c: "set", id: set.id, d }], `Подход исправлен: ${setLabel(d, kind)}`);
    if (e) setErr(e);
    else onClose();
  };
  return (
    <Sheet title="Исправить подход" onClose={onClose}>
      <SetFields kind={kind} input={input} errors={errors} onChange={setInput} extra={set.rpe !== undefined || set.rir !== undefined || true} meters={meters} />
      <FormError text={err} />
      <div className="sheet__actions">
        <Button wide onClick={() => void save()}>
          Сохранить
        </Button>
        {!confirmDel ? (
          <Button wide variant="ghost" icon="trash" onClick={() => setConfirmDel(true)}>
            Удалить подход
          </Button>
        ) : (
          <Button
            wide
            variant="danger"
            onClick={async () => {
              // «Отменить» возвращает тот же подход (тот же id) — итоги и рекорды пересчитываются из списка подходов.
              const e = await app.save([{ c: "set", id: set.id, d: null }], "Подход удалён", { undo: [{ c: "set", id: set.id, d: base }], undoText: "Подход возвращён" });
              if (e) setErr(e);
              else onClose();
            }}
          >
            Подтвердить удаление
          </Button>
        )}
      </div>
    </Sheet>
  );
}

function ItemMenu({ s, item, hasSets, onClose }: { s: SessionRec; item: SessionItem; hasSets: boolean; onClose: () => void }) {
  const app = useApp();
  const idx = s.items.findIndex((x) => x.id === item.id);
  const move = async (dir: -1 | 1) => {
    const items = [...s.items];
    const j = idx + dir;
    if (j < 0 || j >= items.length) return;
    [items[idx], items[j]] = [items[j], items[idx]];
    const cur = items.findIndex((x) => x.id === s.items[s.cur]?.id);
    const e = await app.save([{ c: "session", id: s.id, d: { ...strip(s), items, cur: Math.max(0, cur) } }]);
    if (!e) onClose();
  };
  return (
    <Sheet title={item.name} onClose={onClose}>
      <div className="list">
        <button type="button" className="row" onClick={() => void move(-1)} disabled={idx === 0}>
          <Icon name="chevronLeft" /> <span className="row__main"><span className="row__title">Выше в списке</span></span>
        </button>
        <button type="button" className="row" onClick={() => void move(1)} disabled={idx === s.items.length - 1}>
          <Icon name="chevronRight" /> <span className="row__main"><span className="row__title">Ниже в списке</span></span>
        </button>
        <button type="button" className="row" onClick={() => (onClose(), app.go({ k: "catalog", pick: { to: "session", sessionId: s.id, replaceItem: hasSets ? undefined : item.id } }))}>
          <Icon name="edit" />
          <span className="row__main">
            <span className="row__title">{hasSets ? "Добавить замену" : "Заменить упражнение"}</span>
            <span className="row__sub">{hasSets ? "Записанные подходы останутся за этим упражнением" : "Подходов ещё нет — упражнение будет заменено"}</span>
          </span>
        </button>
        {!hasSets && (
          <button
            type="button"
            className="row row--danger"
            onClick={async () => {
              const items = s.items.filter((x) => x.id !== item.id);
              const e = await app.save([{ c: "session", id: s.id, d: { ...strip(s), items, cur: Math.min(s.cur, Math.max(0, items.length - 1)) } }], "Упражнение убрано из занятия");
              if (!e) onClose();
            }}
          >
            <Icon name="trash" /> <span className="row__main"><span className="row__title">Убрать из занятия</span></span>
          </button>
        )}
      </div>
    </Sheet>
  );
}

function FinishSheet({ s, sets, onClose }: { s: SessionRec; sets: SetRec[]; onClose: () => void }) {
  const app = useApp();
  const t = totals(sets);
  const [err, setErr] = useState("");
  return (
    <Sheet title="Завершить занятие?" onClose={onClose}>
      {sets.length ? (
        <>
          <TotalsLine t={t} />
          {!allDone(s.items, sets) && <p className="note">Не все запланированные подходы выполнены — сохранится то, что записано.</p>}
        </>
      ) : (
        <p className="muted">Ни одного подхода не записано. Пустое занятие можно удалить — в истории оно не появится.</p>
      )}
      <FormError text={err} />
      <div className="sheet__actions">
        {sets.length > 0 && (
          <Button
            wide
            icon="check"
            onClick={async () => {
              const e = await app.save([{ c: "session", id: s.id, d: { ...strip(s), status: "done", endedAt: Date.now(), restUntil: undefined, restFor: undefined, timer: undefined } }], "Занятие завершено");
              if (e) return setErr(e);
              onClose();
              app.replace({ k: "history", id: s.id });
            }}
          >
            Завершить и сохранить
          </Button>
        )}
        {!sets.length && (
          <Button
            wide
            variant="danger"
            onClick={async () => {
              const e = await app.save([{ c: "session", id: s.id, d: null }], "Пустое занятие удалено");
              if (e) return setErr(e);
              onClose();
              app.back();
            }}
          >
            Удалить пустое занятие
          </Button>
        )}
        <Button wide variant="ghost" onClick={onClose}>
          Продолжить тренировку
        </Button>
      </div>
    </Sheet>
  );
}

export { fmt };
