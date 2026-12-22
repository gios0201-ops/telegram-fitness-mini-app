// Карта мышц (2D, работает везде) → упражнения на выбранную мышцу. 3D-техника открывается отдельно и грузится лениво,
// поэтому движок не попадает ни на главную, ни сюда; без WebGL выбор полностью доступен через эту карту и список.
import { lazy, Suspense, useState } from "react";
import { useApp } from "../../app/ctx";
import { catalog, muscleNames, type Muscle } from "../../domain/catalog";
import { Icon } from "../../shared/ui/icons";
import { Button, Choice } from "../../shared/ui/kit";
import { BodyMap } from "./BodyMap";

// 3D-фигура грузится только по кнопке: движок и генерация сетки не нужны для 2D-карты.
const Anatomy3D = lazy(() => import("../three/Anatomy3D"));

export function Anatomy({ muscle }: { muscle?: string }) {
  const app = useApp();
  const [sel, setSel] = useState<Muscle | undefined>(muscle && muscle in muscleNames ? (muscle as Muscle) : undefined);
  const [mode, setMode] = useState<"2d" | "3d">("2d");
  const [no3d, setNo3d] = useState(false);
  const list = sel ? catalog.filter((e) => e.muscles.includes(sel)).concat(catalog.filter((e) => !e.muscles.includes(sel) && e.secondary.includes(sel))) : [];
  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={app.back} />
        <h1>Карта мышц</h1>
        <span />
      </header>
      <div className="chips" role="radiogroup" aria-label="Вид карты">
        <Choice compact selected={mode === "2d"} onToggle={() => setMode("2d")} title="2D-карта" />
        {!no3d && <Choice compact selected={mode === "3d"} onToggle={() => setMode("3d")} title="3D-фигура" />}
      </div>
      {mode === "3d" && !no3d ? (
        <>
          <Suspense fallback={<p className="muted">Загружаем 3D…</p>}>
            <Anatomy3D selected={sel} onSelect={setSel} onFail={() => (setNo3d(true), setMode("2d"))} />
          </Suspense>
          <BodyMap selected={sel} primary={sel ? [sel] : []} onSelect={setSel} listOnly />
        </>
      ) : (
        <>
          {no3d && <p className="muted small">3D недоступно на этом устройстве — выбор мышц работает на 2D-карте.</p>}
          <BodyMap selected={sel} primary={sel ? [sel] : []} onSelect={setSel} />
        </>
      )}
      {sel ? (
        <>
          <p className="label">
            {muscleNames[sel]}: {list.length}
          </p>
          <ul className="list">
            {list.map((e) => (
              <li key={e.id}>
                <button type="button" className="row" onClick={() => app.go({ k: "exercise", exId: e.id })}>
                  <span className="row__main">
                    <span className="row__title">{e.name}</span>
                    <span className="row__sub">{e.muscles.includes(sel) ? "основная нагрузка" : "вспомогательная"}{e.anim ? " · есть 3D-техника" : ""}</span>
                  </span>
                  <Icon name="chevronRight" size={20} />
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="muted">Выберите мышцу на фигуре или в списке под ней.</p>
      )}
    </div>
  );
}
