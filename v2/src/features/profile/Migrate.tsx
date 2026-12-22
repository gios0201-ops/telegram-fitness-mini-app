// Перенос из прежней версии: чтение fit_v* (только чтение) → предпросмотр → подтверждение → запись → сверка.
// Исходные ключи не удаляются и не меняются; повторный перенос не создаёт дублей (id выводятся из исходных).
import { useState } from "react";
import { useApp } from "../../app/ctx";
import { convertLegacy, readLegacy, verifyLegacy, type LegacyPreview } from "../../data/legacy";
import { fmt } from "../../shared/lib/format";
import { Button, FormError } from "../../shared/ui/kit";

type St = { k: "idle" } | { k: "reading" } | { k: "preview"; p: LegacyPreview } | { k: "saving"; p: LegacyPreview } | { k: "done"; ok: boolean; text: string } | { k: "error"; text: string };

export function Migrate() {
  const app = useApp();
  const [st, setSt] = useState<St>({ k: "idle" });
  const read = async () => {
    if (!app.cloud) return setSt({ k: "error", text: "Облако Telegram недоступно в этом запуске. Перенос возможен только внутри Telegram, когда аккаунт подтверждён." });
    setSt({ k: "reading" });
    try {
      const data = await readLegacy(app.cloud);
      setSt({ k: "preview", p: convertLegacy(data, app.store) });
    } catch (e) {
      setSt({ k: "error", text: `Записи прежней версии не прочитаны: ${(e as Error).message} Ничего не изменено.` });
    }
  };
  const apply = async (p: LegacyPreview) => {
    setSt({ k: "saving", p });
    const err = await app.save(p.changes);
    if (err) return setSt({ k: "error", text: `Перенос не записан: ${err} Данные прежней версии не тронуты.` });
    const v = verifyLegacy(app.store, p);
    setSt(
      v.ok
        ? { k: "done", ok: true, text: `Перенесено и сверено: ${p.sessions} занятий, ${p.sets} подходов (${fmt(p.tonnage)} кг), ${p.weights} записей веса, ${p.foods} продуктов.` }
        : { k: "done", ok: false, text: `Записано, но сверка не сошлась: занятий ${v.got.sessions} из ${p.sessions}, подходов ${v.got.sets} из ${p.sets}, тоннаж ${fmt(v.got.tonnage)} из ${fmt(p.tonnage)} кг. Прежняя версия не изменена — её записи на месте.` },
    );
  };
  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={app.back} />
        <h1>Перенос из прежней версии</h1>
        <span />
      </header>
      <p className="muted">РОСТ 2.0 только читает записи прежней версии. Они остаются на месте, и прежней версией можно пользоваться дальше. Повторный перенос не создаст дублей.</p>
      {(st.k === "idle" || st.k === "reading") && (
        <Button wide icon="import" disabled={st.k === "reading" || app.demo} onClick={() => void read()}>
          {st.k === "reading" ? "Читаем…" : app.demo ? "Недоступно в демо" : "Найти записи"}
        </Button>
      )}
      {(st.k === "preview" || st.k === "saving") && (
        <>
          <p className="label">Будет перенесено</p>
          <ul className="list">
            {[
              ["Занятия", `${st.p.sessions}`],
              ["Подходы", `${st.p.sets} · ${fmt(st.p.tonnage)} кг`],
              ["Дни программы", `${st.p.programDays}`],
              ["Записи веса", `${st.p.weights}`],
              ["Продукты", `${st.p.foods} · ${fmt(st.p.kcal)} ккал`],
            ].map(([t, v]) => (
              <li key={t} className="row row--static">
                <span className="row__title">{t}</span>
                <span className="num">{v}</span>
              </li>
            ))}
          </ul>
          {st.p.conflicts > 0 && <p className="note">В прежней версии есть {st.p.conflicts} неразрешённых конфликтов — переносится основная версия записей.</p>}
          {st.p.changes.length === 0 ? (
            <p className="muted">Записей для переноса не найдено.</p>
          ) : (
            <Button wide icon="check" disabled={st.k === "saving"} onClick={() => void apply(st.p)}>
              {st.k === "saving" ? "Записываем…" : "Перенести"}
            </Button>
          )}
        </>
      )}
      {st.k === "done" && (
        <>
          <p className={st.ok ? "note" : "error-text"} role="status">
            {st.text}
          </p>
          <Button wide onClick={() => app.tab("home")}>
            На главную
          </Button>
        </>
      )}
      {st.k === "error" && (
        <>
          <FormError text={st.text} />
          <Button wide variant="secondary" onClick={() => void read()}>
            Повторить
          </Button>
        </>
      )}
    </div>
  );
}
