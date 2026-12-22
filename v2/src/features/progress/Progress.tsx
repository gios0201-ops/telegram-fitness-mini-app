// Прогресс: вес и замеры, графики (каждая точка — реальная запись), сравнение периодов, тренировки по неделям, фото (только локально).
import { useCallback, useEffect, useMemo, useState } from "react";
import { useApp, useList } from "../../app/ctx";
import { newId } from "../../data/store";
import { totals, type SessionRec, type SetRec } from "../../domain/workout";
import { addDays, fromIso, shortDate, weekStart } from "../../shared/lib/dates";
import { fmt, parseDec } from "../../shared/lib/format";
import { Icon } from "../../shared/ui/icons";
import { Button, Choice, Field, FormError, Sheet } from "../../shared/ui/kit";
import { xpTotal } from "../../domain/gamification";
import { useGameInputs } from "./Achievements";

type Period = 30 | 90 | 365 | 0;
const periods: [Period, string][] = [
  [30, "30 дней"],
  [90, "3 месяца"],
  [365, "Год"],
  [0, "Всё время"],
];

export type Point = { date: string; v: number };

/** Линейный график по реальным записям. Одна запись — одна точка без линии; ни одной — график не рисуется. */
export function LineChart({ points, unit, label }: { points: Point[]; unit: string; label: string }) {
  if (!points.length) return null;
  const W = 320, H = 140, P = 8;
  const xs = points.map((p) => fromIso(p.date).getTime());
  const ys = points.map((p) => p.v);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const sx = (x: number) => (x1 === x0 ? W / 2 : P + ((x - x0) / (x1 - x0)) * (W - 2 * P));
  const sy = (y: number) => (y1 === y0 ? H / 2 : H - P - ((y - y0) / (y1 - y0)) * (H - 2 * P));
  const d = points.map((p, i) => `${i ? "L" : "M"}${sx(xs[i]).toFixed(1)},${sy(p.v).toFixed(1)}`).join("");
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${points.length} записей, от ${fmt(y0)} до ${fmt(y1)} ${unit}`} preserveAspectRatio="none">
        {points.length > 1 && <path d={d} className="chart__line" vectorEffect="non-scaling-stroke" />}
        {points.length <= 60 && points.map((p, i) => <circle key={p.date + i} cx={sx(xs[i])} cy={sy(p.v)} r={points.length > 1 ? 2.5 : 4} className="chart__dot" data-testid="chart-point" />)}
      </svg>
      <figcaption className="chart__axis num">
        <span>{shortDate(points[0].date)}</span>
        <span>
          {fmt(y0)}–{fmt(y1)} {unit}
        </span>
        <span>{shortDate(points[points.length - 1].date)}</span>
      </figcaption>
    </figure>
  );
}

function Bars({ data, label }: { data: { key: string; v: number; title: string }[]; label: string }) {
  const max = Math.max(1, ...data.map((d) => d.v));
  return (
    <div className="bars" role="img" aria-label={label}>
      {data.map((d) => (
        <span key={d.key} className="bars__col" title={`${d.title}: ${d.v}`}>
          <span className="bars__bar" style={{ height: `${(d.v / max) * 100}%` }} />
          <small className="num">{d.v || ""}</small>
        </span>
      ))}
    </div>
  );
}

const avg = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : undefined);
const diff = (a?: number, b?: number, unit = "") => (a === undefined || b === undefined ? "—" : `${a - b > 0 ? "+" : ""}${fmt(a - b, 1)} ${unit}`.trim());

export function ProgressTab() {
  const app = useApp();
  const [period, setPeriod] = useState<Period>(90);
  const [weightSheet, setWeightSheet] = useState(false);
  const weights = useList("weight").sort((a, b) => a.date.localeCompare(b.date));
  const measures = useList("measure").sort((a, b) => a.date.localeCompare(b.date));
  const sessions = (useList("session") as SessionRec[]).filter((s) => s.status === "done");
  const sets = useList("set") as SetRec[];
  const game = xpTotal(useGameInputs());
  const profile = useList("profile")[0];

  const from = period ? addDays(app.today, -period + 1) : "0000-00-00";
  const prevFrom = period ? addDays(from, -period) : undefined;
  const inP = <T extends { date: string }>(l: T[], a: string, b: string) => l.filter((x) => x.date >= a && x.date <= b);
  const w = inP(weights, from, app.today);
  const stat = (a: string, b: string) => {
    const ss = inP(sessions, a, b);
    const ids = new Set(ss.map((s) => s.id));
    const t = totals(sets.filter((x) => ids.has(x.sid)));
    return { workouts: ss.length, tonnage: t.tonnage, km: t.km, weight: avg(inP(weights, a, b).map((x) => x.kg)) };
  };
  const cur = stat(from, app.today);
  const prev = prevFrom ? stat(prevFrom, addDays(from, -1)) : undefined;

  const weeks = useMemo(() => {
    const out: { key: string; v: number; title: string }[] = [];
    let ws = weekStart(app.today);
    for (let i = 0; i < 12; i++, ws = addDays(ws, -7)) out.unshift({ key: ws, title: `неделя с ${shortDate(ws)}`, v: sessions.filter((s) => s.date >= ws && s.date <= addDays(ws, 6)).length });
    return out;
  }, [sessions, app.today]);

  const lastM = measures[measures.length - 1];
  const firstM = measures.find((m) => m.date >= from);
  return (
    <div className="page">
      <h1>Прогресс</h1>
      <div className="chips" role="radiogroup" aria-label="Период">
        {periods.map(([p, t]) => (
          <Choice key={p} compact selected={period === p} onToggle={() => setPeriod(p)} title={t} />
        ))}
      </div>

      <section className="card" aria-labelledby="w-title">
        <div className="page__head">
          <h2 id="w-title" className="label">
            Вес
          </h2>
          <Button variant="ghost" icon="plus" label="Записать вес" onClick={() => setWeightSheet(true)} />
        </div>
        {w.length === 0 ? (
          <p className="muted">{weights.length ? "За этот период записей веса нет." : "Записей веса пока нет. Первая запись — отправная точка графика."}</p>
        ) : (
          <>
            <p className="num big">
              {fmt(w[w.length - 1].kg)} кг
              {w.length > 1 && <span className="muted"> {diff(w[w.length - 1].kg, w[0].kg, "кг")} за период</span>}
            </p>
            {profile?.answers.targetWeight && <p className="muted num">Цель: {fmt(profile.answers.targetWeight)} кг</p>}
            <LineChart points={w.map((x) => ({ date: x.date, v: x.kg }))} unit="кг" label="Вес" />
            {w.length === 1 && <p className="muted">Одна запись — линия появится со второй.</p>}
          </>
        )}
      </section>

      <section className="card" aria-labelledby="t-title">
        <h2 id="t-title" className="label">
          Тренировки по неделям
        </h2>
        {sessions.length ? <Bars data={weeks} label="Завершённые тренировки за последние 12 недель" /> : <p className="muted">Завершённых тренировок пока нет.</p>}
      </section>

      {prev && (
        <section className="card" aria-labelledby="cmp-title">
          <h2 id="cmp-title" className="label">
            Сравнение с предыдущими {period} днями
          </h2>
          <table className="cmp num">
            <thead>
              <tr>
                <th />
                <th>Сейчас</th>
                <th>Раньше</th>
                <th>Разница</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>Тренировки</th>
                <td>{cur.workouts}</td>
                <td>{prev.workouts}</td>
                <td>{diff(cur.workouts, prev.workouts)}</td>
              </tr>
              <tr>
                <th>Тоннаж, кг</th>
                <td>{fmt(cur.tonnage)}</td>
                <td>{fmt(prev.tonnage)}</td>
                <td>{diff(cur.tonnage, prev.tonnage)}</td>
              </tr>
              {(cur.km > 0 || prev.km > 0) && (
                <tr>
                  <th>Дистанция, км</th>
                  <td>{fmt(cur.km)}</td>
                  <td>{fmt(prev.km)}</td>
                  <td>{diff(cur.km, prev.km)}</td>
                </tr>
              )}
              <tr>
                <th>Средний вес, кг</th>
                <td>{cur.weight === undefined ? "—" : fmt(cur.weight, 1)}</td>
                <td>{prev.weight === undefined ? "—" : fmt(prev.weight, 1)}</td>
                <td>{diff(cur.weight, prev.weight)}</td>
              </tr>
            </tbody>
          </table>
        </section>
      )}

      <section className="card" aria-labelledby="m-title">
        <div className="page__head">
          <h2 id="m-title" className="label">
            Замеры и фото
          </h2>
          <Button variant="ghost" icon="chevronRight" label="Открыть замеры и фото" onClick={() => app.go({ k: "body" })} />
        </div>
        {lastM ? (
          <p className="num">
            {shortDate(lastM.date)}: {measureFields.filter(([k]) => lastM[k] !== undefined).map(([k, t]) => `${t.toLowerCase()} ${fmt(lastM[k]!)}${firstM && firstM !== lastM && firstM[k] !== undefined ? ` (${diff(lastM[k], firstM[k])})` : ""}`).join(", ")}
          </p>
        ) : (
          <p className="muted">Замеров пока нет.</p>
        )}
      </section>

      <button type="button" className="row" onClick={() => app.go({ k: "achievements" })}>
        <Icon name="trophy" size={22} />
        <span className="row__main">
          <span className="row__title">Достижения</span>
          <span className="row__sub num">
            Уровень {game.level} · {fmt(game.xp)} XP
          </span>
        </span>
        <Icon name="chevronRight" size={20} />
      </button>
      {weightSheet && <WeightEntry onClose={() => setWeightSheet(false)} />}
    </div>
  );
}

function WeightEntry({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const [date, setDate] = useState(app.today);
  const ex = app.store.get("weight", `wt${date.replace(/-/g, "")}`);
  const [text, setText] = useState(ex ? String(ex.kg).replace(".", ",") : "");
  const [err, setErr] = useState("");
  return (
    <Sheet title="Вес" onClose={onClose}>
      <label className="field">
        <span className="field__label">Дата</span>
        <span className="field__box">
          <input type="date" value={date} max={app.today} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </span>
      </label>
      <Field label="Вес" unit="кг" inputMode="decimal" value={text} onChange={setText} maxLength={6} />
      <FormError text={err} />
      <Button
        wide
        onClick={async () => {
          const r = parseDec(text, 20, 400, "кг");
          if (r.error || r.value === undefined) return setErr(r.error ?? "Укажите вес");
          const e = await app.save([{ c: "weight", id: `wt${date.replace(/-/g, "")}`, d: { date, kg: r.value } }], "Вес записан");
          if (e) setErr(e);
          else onClose();
        }}
      >
        Сохранить
      </Button>
    </Sheet>
  );
}

const measureFields = [
  ["waist", "Талия", 20, 300],
  ["chest", "Грудь", 20, 300],
  ["hips", "Бёдра", 20, 300],
  ["arm", "Бицепс", 5, 100],
  ["thigh", "Бедро", 10, 150],
  ["neck", "Шея", 10, 100],
] as const;
type MKey = (typeof measureFields)[number][0];

export function BodyScreen() {
  const app = useApp();
  const measures = useList("measure").sort((a, b) => b.date.localeCompare(a.date));
  const photos = useList("photo").sort((a, b) => b.date.localeCompare(a.date));
  // Записи о фото приходят и с других устройств, а файлы — нет: такие не показываются пустыми карточками (O-4).
  const [absent, setAbsent] = useState<Set<string>>(() => new Set());
  const markAbsent = useCallback((id: string) => setAbsent((s) => (s.has(id) ? s : new Set(s).add(id))), []);
  const [field, setField] = useState<MKey>("waist");
  const [form, setForm] = useState(false);
  const [err, setErr] = useState("");
  const pts = measures
    .filter((m) => m[field] !== undefined)
    .map((m) => ({ date: m.date, v: m[field]! }))
    .reverse();
  const addPhoto = async (f?: File) => {
    if (!f) return;
    setErr("");
    if (!f.type.startsWith("image/")) return setErr("Нужна фотография.");
    if (f.size > 15e6) return setErr("Фото больше 15 МБ — уменьшите его перед добавлением.");
    if (app.demo) return setErr("В демо фото не сохраняются.");
    const id = newId("ph");
    try {
      // Сначала файл, затем запись о нём: запись без файла не появится.
      await app.store.db.putBlob(id, f);
      const e = await app.save([{ c: "photo", id, d: { date: app.today, type: f.type.slice(0, 40), bytes: f.size } }], "Фото сохранено на этом устройстве");
      if (e) {
        await app.store.db.delBlob(id);
        setErr(e);
      }
    } catch (e) {
      setErr(`Фото не сохранено: ${(e as Error).message}`);
    }
  };
  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={app.back} />
        <h1>Замеры и фото</h1>
        <span />
      </header>
      <Button wide icon="plus" onClick={() => setForm(true)}>
        Новые замеры
      </Button>
      <div className="chips" role="radiogroup" aria-label="Показатель">
        {measureFields.map(([k, t]) => (
          <Choice key={k} compact selected={field === k} onToggle={() => setField(k)} title={t} />
        ))}
      </div>
      {pts.length ? <LineChart points={pts} unit="см" label={measureFields.find((m) => m[0] === field)![1]} /> : <p className="muted">По этому показателю записей нет.</p>}
      {measures.length > 0 && (
        <ul className="list" aria-label="История замеров">
          {measures.map((m) => (
            <li key={m.id} className="row row--static">
              <span className="row__main">
                <span className="row__title">{shortDate(m.date)}</span>
                <span className="row__sub num">
                  {measureFields
                    .filter(([k]) => m[k] !== undefined)
                    .map(([k, t]) => `${t} ${fmt(m[k]!)}`)
                    .join(" · ")}
                </span>
              </span>
              <Button variant="ghost" icon="trash" label={`Удалить замеры ${shortDate(m.date)}`} onClick={() => void app.save([{ c: "measure", id: m.id, d: null }], "Замеры удалены")} />
            </li>
          ))}
        </ul>
      )}
      <p className="label">Фото</p>
      <p className="muted">Фото хранятся только в этом приложении на этом устройстве: не отправляются в облако и не попадают в резервный файл.</p>
      <label className="btn btn--secondary file-btn">
        <Icon name="plus" size={20} />
        <span>Добавить фото</span>
        <input type="file" accept="image/*" hidden onChange={(e) => void addPhoto(e.target.files?.[0])} />
      </label>
      <FormError text={err} />
      <div className="photos">
        {photos.map((p) => (
          <PhotoThumb key={p.id} id={p.id} date={p.date} onMissing={markAbsent} />
        ))}
      </div>
      {absent.size > 0 && (
        <p className="muted" data-testid="photos-absent">
          {absent.size === 1 ? "Ещё 1 фото" : `Ещё ${absent.size} фото`} сделано на другом устройстве — файлы хранятся только там. Здесь они не показываются и ничего не удаляется.
        </p>
      )}
      {form && <MeasureSheet onClose={() => setForm(false)} />}
    </div>
  );
}

function PhotoThumb({ id, date, onMissing }: { id: string; date: string; onMissing: (id: string) => void }) {
  const app = useApp();
  const [url, setUrl] = useState<string>();
  const [missing, setMissing] = useState(false);
  const [open, setOpen] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    let u: string | undefined;
    void app.store.db.getBlob(id).then((b) => (b ? setUrl((u = URL.createObjectURL(b))) : (setMissing(true), onMissing(id))));
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
  }, [app.store, id, onMissing]);
  if (missing) return null;
  return (
    <figure className="photo">
      {url ? (
        <button type="button" onClick={() => setOpen(true)} aria-label={`Фото ${shortDate(date)}`}>
          <img src={url} alt="" />
        </button>
      ) : (
        <span className="photo__missing">…</span>
      )}
      <figcaption className="num">{shortDate(date)}</figcaption>
      {open && url && (
        <Sheet title={shortDate(date)} onClose={() => (setOpen(false), setConfirmDel(false))}>
          <img src={url} alt={`Фото ${shortDate(date)}`} className="photo__full" />
          <FormError text={err} />
          {!confirmDel ? (
            <Button wide variant="ghost" icon="trash" onClick={() => setConfirmDel(true)}>
              Удалить фото
            </Button>
          ) : (
            <>
              <p className="muted">Фото удалится с этого устройства без возможности вернуть: копии в облаке и в резервном файле нет.</p>
              <Button
                wide
                variant="danger"
                onClick={async () => {
                  const e = await app.save([{ c: "photo", id, d: null }], "Фото удалено");
                  if (e) return setErr(e);
                  await app.store.db.delBlob(id);
                  setOpen(false);
                }}
              >
                Удалить без возврата
              </Button>
              <Button wide variant="ghost" onClick={() => setConfirmDel(false)}>
                Оставить
              </Button>
            </>
          )}
        </Sheet>
      )}
    </figure>
  );
}

function MeasureSheet({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const [date, setDate] = useState(app.today);
  const id = `ms${date.replace(/-/g, "")}`;
  const ex = app.store.get("measure", id);
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(measureFields.map(([k]) => [k, ex?.[k] !== undefined ? String(ex[k]).replace(".", ",") : ""])));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  const save = async () => {
    const e: Record<string, string> = {};
    const d: Record<string, number> = {};
    for (const [k, , min, max] of measureFields) {
      if (!vals[k]?.trim()) continue;
      const r = parseDec(vals[k], min, max, "см");
      if (r.error) e[k] = r.error;
      else if (r.value !== undefined) d[k] = r.value;
    }
    setErrs(e);
    if (Object.keys(e).length) return;
    if (!Object.keys(d).length) return setErr("Заполните хотя бы один замер.");
    const er = await app.save([{ c: "measure", id, d: { date, ...d } }], "Замеры сохранены");
    if (er) setErr(er);
    else onClose();
  };
  return (
    <Sheet title="Замеры" onClose={onClose}>
      <label className="field">
        <span className="field__label">Дата</span>
        <span className="field__box">
          <input type="date" value={date} max={app.today} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </span>
      </label>
      {ex && <p className="note">За эту дату замеры уже есть — они будут обновлены.</p>}
      <div className="grid2">
        {measureFields.map(([k, t]) => (
          <Field key={k} label={t} unit="см" inputMode="decimal" maxLength={5} value={vals[k]} error={errs[k]} onChange={(v) => setVals({ ...vals, [k]: v })} />
        ))}
      </div>
      <FormError text={err} />
      <Button wide onClick={() => void save()}>
        Сохранить
      </Button>
    </Sheet>
  );
}
