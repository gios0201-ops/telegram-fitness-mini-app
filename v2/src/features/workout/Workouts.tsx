// Вкладка «Тренировки»: идущее занятие, свои программы, свободное занятие, импорт, гайд, история.
// И экран занятия из истории: итог, рекорды, подходы с правкой и удалением (итог пересчитывается).
import { useMemo, useState } from "react";
import { useApp, useExInfo, useList } from "../../app/ctx";
import { newId } from "../../data/store";
import { sessionMinutes, sessionRecords, setLabel, sortSets, totals, type ProgramRec, type SessionRec, type SetRec } from "../../domain/workout";
import { weekDays } from "../../domain/profile";
import { longDate, shortDate } from "../../shared/lib/dates";
import { plural } from "../../shared/lib/format";
import { Icon } from "../../shared/ui/icons";
import { Button, FormError, Sheet } from "../../shared/ui/kit";
import { activeSession, startSession, TotalsLine } from "./parts";
import { EditSetSheet, strip } from "./Session";
import { ShareCard } from "./ShareCard";

export function WorkoutsTab() {
  const app = useApp();
  const info = useExInfo();
  const programs = (useList("program") as ProgramRec[]).sort((a, b) => a.title.localeCompare(b.title, "ru"));
  const sessions = useList("session") as SessionRec[];
  const sets = useList("set") as SetRec[];
  const [archived, setArchived] = useState(false);
  const active = activeSession(sessions);
  const done = sessions.filter((s) => s.status === "done").sort((a, b) => b.startedAt - a.startedAt);
  const shown = programs.filter((p) => !!p.archived === archived);
  return (
    <div className="page">
      <h1>Тренировки</h1>
      {active && (
        <section className="hero hero--active" aria-labelledby="active-title">
          <p className="hero__eyebrow">Тренировка идёт</p>
          <h2 id="active-title">{active.title}</h2>
          <Button wide icon="play" onClick={() => app.go({ k: "session", id: active.id })}>
            Продолжить
          </Button>
        </section>
      )}

      <div className="page__head">
        <p className="label">{archived ? "Архив программ" : "Мои программы"}</p>
        {programs.some((p) => p.archived) && (
          <button type="button" className="link link--inline" onClick={() => setArchived(!archived)}>
            {archived ? "Активные" : "Архив"}
          </button>
        )}
      </div>
      {shown.length ? (
        <ul className="list">
          {shown.map((p) => (
            <li key={p.id} className="prog">
              <button type="button" className="prog__head" onClick={() => app.go({ k: "program", id: p.id })} aria-label={`Изменить программу ${p.title}`}>
                <span className="row__title">{p.title}</span>
                <Icon name="edit" size={18} />
              </button>
              {!p.archived && (
                <div className="prog__days">
                  {p.days.map((d) => (
                    <Button key={d.id} variant="secondary" icon="play" disabled={!!active} onClick={() => void startSession(app, { program: p, dayId: d.id, info })} label={`Начать: ${d.title}`}>
                      {d.title}
                      {d.weekdays.length ? ` · ${d.weekdays.map((w) => weekDays[w]).join(", ")}` : ""}
                    </Button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{archived ? "Архив пуст." : "Программ пока нет. Создайте свою или вставьте готовый текст — РОСТ не назначает программы сам."}</p>
      )}
      <div className="grid2">
        <Button variant="secondary" icon="plus" onClick={() => app.go({ k: "program" })}>
          Создать программу
        </Button>
        <Button variant="secondary" icon="import" onClick={() => app.go({ k: "import" })}>
          Импорт
        </Button>
        <Button variant="secondary" icon="run" disabled={!!active} onClick={() => void startSession(app, { info })}>
          Свободное занятие
        </Button>
        <Button variant="secondary" icon="book" onClick={() => app.go({ k: "guide" })}>
          Гайд
        </Button>
      </div>
      <Button variant="ghost" icon="list" onClick={() => app.go({ k: "catalog" })}>
        Каталог упражнений
      </Button>

      <p className="label">История</p>
      {done.length ? (
        <ul className="list" aria-label="История занятий">
          {done.map((s) => {
            const t = totals(sets.filter((x) => x.sid === s.id));
            return (
              <li key={s.id}>
                <button type="button" className="row" onClick={() => app.go({ k: "history", id: s.id })}>
                  <span className="row__main">
                    <span className="row__title">{s.title}</span>
                    <span className="row__sub num">
                      {shortDate(s.date)} · {sessionMinutes(s)} мин · {t.sets} {plural(t.sets, "подход", "подхода", "подходов")}
                    </span>
                  </span>
                  <Icon name="chevronRight" size={20} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted">Завершённых занятий пока нет.</p>
      )}
    </div>
  );
}

export function HistoryDetail({ id }: { id: string }) {
  const app = useApp();
  const info = useExInfo();
  const sessions = useList("session") as SessionRec[];
  const allSets = useList("set") as SetRec[];
  const s = sessions.find((x) => x.id === id);
  const sets = useMemo(() => sortSets(allSets.filter((x) => x.sid === id)), [allSets, id]);
  const [edit, setEdit] = useState<SetRec>();
  const [del, setDel] = useState(false);
  const [share, setShare] = useState(false);
  const [err, setErr] = useState("");
  if (!s) return <p className="muted">Занятие удалено.</p>;
  const recs = s.status === "done" ? sessionRecords(s, allSets, (exId) => info(exId)?.kind ?? "weight") : [];
  const groups = s.items
    .map((it) => ({ it, list: sets.filter((x) => x.item === it.id) }))
    .concat(
      // подходы элементов, которых уже нет в занятии (например, после замены)
      [...new Set(sets.filter((x) => !s.items.some((it) => it.id === x.item)).map((x) => x.item))].map((itemId) => {
        const list = sets.filter((x) => x.item === itemId);
        const x = info(list[0].exId);
        return { it: { id: itemId, exId: list[0].exId, name: x?.name ?? "Упражнение", kind: x?.kind ?? "weight", target: {} }, list };
      }),
    )
    .filter((g) => g.list.length);
  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={app.back} />
        <h1>{s.title}</h1>
        <span />
      </header>
      <p className="muted">
        {longDate(s.date)} · {sessionMinutes(s)} мин{s.status === "active" ? " · идёт" : ""}
      </p>
      <section className="total-box" aria-label="Итог">
        <TotalsLine t={totals(sets)} />
      </section>
      {recs.length > 0 && (
        <ul className="list" aria-label="Рекорды занятия">
          {recs.map((r) => (
            <li key={r.exId + r.kind} className="row row--static">
              <Icon name="trophy" />
              <span className="row__main">
                <span className="row__title">Рекорд: {r.label}</span>
                <span className="row__sub">{info(r.exId)?.name}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {groups.map(({ it, list }) => (
        <section key={it.id} className="exlog">
          <button type="button" className="link link--start exlog__name" onClick={() => app.go({ k: "exercise", exId: it.exId })}>
            {it.name}
          </button>
          <ol className="sets">
            {list.map((x, i) => (
              <li key={x.id}>
                <span className="num sets__n">{x.drop ? "↓" : i + 1}</span>
                <span className="num sets__v">{setLabel(x, it.kind)}</span>
                <Button variant="ghost" icon="edit" label={`Исправить подход ${setLabel(x, it.kind)}`} onClick={() => setEdit(x)} />
              </li>
            ))}
          </ol>
        </section>
      ))}
      {!groups.length && <p className="muted">Подходов нет.</p>}
      {s.status === "done" && (
        <Button
          wide
          variant="secondary"
          icon="play"
          disabled={!!activeSession(sessions)}
          onClick={async () => {
            const items = s.items.map((it) => ({ ...it, id: newId("i") }));
            const nid = newId("w");
            const e = await app.save([{ c: "session", id: nid, d: { date: app.today, title: s.title, programId: s.programId, dayId: s.dayId, status: "active", startedAt: Date.now(), items, cur: 0 } }]);
            if (!e) app.replace({ k: "session", id: nid });
          }}
        >
          Повторить занятие
        </Button>
      )}
      {s.status === "done" && sets.length > 0 && (
        <Button wide variant="ghost" icon="sparkle" onClick={() => setShare(true)}>
          Карточка итога
        </Button>
      )}
      {share && <ShareCard s={s} sets={sets} onClose={() => setShare(false)} />}
      <Button wide variant="ghost" icon="trash" onClick={() => setDel(true)}>
        Удалить занятие
      </Button>
      {edit && <EditSetSheet set={edit} kind={info(edit.exId)?.kind ?? "weight"} onClose={() => setEdit(undefined)} />}
      {del && (
        <Sheet title="Удалить занятие?" onClose={() => setDel(false)}>
          <p>
            Удалится «{s.title}» и {sets.length} {plural(sets.length, "подход", "подхода", "подходов")}. Рекорды и итоги пересчитаются.
          </p>
          <FormError text={err} />
          <div className="sheet__actions">
            <Button
              wide
              variant="danger"
              onClick={async () => {
                const e = await app.save([{ c: "session", id: s.id, d: null }, ...sets.map((x) => ({ c: "set" as const, id: x.id, d: null }))], "Занятие удалено");
                if (e) return setErr(e);
                setDel(false);
                app.back();
              }}
            >
              Удалить
            </Button>
            <Button wide variant="ghost" onClick={() => setDel(false)}>
              Отмена
            </Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

export { strip };
