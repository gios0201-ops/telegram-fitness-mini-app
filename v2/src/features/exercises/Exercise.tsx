// Карточка упражнения: техника, карта мышц, личные рекорды и история (из подтверждённых подходов), аналоги.
// Своё упражнение: создание и переименование — id не меняется, история сохраняется.
import { useMemo, useState } from "react";
import { useApp, useExInfo, useList, type Pick } from "../../app/ctx";
import { newId } from "../../data/store";
import type { ExerciseKind } from "../../data/schema";
import { analogs, equipmentNames, muscleList, muscleNames, placeNames, type Muscle } from "../../domain/catalog";
import { exInfo, records, setLabel, sortSets, type CustomEx, type SessionRec, type SetRec } from "../../domain/workout";
import { shortDate } from "../../shared/lib/dates";
import { Icon } from "../../shared/ui/icons";
import { Button, Choice, Field, FormError } from "../../shared/ui/kit";
import { BodyMap } from "./BodyMap";
import { addToSession, kindNames } from "./Catalog";

export function ExerciseDetail({ exId, pick }: { exId: string; pick?: Pick }) {
  const app = useApp();
  const info = useExInfo();
  const x = info(exId);
  const sets = useList("set") as SetRec[];
  const sessions = useList("session") as SessionRec[];
  const mine = useMemo(() => sortSets(sets.filter((s) => s.exId === exId)), [sets, exId]);
  if (!x) return <p className="muted">Упражнение не найдено.</p>;
  const recs = records(exId, x.kind, mine);
  const bySession = new Map<string, SetRec[]>();
  for (const s of mine) bySession.set(s.sid, [...(bySession.get(s.sid) ?? []), s]);
  const history = [...bySession.entries()]
    .map(([sid, list]) => ({ s: sessions.find((y) => y.id === sid), list }))
    .filter((h) => h.s)
    .sort((a, b) => b.s!.startedAt - a.s!.startedAt)
    .slice(0, 10);
  const like = analogs({ id: x.id, muscles: x.muscles, kind: x.kind, equipment: x.equipment });
  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={app.back} />
        <h1>{x.name}</h1>
        {x.custom ? <Button variant="ghost" icon="edit" label="Переименовать или изменить" onClick={() => app.go({ k: "custom-ex", id: x.id })} /> : <span />}
      </header>
      <p className="muted">
        {kindNames[x.kind]}
        {x.equipment.length ? ` · ${x.equipment.map((e) => equipmentNames[e] ?? e).join(", ")}` : ""}
        {x.places.length ? ` · ${x.places.map((p) => placeNames[p] ?? p).join(", ")}` : ""}
      </p>
      {x.cue && <p>{x.cue}</p>}
      <BodyMap primary={x.muscles} secondary={x.secondary} compact />
      <p className="muted">
        Основные: {x.muscles.map((m) => muscleNames[m as Muscle] ?? m).join(", ") || "—"}
        {x.secondary.length ? `. Вспомогательные: ${x.secondary.map((m) => muscleNames[m as Muscle] ?? m).join(", ")}` : ""}
      </p>
      {x.anim && (
        <Button variant="secondary" icon="play" onClick={() => app.go({ k: "technique", anim: x.anim! })}>
          Техника в 3D
        </Button>
      )}

      <p className="label">Личные рекорды</p>
      {recs.length ? (
        <ul className="list">
          {recs.map((r) => (
            <li key={r.kind} className="row row--static">
              <Icon name="trophy" />
              <span className="row__main">
                <span className="row__title">{r.label}</span>
                <span className="row__sub">{shortDate(r.date)}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Рекордов пока нет — они появятся после первых записанных подходов.</p>
      )}

      {history.length > 0 && (
        <>
          <p className="label">История</p>
          <ul className="list">
            {history.map(({ s, list }) => (
              <li key={s!.id}>
                <button type="button" className="row" onClick={() => app.go({ k: "history", id: s!.id })}>
                  <span className="row__main">
                    <span className="row__title">{shortDate(s!.date)}</span>
                    <span className="row__sub num">{list.map((y) => setLabel(y, x.kind)).join(", ")}</span>
                  </span>
                  <Icon name="chevronRight" size={20} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {like.length > 0 && (
        <>
          <p className="label">Аналоги</p>
          <ul className="list">
            {like.map((a) => (
              <li key={a.id}>
                <button type="button" className="row" onClick={() => app.replace({ k: "exercise", exId: a.id, pick })}>
                  <span className="row__main">
                    <span className="row__title">{a.name}</span>
                    <span className="row__sub">{a.equipment.map((e) => equipmentNames[e] ?? e).join(", ")}</span>
                  </span>
                  <Icon name="chevronRight" size={20} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Своё упражнение: название, способ записи, мышцы, инвентарь, места. */
export function CustomExercise({ id, pick }: { id?: string; pick?: Pick }) {
  const app = useApp();
  const list = useList("exercise") as CustomEx[];
  const cur = id ? list.find((x) => x.id === id) : undefined;
  const [name, setName] = useState(cur?.name ?? "");
  const [kind, setKind] = useState<ExerciseKind>(cur?.kind ?? "weight");
  const [muscles, setMuscles] = useState<string[]>(cur?.muscles ?? []);
  const [equipment, setEquipment] = useState<string[]>(cur?.equipment ?? []);
  const [places, setPlaces] = useState<string[]>(cur?.places ?? []);
  const [err, setErr] = useState("");
  const [nameErr, setNameErr] = useState("");
  const toggle = (l: string[], v: string) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);
  const save = async () => {
    if (!name.trim()) return setNameErr("Название обязательно");
    const exId = id ?? newId("x");
    const e = await app.save([{ c: "exercise", id: exId, d: { name: name.trim(), kind, muscles, secondary: cur?.secondary ?? [], equipment, places } }], cur ? "Упражнение сохранено" : "Упражнение создано");
    if (e) return setErr(e);
    if (pick && !cur) {
      app.back();
      if (pick.to === "program") app.picked.get(pick.token)?.([exId]);
      else {
        const sessions = app.store.list("session") as SessionRec[];
        const s = sessions.find((x) => x.id === pick.sessionId);
        if (s) await addToSession(app, s, exId, (eid) => exInfo(eid, app.store.list("exercise") as CustomEx[]), pick.replaceItem);
      }
      app.back();
    } else app.back();
  };
  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={app.back} />
        <h1>{cur ? "Своё упражнение" : "Новое упражнение"}</h1>
        <span />
      </header>
      {cur && <p className="note">Переименование не меняет историю: прошлые подходы останутся за этим упражнением.</p>}
      <Field label="Название" value={name} onChange={(v) => (setName(v), setNameErr(""))} error={nameErr} maxLength={60} />
      <p className="field__label">Как записывать</p>
      <div className="choices" role="radiogroup" aria-label="Как записывать">
        {(Object.keys(kindNames) as ExerciseKind[]).map((k) => (
          <Choice key={k} selected={kind === k} onToggle={() => setKind(k)} title={kindNames[k]} hint={{ weight: "Штанга, гантели, тренажёры", reps: "Подтягивания, отжимания", time: "Планка, йога, растяжка", distance: "Бег, ходьба, плавание, велосипед" }[k]} />
        ))}
      </div>
      <p className="field__label">Мышцы</p>
      <div className="chips" role="group" aria-label="Мышцы">
        {muscleList.map((m) => (
          <Choice key={m} compact multi selected={muscles.includes(m)} onToggle={() => setMuscles(toggle(muscles, m))} title={muscleNames[m]} />
        ))}
      </div>
      <p className="field__label">Инвентарь</p>
      <div className="chips" role="group" aria-label="Инвентарь">
        {Object.entries(equipmentNames).map(([k, v]) => (
          <Choice key={k} compact multi selected={equipment.includes(k)} onToggle={() => setEquipment(toggle(equipment, k))} title={v} />
        ))}
      </div>
      <p className="field__label">Где</p>
      <div className="chips" role="group" aria-label="Место">
        {Object.entries(placeNames).map(([k, v]) => (
          <Choice key={k} compact multi selected={places.includes(k)} onToggle={() => setPlaces(toggle(places, k))} title={v} />
        ))}
      </div>
      <FormError text={err} />
      <Button wide icon="check" onClick={() => void save()}>
        {cur ? "Сохранить" : pick ? "Создать и добавить" : "Создать"}
      </Button>
    </div>
  );
}
