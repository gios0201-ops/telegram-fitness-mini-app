// Конструктор своей программы: любые дни (без привязки к Push/Pull/Legs), дни недели, упражнения из каталога или свои,
// цели в единицах упражнения, порядок, замена, суперсеты и круги, дроп-сеты, интервалы.
// Правка программы не меняет прошедшие занятия: названия и цели фиксируются в занятии при старте.
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp, useExInfo, useList } from "../../app/ctx";
import { newId } from "../../data/store";
import type { Data, ProgramDay, ProgramItem, Target } from "../../data/schema";
import { targetLabel, type ProgramRec } from "../../domain/workout";
import { weekDays } from "../../domain/profile";
import { numText, parseDec, parseDuration, parseInt10, secText } from "../../shared/lib/format";
import { Icon } from "../../shared/ui/icons";
import { Button, Field, FormError, Sheet } from "../../shared/ui/kit";
import { startSession } from "./parts";

type Draft = Data<"program">;

export const emptyDay = (n: number): ProgramDay => ({ id: newId("d"), title: `День ${n}`, weekdays: [], items: [] });

export function ProgramEditor({ id, source = "manual" }: { id?: string; source?: "manual" | "guide" }) {
  const app = useApp();
  const programs = useList("program") as ProgramRec[];
  const profile = useList("profile")[0];
  const info = useExInfo();
  const existing = id ? programs.find((p) => p.id === id) : undefined;
  const [draft, setDraft] = useState<Draft>(() => (existing ? strip(existing) : { title: "Моя программа", source, days: [emptyDay(1)] }));
  const [dayIdx, setDayIdx] = useState(0);
  const [editItem, setEditItem] = useState<{ day: number; item: ProgramItem }>();
  const [err, setErr] = useState("");
  const [titleErr, setTitleErr] = useState("");
  const token = useRef(newId("t")).current;
  const progId = useRef(id ?? newId("p")).current;
  const day = draft.days[dayIdx] ?? draft.days[0];
  const replacing = useRef<string | undefined>(undefined);

  // Выбор упражнения в каталоге возвращается сюда по токену.
  useEffect(() => {
    app.picked.set(token, (exIds) => {
      setDraft((d) => {
        const days = d.days.map((x, i) => {
          if (i !== dayIdx) return x;
          if (replacing.current) {
            const rid = replacing.current;
            return { ...x, items: x.items.map((it) => (it.id === rid ? { ...it, exId: exIds[0], target: defaultTarget(info(exIds[0])?.kind) } : it)) };
          }
          return { ...x, items: [...x.items, ...exIds.map((exId) => ({ id: newId("i"), exId, target: defaultTarget(info(exId)?.kind) }))] };
        });
        return { ...d, days };
      });
      replacing.current = undefined;
    });
    return () => void app.picked.delete(token);
  }, [app.picked, token, dayIdx, info]);

  const setDay = (patch: Partial<ProgramDay>) => setDraft((d) => ({ ...d, days: d.days.map((x, i) => (i === dayIdx ? { ...x, ...patch } : x)) }));
  const setItems = (items: ProgramItem[]) => setDay({ items });
  const move = (i: number, dir: -1 | 1) => {
    const items = [...day.items];
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    [items[i], items[j]] = [items[j], items[i]];
    setItems(items);
  };
  const linkNext = (i: number, kind: "superset" | "circuit") => {
    const items = [...day.items];
    const a = items[i], b = items[i + 1];
    if (!b) return;
    const g = a.group ?? b.group ?? newId("g");
    items[i] = { ...a, group: g, groupKind: kind };
    items[i + 1] = { ...b, group: g, groupKind: kind };
    setItems(items);
  };
  const unlink = (i: number) => {
    const g = day.items[i].group;
    const rest = day.items.filter((x) => x.group === g);
    setItems(day.items.map((x) => (x.group === g && rest.length <= 2 ? { ...x, group: undefined, groupKind: undefined } : x.id === day.items[i].id ? { ...x, group: undefined, groupKind: undefined } : x)));
  };

  const save = async (andStart = false) => {
    if (!draft.title.trim()) return setTitleErr("Название обязательно");
    const days = draft.days.filter((d) => d.items.length);
    if (!days.length) return setErr("Добавьте хотя бы одно упражнение.");
    const d: Draft = { ...draft, title: draft.title.trim(), days };
    const changes: Parameters<typeof app.save>[0] = [{ c: "program", id: progId, d }];
    if (profile && (!profile.activeProgramId || !programs.some((p) => p.id === profile.activeProgramId && !p.archived))) {
      const { id: pid, at: _a, ...pd } = profile;
      void _a;
      changes.push({ c: "profile", id: pid, d: { ...pd, activeProgramId: progId } });
    }
    const e = await app.save(changes, existing ? "Программа сохранена" : "Программа создана");
    if (e) return setErr(e);
    if (andStart) {
      app.back();
      await startSession(app, { program: { ...d, id: progId } as ProgramRec, dayId: d.days[0].id, info });
    } else app.back();
  };

  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад без сохранения" onClick={app.back} />
        <h1 className="sr-title">{existing ? "Программа" : "Новая программа"}</h1>
        <span />
      </header>
      <Field label="Название" value={draft.title} onChange={(v) => (setDraft({ ...draft, title: v }), setTitleErr(""))} error={titleErr} maxLength={60} />

      <div className="chips" role="tablist" aria-label="Дни программы">
        {draft.days.map((d, i) => (
          <button key={d.id} type="button" role="tab" aria-selected={i === dayIdx} className={`chip${i === dayIdx ? " is-selected" : ""}`} onClick={() => setDayIdx(i)}>
            {d.title}
          </button>
        ))}
        <button type="button" className="chip" onClick={() => (setDraft({ ...draft, days: [...draft.days, emptyDay(draft.days.length + 1)] }), setDayIdx(draft.days.length))}>
          + День
        </button>
      </div>

      <section className="dayedit" aria-label={`День: ${day.title}`}>
        <Field label="Название дня" value={day.title} onChange={(v) => setDay({ title: v || " " })} maxLength={40} />
        <p className="field__label">Дни недели</p>
        <div className="weekpick" role="group" aria-label="Дни недели">
          {weekDays.map((w, i) => (
            <button key={w} type="button" role="checkbox" aria-checked={day.weekdays.includes(i)} className={day.weekdays.includes(i) ? "is-selected" : ""} onClick={() => setDay({ weekdays: day.weekdays.includes(i) ? day.weekdays.filter((x) => x !== i) : [...day.weekdays, i].sort() })}>
              {w}
            </button>
          ))}
        </div>

        <ol className="plist">
          {day.items.map((it, i) => {
            const x = info(it.exId);
            const g = it.group ? day.items.filter((y) => y.group === it.group) : [];
            return (
              <li key={it.id} className={it.group ? "is-grouped" : ""}>
                <button type="button" className="plist__main" onClick={() => setEditItem({ day: dayIdx, item: it })}>
                  {it.group && <span className="hero__eyebrow">{it.groupKind === "circuit" ? "Круг" : "Суперсет"} {g.findIndex((y) => y.id === it.id) + 1}/{g.length}</span>}
                  <span className="row__title">{x?.name ?? "Упражнение удалено"}</span>
                  <span className="row__sub">
                    {targetLabel(it.target, x?.kind ?? "weight", it.exId)}
                    {it.drop ? " · дроп-сет" : ""}
                  </span>
                </button>
                <div className="plist__tools">
                  <Button variant="ghost" icon="chevronLeft" label={`Выше: ${x?.name}`} onClick={() => move(i, -1)} disabled={i === 0} />
                  <Button variant="ghost" icon="chevronRight" label={`Ниже: ${x?.name}`} onClick={() => move(i, 1)} disabled={i === day.items.length - 1} />
                </div>
                {i < day.items.length - 1 && !it.group && (
                  <div className="plist__link">
                    <button type="button" className="link link--inline" onClick={() => linkNext(i, "superset")}>
                      Суперсет со следующим
                    </button>
                    <button type="button" className="link link--inline" onClick={() => linkNext(i, "circuit")}>
                      В круг
                    </button>
                  </div>
                )}
                {it.group && (
                  <button type="button" className="link link--inline" onClick={() => unlink(i)}>
                    Отделить
                  </button>
                )}
              </li>
            );
          })}
        </ol>
        {!day.items.length && <p className="muted">В этом дне пока нет упражнений.</p>}
        <Button variant="secondary" icon="plus" wide onClick={() => app.go({ k: "catalog", pick: { to: "program", token } })}>
          Добавить упражнение
        </Button>
        {draft.days.length > 1 && (
          <button
            type="button"
            className="link"
            onClick={() => {
              setDraft({ ...draft, days: draft.days.filter((_, i) => i !== dayIdx) });
              setDayIdx(0);
            }}
          >
            Удалить «{day.title}»
          </button>
        )}
      </section>

      <FormError text={err} />
      <Button wide icon="check" onClick={() => void save()}>
        Сохранить программу
      </Button>
      {!existing && (
        <Button wide variant="secondary" icon="play" onClick={() => void save(true)}>
          Сохранить и начать
        </Button>
      )}
      {existing && (
        <Button
          wide
          variant="ghost"
          onClick={async () => {
            const e = await app.save([{ c: "program", id: progId, d: { ...strip(existing), archived: !existing.archived } }], existing.archived ? "Программа возвращена" : "Программа в архиве");
            if (!e) app.back();
          }}
        >
          {existing.archived ? "Вернуть из архива" : "Убрать в архив"}
        </Button>
      )}

      {editItem && (
        <ItemSheet
          item={editItem.item}
          name={info(editItem.item.exId)?.name ?? "Упражнение"}
          kind={info(editItem.item.exId)?.kind ?? "weight"}
          onClose={() => setEditItem(undefined)}
          onSave={(item) => (setItems(day.items.map((x) => (x.id === item.id ? item : x))), setEditItem(undefined))}
          onRemove={() => (setItems(day.items.filter((x) => x.id !== editItem.item.id)), setEditItem(undefined))}
          onReplace={() => {
            replacing.current = editItem.item.id;
            setEditItem(undefined);
            app.go({ k: "catalog", pick: { to: "program", token } });
          }}
        />
      )}
    </div>
  );
}

