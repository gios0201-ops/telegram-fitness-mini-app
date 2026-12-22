// Чистая логика тренировок: без React и хранилища. Все итоги и рекорды вычисляются из подтверждённых подходов,
// поэтому правка и удаление подхода автоматически пересчитывают результат. Единицы не смешиваются:
// тоннаж (кг × повторы) — только для подходов с весом, время и дистанция считаются отдельно.
import type { Data, ExerciseKind, SessionItem, Target } from "../data/schema";
import { catalogById, inMeters } from "./catalog";

export type SetRec = Data<"set"> & { id: string };
export type SessionRec = Data<"session"> & { id: string };
export type ProgramRec = Data<"program"> & { id: string };
export type CustomEx = Data<"exercise"> & { id: string };

export type ExInfo = { id: string; name: string; kind: ExerciseKind; muscles: string[]; secondary: string[]; equipment: string[]; places: string[]; cue?: string; custom: boolean; anim?: string };

export function exInfo(exId: string, custom: Map<string, CustomEx> | CustomEx[]): ExInfo | undefined {
  const c = catalogById.get(exId);
  if (c) return { ...c, custom: false };
  const x = custom instanceof Map ? custom.get(exId) : custom.find((e) => e.id === exId);
  return x ? { id: x.id, name: x.name, kind: x.kind, muscles: x.muscles, secondary: x.secondary, equipment: x.equipment, places: x.places, custom: true } : undefined;
}

const fmt = (n: number, d = 2) => n.toLocaleString("ru-RU", { maximumFractionDigits: d });

export function duration(sec: number) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round(sec % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}
export function pace(sec: number, km: number) {
  if (!sec || !km) return undefined;
  return `${duration(sec / km)} /км`;
}

/** Подпись подхода в его собственных единицах. */
export const distText = (km: number, exId?: string) => (inMeters(exId) ? `${fmt(km * 1000, 0)} м` : `${fmt(km)} км`);

export function setLabel(s: Pick<SetRec, "kg" | "reps" | "sec" | "km" | "rpe" | "rir" | "drop"> & { exId?: string }, kind: ExerciseKind, exId = s.exId) {
  let main: string;
  if (kind === "distance") main = [s.km !== undefined && distText(s.km, exId), s.sec !== undefined && duration(s.sec)].filter(Boolean).join(" · ");
  else if (kind === "time") main = [s.sec !== undefined && duration(s.sec), s.reps !== undefined && `${s.reps} повт.`].filter(Boolean).join(" · ");
  else if (kind === "reps") main = s.kg ? `${s.reps} × +${fmt(s.kg)} кг` : `${s.reps} повт.`;
  else main = `${fmt(s.kg ?? 0)} × ${s.reps}`;
  const extra = [s.drop && "дроп", s.rpe !== undefined && `RPE ${fmt(s.rpe, 1)}`, s.rir !== undefined && `RIR ${s.rir}`].filter(Boolean).join(", ");
  return extra ? `${main} (${extra})` : main;
}

export function targetLabel(t: Target, kind: ExerciseKind, exId?: string) {
  if (t.work && t.rounds) return `${t.rounds} × (${duration(t.work)} работа${t.rest ? ` / ${duration(t.rest)} отдых` : ""})`;
  if (kind === "distance") return [t.km && distText(t.km, exId), t.sec && duration(t.sec)].filter(Boolean).join(" · ") || "Дистанция и время";
  if (kind === "time") return [t.sets && t.sets > 1 && `${t.sets} ×`, t.sec ? duration(t.sec) : "время"].filter(Boolean).join(" ");
  const reps = t.reps ? `${t.sets ?? 1} × ${t.reps}${t.repsMax ? `–${t.repsMax}` : ""}` : `${t.sets ?? 1} подх.`;
  return t.kg ? `${reps} · ${fmt(t.kg)} кг` : reps;
}

export type Totals = { sets: number; reps: number; tonnage: number; sec: number; km: number };
export function totals(sets: Pick<SetRec, "kg" | "reps" | "sec" | "km">[]): Totals {
  const t: Totals = { sets: 0, reps: 0, tonnage: 0, sec: 0, km: 0 };
  for (const s of sets) {
    t.sets++;
    if (s.reps) t.reps += s.reps;
    if (s.kg !== undefined && s.reps) t.tonnage += s.kg * s.reps;
    if (s.sec) t.sec += s.sec;
    if (s.km) t.km += s.km;
  }
  t.tonnage = Math.round(t.tonnage * 100) / 100;
  t.km = Math.round(t.km * 1000) / 1000;
  return t;
}

export const sortSets = <T extends { n: number; id: string }>(sets: T[]) => [...sets].sort((a, b) => a.n - b.n || a.id.localeCompare(b.id));

/** Сколько подходов у элемента занятия запланировано: по цели или 1 для времени/дистанции. */
export const plannedSets = (it: SessionItem) => (it.target.work && it.target.rounds ? 1 : (it.target.sets ?? (it.kind === "distance" || it.kind === "time" ? 1 : 3)));

/**
 * Следующее упражнение после записи подхода. Суперсет/круг — поочерёдно внутри группы, пока все не выполнены;
 * обычное упражнение — после выполнения запланированных подходов. Если всё выполнено — курсор не двигается.
 */
