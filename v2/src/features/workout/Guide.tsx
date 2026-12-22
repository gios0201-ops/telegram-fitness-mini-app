// Гайд по составлению своей программы и подбор упражнений под место и инвентарь из анкеты.
// Не библиотека готовых планов: РОСТ объясняет принципы и показывает подходящие упражнения, программу собирает человек.
import { useMemo, useState } from "react";
import { useApp, useList } from "../../app/ctx";
import { catalog, fitsProfile, muscleNames, type Muscle } from "../../domain/catalog";
import { Button, Choice } from "../../shared/ui/kit";
import { Icon } from "../../shared/ui/icons";

const groups: { title: string; muscles: Muscle[] }[] = [
  { title: "Грудь и трицепс (жимы)", muscles: ["chest", "triceps"] },
  { title: "Спина и бицепс (тяги)", muscles: ["lats", "biceps", "rearDelts"] },
  { title: "Плечи", muscles: ["shoulders"] },
  { title: "Ноги", muscles: ["quads", "hamstrings", "glutes", "calves"] },
  { title: "Корпус", muscles: ["abs", "obliques", "lowerBack"] },
];

const principles = [
  ["Сколько дней", "Выберите столько дней, сколько реально выдержите месяц подряд. Два стабильных дня полезнее четырёх пропущенных."],
  ["Из чего состоит день", "4–7 упражнений: сначала базовые многосуставные, потом изолирующие. Каждую крупную группу мышц — хотя бы раз в неделю, лучше дважды."],
  ["Подходы и повторы", "Для силы — 3–5 подходов по 3–6 повторов, для мышечной массы — 3–4 по 6–12, для выносливости — 2–3 по 12–20. Последние повторы должны даваться с трудом, но без потери техники."],
  ["Прогресс", "Когда все подходы выполнены на верхней границе повторов, добавьте 2,5–5 % веса или один повтор. РОСТ показывает прошлый результат прямо во время подхода."],
  ["Отдых", "Между тяжёлыми подходами 2–3 минуты, между лёгкими — 60–90 секунд. Таймер отдыха запускается сам после записи подхода."],
  ["Безопасность", "Боль в суставах — повод остановиться и заменить упражнение аналогом. При заболеваниях посоветуйтесь с врачом."],
];

export function Guide() {
  const app = useApp();
  const profile = useList("profile")[0];
  const [mine, setMine] = useState(true);
  const places = profile?.answers.places ?? [];
  const eq = profile?.answers.equipment ?? [];
  const byGroup = useMemo(
    () => groups.map((g) => ({ ...g, list: catalog.filter((e) => g.muscles.includes(e.muscles[0]) && e.kind !== "distance" && (!mine || fitsProfile(e, places, eq))).slice(0, 6) })),
    [mine, places, eq],
  );
  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={app.back} />
        <h1>Как составить программу</h1>
        <span />
      </header>
      <ol className="guide">
        {principles.map(([t, d]) => (
          <li key={t}>
            <b>{t}</b>
            <p>{d}</p>
          </li>
        ))}
      </ol>
      <p className="label">Подбор упражнений</p>
      {profile && (places.length > 0 || eq.length > 0) && (
        <Choice compact multi selected={mine} onToggle={() => setMine(!mine)} title="Только под мой инвентарь и место" />
      )}
      {byGroup.map((g) => (
        <section key={g.title} aria-label={g.title}>
          <p className="field__label">{g.title}</p>
          {g.list.length ? (
            <ul className="list">
              {g.list.map((e) => (
                <li key={e.id}>
                  <button type="button" className="row" onClick={() => app.go({ k: "exercise", exId: e.id })}>
                    <span className="row__main">
                      <span className="row__title">{e.name}</span>
                      <span className="row__sub">{e.muscles.map((m) => muscleNames[m]).join(", ")}</span>
                    </span>
                    <Icon name="chevronRight" size={20} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Под выбранный инвентарь упражнений нет — снимите фильтр выше.</p>
          )}
        </section>
      ))}
      <Button wide icon="plus" onClick={() => app.replace({ k: "program", source: "guide" })}>
        Собрать свою программу
      </Button>
    </div>
  );
}
