// Доступная 2D-карта мышц: схематичная фигура спереди и сзади (собственный рисунок).
// Основные мышцы — акцентом, вспомогательные — приглушённо. Каждая область — кнопка; ниже — тот же выбор списком.
import type { Muscle } from "../../domain/catalog";
import { muscleList, muscleNames } from "../../domain/catalog";

type Region = { m: Muscle; d: string };
// Координаты в системе 0..100 × 0..200 для каждой фигуры.
const front: Region[] = [
  { m: "shoulders", d: "M26 42 q-8 2 -9 14 l9 2 q2 -9 8 -12 z M74 42 q8 2 9 14 l-9 2 q-2 -9 -8 -12 z" },
  { m: "chest", d: "M35 44 q15 -4 30 0 l-1 16 q-14 6 -28 0 z" },
  { m: "biceps", d: "M17 58 l9 2 l-2 20 l-8 -2 z M83 58 l-9 2 l2 20 l8 -2 z" },
  { m: "forearms", d: "M16 80 l8 2 l-3 24 l-7 -2 z M84 80 l-8 2 l3 24 l7 -2 z" },
  { m: "abs", d: "M41 62 h18 l-1 34 h-16 z" },
  { m: "obliques", d: "M35 62 l6 0 l1 34 l-8 -6 z M65 62 l-6 0 l-1 34 l8 -6 z" },
  { m: "quads", d: "M34 104 l14 2 l-2 46 l-10 0 z M66 104 l-14 2 l2 46 l10 0 z" },
  { m: "adductors", d: "M48 106 l4 0 l-2 26 z" },
  { m: "calves", d: "M36 156 l9 0 l-1 32 l-6 0 z M64 156 l-9 0 l1 32 l6 0 z" },
];
const back: Region[] = [
  { m: "traps", d: "M38 34 q12 -6 24 0 l-4 12 h-16 z" },
  { m: "rearDelts", d: "M26 42 q-8 2 -9 14 l9 2 q2 -9 8 -12 z M74 42 q8 2 9 14 l-9 2 q-2 -9 -8 -12 z" },
  { m: "lats", d: "M36 48 l12 0 l0 30 l-10 -6 z M64 48 l-12 0 l0 30 l10 -6 z" },
  { m: "triceps", d: "M17 58 l9 2 l-2 20 l-8 -2 z M83 58 l-9 2 l2 20 l8 -2 z" },
  { m: "lowerBack", d: "M40 80 h20 l-1 16 h-18 z" },
  { m: "glutes", d: "M35 98 h30 l-1 16 q-14 6 -28 0 z" },
  { m: "hamstrings", d: "M35 118 l13 0 l-2 34 l-10 0 z M65 118 l-13 0 l2 34 l10 0 z" },
  { m: "calves", d: "M36 156 l9 0 l-1 32 l-6 0 z M64 156 l-9 0 l1 32 l6 0 z" },
];
const silhouette =
  "M50 6 a9 10 0 1 1 -0.01 0 z M38 30 h24 q14 4 20 14 l6 14 l-4 50 l-8 0 l-4 -40 l-2 0 l2 22 l0 14 l-4 4 l0 90 l-12 0 l-3 -80 l-3 80 l-12 0 l0 -90 l-4 -4 l0 -14 l2 -22 l-2 0 l-4 40 l-8 0 l-4 -50 l6 -14 q6 -10 20 -14 z";

export function BodyMap({ primary = [], secondary = [], selected, onSelect, compact, listOnly }: { primary?: string[]; secondary?: string[]; selected?: string; onSelect?: (m: Muscle) => void; compact?: boolean; listOnly?: boolean }) {
  const cls = (m: Muscle) => (m === selected ? "is-selected" : primary.includes(m) ? "is-primary" : secondary.includes(m) ? "is-secondary" : "");
  const fig = (title: string, regions: Region[]) => (
    <figure className="bodymap__fig">
      <svg viewBox="0 0 100 200" role="group" aria-label={title}>
        <path d={silhouette} className="bodymap__body" />
        {regions.map((r) =>
          onSelect ? (
            <path
              key={r.m}
              d={r.d}
              className={`bodymap__m ${cls(r.m)}`}
              role="button"
              tabIndex={0}
              aria-label={muscleNames[r.m]}
              aria-pressed={r.m === selected}
              onClick={() => onSelect(r.m)}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onSelect(r.m))}
            />
          ) : (
            <path key={r.m} d={r.d} className={`bodymap__m ${cls(r.m)}`} aria-hidden="true" />
          ),
        )}
      </svg>
      <figcaption>{title}</figcaption>
    </figure>
  );
  return (
    <div className={`bodymap${compact ? " bodymap--compact" : ""}`}>
      {!listOnly && (
        <div className="bodymap__figs">
          {fig("Спереди", front)}
          {fig("Сзади", back)}
        </div>
      )}
      {!compact && !listOnly && (
        <p className="legend">
          <span className="legend__done" /> основные <span className="legend__plan" /> вспомогательные
        </p>
      )}
      {onSelect && (
        <div className="chips" role="group" aria-label="Мышцы списком">
          {muscleList.map((m) => (
            <button key={m} type="button" aria-pressed={m === selected} className={`chip${m === selected ? " is-selected" : ""}`} onClick={() => onSelect(m)}>
              {muscleNames[m]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