export function strip(p: ProgramRec): Draft {
  const { id: _i, at: _a, ...rest } = p as ProgramRec & { at?: number };
  void _i;
  void _a;
  return rest;
}

export function defaultTarget(kind?: string): Target {
  if (kind === "distance") return {};
  if (kind === "time") return { sets: 1, sec: 60 };
  if (kind === "reps") return { sets: 3, reps: 10, rest: 90 };
  return { sets: 3, reps: 10, rest: 90 };
}

function ItemSheet({ item, name, kind, onClose, onSave, onRemove, onReplace }: { item: ProgramItem; name: string; kind: string; onClose: () => void; onSave: (i: ProgramItem) => void; onRemove: () => void; onReplace: () => void }) {
  const t = item.target;
  const [interval, setInterval] = useState(!!(t.work && t.rounds));
  const [f, setF] = useState({ sets: t.sets ? String(t.sets) : "", reps: t.reps ? String(t.reps) : "", kg: numText(t.kg), sec: secText(t.sec), km: numText(t.km), rest: t.rest !== undefined ? String(t.rest) : "", work: secText(t.work), rounds: t.rounds ? String(t.rounds) : "", note: item.note ?? "" });
  const [drop, setDrop] = useState(!!item.drop);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const parsed = useMemo(() => {
    const r: Record<string, { value?: number; error?: string }> = {
      sets: parseInt10(f.sets, 1, 20, "подходов"),
      reps: parseInt10(f.reps, 1, 200, "повт."),
      kg: parseDec(f.kg, 0, 1000, "кг"),
      sec: parseDuration(f.sec),
      km: parseDec(f.km, 0.01, 500, "км"),
      rest: parseInt10(f.rest, 0, 1800, "с"),
      work: parseDuration(f.work, 3600),
      rounds: parseInt10(f.rounds, 1, 100, "раундов"),
    };
    return r;
  }, [f]);
  const submit = () => {
    const errs: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) if (v.error) errs[k] = v.error;
    if (interval && (!parsed.work.value || !parsed.rounds.value)) errs.work = errs.work ?? "Укажите работу и раунды";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const target: Target = interval
      ? { work: parsed.work.value, rest: parsed.rest.value, rounds: parsed.rounds.value }
      : { sets: parsed.sets.value, reps: parsed.reps.value, repsMax: t.repsMax && parsed.reps.value && t.repsMax > parsed.reps.value ? t.repsMax : undefined, kg: parsed.kg.value, sec: parsed.sec.value, km: parsed.km.value, rest: parsed.rest.value };
    for (const k of Object.keys(target) as (keyof Target)[]) if (target[k] === undefined) delete target[k];
    onSave({ ...item, target, drop: drop || undefined, note: f.note.trim() || undefined });
  };
  return (
    <Sheet title={name} onClose={onClose}>
      {(kind === "time" || kind === "reps") && (
        <div className="chips" role="radiogroup" aria-label="Формат">
          <button type="button" role="radio" aria-checked={!interval} className={`chip${!interval ? " is-selected" : ""}`} onClick={() => setInterval(false)}>
            Подходы
          </button>
          <button type="button" role="radio" aria-checked={interval} className={`chip${interval ? " is-selected" : ""}`} onClick={() => setInterval(true)}>
            Интервалы
          </button>
        </div>
      )}
      {interval ? (
        <div className="numgrid numgrid--3">
          <Field label="Работа" unit="мм:сс" value={f.work} onChange={set("work")} error={errors.work} />
          <Field label="Отдых" unit="с" inputMode="numeric" value={f.rest} onChange={set("rest")} error={errors.rest} />
          <Field label="Раунды" inputMode="numeric" value={f.rounds} onChange={set("rounds")} error={errors.rounds} />
        </div>
      ) : (
        <div className="numgrid">
          {kind !== "distance" && <Field label="Подходы" inputMode="numeric" value={f.sets} onChange={set("sets")} error={errors.sets} />}
          {(kind === "weight" || kind === "reps") && <Field label="Повторы" inputMode="numeric" value={f.reps} onChange={set("reps")} error={errors.reps} />}
          {(kind === "weight" || kind === "reps") && <Field label={kind === "reps" ? "Доп. вес" : "Вес"} unit="кг" inputMode="decimal" value={f.kg} onChange={set("kg")} error={errors.kg} hint="Необязательно" />}
          {(kind === "time" || kind === "distance") && <Field label="Время" unit="мм:сс" value={f.sec} onChange={set("sec")} error={errors.sec} hint="Необязательно" />}
          {kind === "distance" && <Field label="Дистанция" unit="км" inputMode="decimal" value={f.km} onChange={set("km")} error={errors.km} hint="Необязательно" />}
          <Field label="Отдых" unit="с" inputMode="numeric" value={f.rest} onChange={set("rest")} error={errors.rest} hint="Между подходами" />
        </div>
      )}
      {(kind === "weight" || kind === "reps") && !interval && (
        <button type="button" role="checkbox" aria-checked={drop} className={`choice choice--chip${drop ? " is-selected" : ""}`} onClick={() => setDrop(!drop)}>
          <span className="choice__tick" aria-hidden="true">{drop && <Icon name="check" size={14} />}</span>
          <span className="choice__text"><span className="choice__title">Дроп-сет после последнего подхода</span></span>
        </button>
      )}
      <Field label="Заметка" value={f.note} onChange={set("note")} maxLength={200} hint="Необязательно" />
      <div className="sheet__actions">
        <Button wide onClick={submit}>
          Готово
        </Button>
        <Button wide variant="secondary" onClick={onReplace}>
          Заменить упражнение
        </Button>
        <Button wide variant="ghost" icon="trash" onClick={onRemove}>
          Убрать из дня
        </Button>
      </div>
    </Sheet>
  );
}