export function nextCursor(items: SessionItem[], sets: SetRec[], cur: number): number {
  const done = (i: number) => sets.filter((s) => s.item === items[i].id && !s.drop).length >= plannedSets(items[i]);
  const it = items[cur];
  if (!it) return 0;
  if (it.group) {
    const group = items.map((x, i) => ({ x, i })).filter(({ x }) => x.group === it.group).map(({ i }) => i);
    const pos = group.indexOf(cur);
    for (let k = 1; k <= group.length; k++) {
      const i = group[(pos + k) % group.length];
      if (!done(i)) return i;
    }
  } else if (!done(cur)) return cur;
  for (let i = cur + 1; i < items.length; i++) if (!done(i)) return i;
  for (let i = 0; i < cur; i++) if (!done(i)) return i;
  return cur;
}

/** Прогресс по плану: выполненные рабочие подходы (не больше запланированных у каждого упражнения) из запланированных. */
export function planProgress(items: SessionItem[], sets: Pick<SetRec, "item" | "drop">[]) {
  let done = 0, planned = 0;
  for (const it of items) {
    const p = plannedSets(it);
    planned += p;
    done += Math.min(p, sets.filter((s) => s.item === it.id && !s.drop).length);
  }
  return { done, planned };
}

export const allDone = (items: SessionItem[], sets: SetRec[]) => items.every((it) => sets.filter((s) => s.item === it.id && !s.drop).length >= plannedSets(it));

/** Предыдущий результат упражнения: подходы последнего ЗАВЕРШЁННОГО занятия до текущего. */
export function previousResult(exId: string, sessionId: string | undefined, sessions: SessionRec[], sets: SetRec[]) {
  const doneSessions = sessions.filter((s) => s.status === "done" && s.id !== sessionId).sort((a, b) => (b.endedAt ?? b.startedAt) - (a.endedAt ?? a.startedAt));
  for (const s of doneSessions) {
    const list = sortSets(sets.filter((x) => x.sid === s.id && x.exId === exId));
    if (list.length) return { session: s, sets: list };
  }
  return undefined;
}

export type PersonalRecord = { kind: "kg" | "reps" | "sec" | "km" | "volume"; value: number; setId: string; date: string; label: string };

/** Личные рекорды упражнения по подтверждённым подходам. Удалённый подход в расчёт не входит. */
export function records(exId: string, kind: ExerciseKind, sets: SetRec[]): PersonalRecord[] {
  const list = sets.filter((s) => s.exId === exId && !s.drop);
  const best = (key: PersonalRecord["kind"], val: (s: SetRec) => number | undefined, label: (s: SetRec) => string): PersonalRecord | undefined => {
    let r: PersonalRecord | undefined;
    for (const s of sortSets(list)) {
      const v = val(s);
      if (v !== undefined && v > 0 && (!r || v > r.value)) r = { kind: key, value: v, setId: s.id, date: s.date, label: label(s) };
    }
    return r;
  };
  const out: (PersonalRecord | undefined)[] = [];
  if (kind === "weight") {
    out.push(best("kg", (s) => s.kg, (s) => `${fmt(s.kg ?? 0)} кг × ${s.reps}`));
    out.push(best("volume", (s) => (s.kg !== undefined && s.reps ? s.kg * s.reps : undefined), (s) => `${fmt((s.kg ?? 0) * (s.reps ?? 0))} кг за подход`));
  }
  if (kind === "reps" || kind === "weight") out.push(best("reps", (s) => s.reps, (s) => `${s.reps} повт.`));
  if (kind === "time") out.push(best("sec", (s) => s.sec, (s) => duration(s.sec ?? 0)));
  if (kind === "distance") out.push(best("km", (s) => s.km, (s) => `${fmt(s.km ?? 0)} км`));
  return out.filter((x): x is PersonalRecord => !!x);
}

/** Рекорды, установленные в этом занятии (сравнение со всеми подходами ДО занятия). */
export function sessionRecords(session: SessionRec, allSets: SetRec[], kindOf: (exId: string) => ExerciseKind) {
  const before = allSets.filter((s) => s.sid !== session.id && s.n < session.startedAt);
  const mine = allSets.filter((s) => s.sid === session.id);
  const out: (PersonalRecord & { exId: string })[] = [];
  for (const exId of new Set(mine.map((s) => s.exId))) {
    const kind = kindOf(exId);
    const prev = records(exId, kind, before);
    if (!before.some((s) => s.exId === exId)) continue; // первая запись — не рекорд, а начало истории
    for (const r of records(exId, kind, [...before, ...mine])) {
      const p = prev.find((x) => x.kind === r.kind);
      if (mine.some((s) => s.id === r.setId) && (!p || r.value > p.value) && r.kind !== "volume") out.push({ ...r, exId });
    }
  }
  return out;
}

export function sessionMinutes(s: SessionRec, now = Date.now()) {
  return Math.max(1, Math.round(((s.endedAt ?? now) - s.startedAt) / 60000));
}

/** Элементы занятия из дня программы. Названия фиксируются в занятии: переименование не меняет историю. */
export function itemsFromDay(day: Data<"program">["days"][number], info: (exId: string) => ExInfo | undefined): SessionItem[] {
  return day.items.map((it) => {
    const x = info(it.exId);
    return { id: it.id, exId: it.exId, name: x?.name ?? "Упражнение", kind: x?.kind ?? "weight", target: it.target, group: it.group, groupKind: it.groupKind, drop: it.drop };
  });
}

/** День программы на дату по дням недели (0 = пн). */
export function dayForWeekday(p: ProgramRec | undefined, weekday: number) {
  return p?.days.find((d) => d.weekdays.includes(weekday));
}
