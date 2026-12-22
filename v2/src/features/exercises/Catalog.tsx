// Каталог: поиск, фильтры по мышцам, инвентарю и месту, подбор по анкете («Подходит мне»), свои упражнения.
// В режиме выбора добавляет упражнение в день программы или в идущее занятие.
import { useMemo, useState } from "react";
import { useApp, useExInfo, useList, type Pick } from "../../app/ctx";
import { newId } from "../../data/store";
import type { SessionItem } from "../../data/schema";
import { catalog, equipmentNames, filterCatalog, fitsProfile, muscleList, muscleNames, placeNames, type Muscle } from "../../domain/catalog";
import type { CustomEx, SessionRec } from "../../domain/workout";
import { strip } from "../workout/Session";
import { defaultTarget } from "../workout/ProgramEditor";
import { Icon } from "../../shared/ui/icons";
import { Button } from "../../shared/ui/kit";

export const kindNames = { weight: "Вес × повторы", reps: "Повторы", time: "Время", distance: "Дистанция и время" } as const;

export async function addToSession(app: ReturnType<typeof useApp>, s: SessionRec, exId: string, info: ReturnType<typeof useExInfo>, replaceItem?: string) {
  const x = info(exId);
  if (!x) return;
  const item: SessionItem = { id: newId("i"), exId, name: x.name, kind: x.kind, target: defaultTarget(x.kind) };
  const items = replaceItem ? s.items.map((it) => (it.id === replaceItem ? { ...item, id: it.id } : it)) : [...s.items, item];
  const cur = replaceItem ? s.cur : items.length - 1;
  return app.save([{ c: "session", id: s.id, d: { ...strip(s), items, cur } }], replaceItem ? `Заменено: ${x.name}` : `Добавлено: ${x.name}`);
}

export function Catalog({ pick }: { pick?: Pick }) {
  const app = useApp();
  const info = useExInfo();
  const custom = useList("exercise") as CustomEx[];
  const sessions = useList("session") as SessionRec[];
  const profile = useList("profile")[0];
  const [q, setQ] = useState("");
  const [muscle, setMuscle] = useState<Muscle | "">("");
  const [equipment, setEquipment] = useState("");
  const [place, setPlace] = useState("");
  const [fits, setFits] = useState(false);

  const mine = custom.map((c) => ({ ...c, muscles: c.muscles as Muscle[], secondary: c.secondary as Muscle[], cue: "", custom: true as const }));
  const list = useMemo(() => {
    let l = filterCatalog({ q, muscle: muscle || undefined, equipment: equipment || undefined, place: place || undefined }, [...mine, ...catalog] as typeof catalog);
    if (fits && profile) {
      l = l.filter((e) => fitsProfile(e, profile.answers.places, profile.answers.equipment));
    }
    return l;
  }, [q, muscle, equipment, place, fits, profile, mine]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = async (exId: string) => {
    if (!pick) return app.go({ k: "exercise", exId });
    if (pick.to === "program") {
      app.picked.get(pick.token)?.(([exId]));
      app.back();
      return;
    }
    const s = sessions.find((x) => x.id === pick.sessionId);
    if (!s) return app.back();
    const err = await addToSession(app, s, exId, info, pick.replaceItem);
    if (!err) app.back();
  };

  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={app.back} />
        <h1>{pick ? "Выберите упражнение" : "Упражнения"}</h1>
        <span />
      </header>
      <label className="search">
        <Icon name="target" size={18} />
        <input type="search" placeholder="Поиск: жим, бег, планка…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Поиск упражнения" />
      </label>
      <div className="filters">
        <select aria-label="Мышцы" title={muscle ? muscleNames[muscle] : "Все мышцы"} value={muscle} onChange={(e) => setMuscle(e.target.value as Muscle | "")}>
          <option value="">Все мышцы</option>
          {muscleList.map((m) => (
            <option key={m} value={m}>
              {muscleNames[m]}
            </option>
          ))}
        </select>
        <select aria-label="Инвентарь" title={equipment ? equipmentNames[equipment] : "Любой инвентарь"} value={equipment} onChange={(e) => setEquipment(e.target.value)}>
          <option value="">Любой инвентарь</option>
          {Object.entries(equipmentNames).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select aria-label="Место" title={place ? placeNames[place] : "Любое место"} value={place} onChange={(e) => setPlace(e.target.value)}>
          <option value="">Любое место</option>
          {Object.entries(placeNames).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        {profile && (profile.answers.places.length > 0 || profile.answers.equipment.length > 0) && (
          <button type="button" role="checkbox" aria-checked={fits} className={`chip${fits ? " is-selected" : ""}`} onClick={() => setFits(!fits)}>
            Подходит мне
          </button>
        )}
      </div>
      <div className="list-actions">
        <Button variant="secondary" icon="plus" onClick={() => app.go({ k: "custom-ex", pick })}>
          Своё упражнение
        </Button>
        {!pick && (
          <Button variant="ghost" icon="target" onClick={() => app.go({ k: "anatomy" })}>
            Карта мышц
          </Button>
        )}
      </div>
      <p className="muted" aria-live="polite">
        Найдено: {list.length}
      </p>
      <ul className="list" aria-label="Упражнения">
        {list.map((e) => (
          <li key={e.id}>
            <button type="button" className="row" onClick={() => void choose(e.id)}>
              <span className="row__main">
                <span className="row__title">
                  {e.name}
                  {"custom" in e && <span className="tag">своё</span>}
                </span>
                <span className="row__sub">
                  {e.muscles.map((m) => muscleNames[m as Muscle] ?? m).join(", ")} · {kindNames[e.kind]}
                </span>
              </span>
              <Icon name={pick ? "plus" : "chevronRight"} size={20} />
            </button>
          </li>
        ))}
      </ul>
      {!list.length && <p className="muted">Ничего не нашлось. Создайте своё упражнение — оно сохранится и будет в истории.</p>}
    </div>
  );
}
