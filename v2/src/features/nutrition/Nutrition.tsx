// Питание: дневник по датам и приёмам пищи, порции, КБЖУ (неизвестное ≠ 0), вода, недавние и избранное, повтор,
// свои продукты и рецепты, план питания и список покупок. Всё локально; штрихкод считывается на устройстве (встроенный детектор
// или zxing-wasm). Open Food Facts — только по нажатию «Найти в Open Food Facts», отправляется лишь номер кода.
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp, useList } from "../../app/ctx";
import { newId, type Change } from "../../data/store";
import { baseOptions, foodBaseNow, loadFoodBase, macroText, mineOptions, searchFoods, type FoodBase, type FoodOption } from "../../domain/foodbase";
import { foodTotals, meals, portion, recipePer100, type Macro, type Sum } from "../../domain/nutrition";
import { nutritionTarget } from "../../domain/profile";
import { addDays, longDate, relativeDay, shortDate } from "../../shared/lib/dates";
import { fmt, parseDec } from "../../shared/lib/format";
import { Icon } from "../../shared/ui/icons";
import { Button, Choice, Field, FormError, Sheet } from "../../shared/ui/kit";
import { sameCode, type CodeCheck } from "../../domain/barcode";
import { BarcodeFlow } from "../scan/BarcodeFlow";
import { OFF_ORIGIN, offEnabled, offLookup, type OffProduct } from "../scan/off";

const unitText = (u?: "g" | "ml") => (u === "ml" ? "мл" : "г");

type FoodRec = ReturnType<typeof useList<"food">>[number];

const sumText = (s: Sum, unit: string) => (s.none ? "—" : `${s.partial ? "≥ " : ""}${fmt(s.sum, 1)} ${unit}`);
const stripD = <T extends { id: string; at: number }>(x: T) => {
  const { id: _i, at: _a, ...rest } = x;
  void _i, void _a;
  return rest;
};

export function NutritionTab({ onEnable }: { onEnable: () => void }) {
  const app = useApp();
  const profile = useList("profile")[0];
  const [date, setDateRaw] = useState(app.today);
  // O-10: дата, выбранная стрелками, остаётся; открытый «сегодня» переходит через полночь, но не под открытой формой.
  const [pinned, setPinned] = useState(false);
  const setDate = (d: string) => (setDateRaw(d), setPinned(d !== app.today));
  const foods = useList("food").filter((f) => f.date === date);
  const water = useList("water").filter((w) => w.date === date);
  const [edit, setEdit] = useState<FoodRec>();
  const [repeat, setRepeat] = useState(false);
  useEffect(() => {
    if (!pinned && !edit && !repeat && date !== app.today) setDateRaw(app.today);
  }, [app.today, pinned, edit, repeat, date]);
  if (profile?.answers.nutrition === "off")
    return (
      <div className="page">
        <h1>Питание</h1>
        <p className="muted">Учёт питания выключен в анкете. Его можно включить в любой момент: дневник, вода, рецепты и список покупок.</p>
        <Button wide onClick={onEnable}>
          Включить учёт питания
        </Button>
      </div>
    );
  const t = foodTotals(foods);
  const target = profile ? nutritionTarget(profile.answers) : undefined;
  const ml = water.reduce((n, w) => n + w.ml, 0);
  const addWater = (v: number) => app.save([{ c: "water", id: newId("wa"), d: { date, ml: v } }], `Вода: +${v} мл`);
  return (
    <div className="page">
      <h1>Питание</h1>
      <div className="daynav" role="group" aria-label="Дата">
        <Button variant="ghost" icon="chevronLeft" label="Предыдущий день" onClick={() => setDate(addDays(date, -1))} />
        <p className="daynav__title">{relativeDay(date, app.today) ?? longDate(date)}</p>
        <Button variant="ghost" icon="chevronRight" label="Следующий день" disabled={date >= app.today} onClick={() => setDate(addDays(date, 1))} />
      </div>
      <section className="card" aria-label="Итог дня">
        <p className="num big" data-testid="kcal">
          {sumText(t.kcal, "ккал")}
          {target && <span className="muted"> из {fmt(target.calories)}</span>}
        </p>
        <p className="num muted">
          Б {sumText(t.p, "г")} · Ж {sumText(t.f, "г")} · У {sumText(t.c, "г")}
          {target && profile?.answers.nutrition === "macros" && ` (цель ${target.protein} / ${target.fat} / ${target.carbs} г)`}
        </p>
        {(t.kcal.partial || t.p.partial) && <p className="note">У части записей значения неизвестны — итог не меньше показанного.</p>}
      </section>
      {meals.map((m, i) => {
        const list = foods.filter((f) => f.meal === i);
        return (
          <section key={m} aria-label={m} className="meal">
            <div className="page__head">
              <p className="label">{m}</p>
              <Button variant="ghost" icon="plus" label={`Добавить: ${m}`} onClick={() => app.go({ k: "food", date: `${date}|${i}` })} />
            </div>
            {list.length > 0 && (
              <ul className="list">
                {list.map((f) => (
                  <li key={f.id}>
                    <button type="button" className="row" onClick={() => setEdit(f)}>
                      <span className="row__main">
                        <span className="row__title">{f.name}</span>
                        <span className="row__sub num">
                          {f.grams ? `${fmt(f.grams)} ${unitText(f.unit)} · ` : ""}
                          {macroText(f)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      <section className="card" aria-label="Вода">
        <p className="label">Вода</p>
        <p className="num big" data-testid="water">
          {fmt(ml)} мл
        </p>
        <div className="chips">
          {[250, 500].map((v) => (
            <button key={v} type="button" className="chip" onClick={() => void addWater(v)}>
              +{v} мл
            </button>
          ))}
          {water.length > 0 && (
            <button type="button" className="chip" onClick={() => void app.save([{ c: "water", id: water.sort((a, b) => b.at - a.at)[0].id, d: null }], "Последняя запись воды отменена")}>
              Отменить последнюю
            </button>
          )}
        </div>
      </section>
      <div className="grid2">
        <Button variant="secondary" icon="undo" onClick={() => setRepeat(true)}>
          Повторить день
        </Button>
        <Button variant="secondary" icon="book" onClick={() => app.go({ k: "recipes" })}>
          Рецепты
        </Button>
        <Button variant="secondary" icon="calendar" onClick={() => app.go({ k: "mealplan" })}>
          План питания
        </Button>
        <Button variant="secondary" icon="list" onClick={() => app.go({ k: "shopping" })}>
          Покупки
        </Button>
      </div>
      {edit && <EditFoodSheet f={edit} onClose={() => setEdit(undefined)} />}
      {repeat && <RepeatSheet date={date} onClose={() => setRepeat(false)} />}
    </div>
  );
}

function EditFoodSheet({ f, onClose }: { f: FoodRec; onClose: () => void }) {
  const app = useApp();
  const [grams, setGrams] = useState(f.grams ? String(f.grams).replace(".", ",") : "");
  const [err, setErr] = useState("");
  const [confirm, setConfirm] = useState(false);
  const save = async () => {
    const r = parseDec(grams, 0.1, 10000, unitText(f.unit));
    if (r.error || r.value === undefined) return setErr(r.error ?? (f.unit === "ml" ? "Укажите объём порции" : "Укажите вес порции"));
    // Пересчёт пропорционально: исходные значения порции → новые; неизвестное остаётся неизвестным.
    const k = f.grams ? r.value / f.grams : 1;
    const sc = (v?: number) => (v === undefined ? undefined : Math.round(v * k * 10) / 10);
    const e = await app.save([{ c: "food", id: f.id, d: { ...stripD(f), grams: r.value, kcal: sc(f.kcal), p: sc(f.p), f: sc(f.f), c: sc(f.c) } }], "Порция изменена");
    if (e) setErr(e);
    else onClose();
  };
  return (
    <Sheet title={f.name} onClose={onClose}>
      {f.grams ? <Field label="Порция" unit={unitText(f.unit)} inputMode="decimal" value={grams} onChange={setGrams} /> : <p className="muted">Вес порции не указан — значения записаны как есть.</p>}
      <p className="num muted">{macroText(f)}</p>
      <FormError text={err} />
      {f.grams && (
        <Button wide onClick={() => void save()}>
          Сохранить
        </Button>
      )}
      {!confirm ? (
        <Button wide variant="ghost" icon="trash" onClick={() => setConfirm(true)}>
          Удалить запись
        </Button>
      ) : (
        <Button wide variant="danger" onClick={() => void app.save([{ c: "food", id: f.id, d: null }], "Запись удалена", { undo: [{ c: "food", id: f.id, d: stripD(f) }], undoText: "Запись возвращена" }).then((e) => (e ? setErr(e) : onClose()))}>
          Удалить
        </Button>
      )}
    </Sheet>
  );
}

/** Повтор: копирует записи выбранного дня (или одного приёма пищи) в текущий день. Новые id — повторное нажатие добавит ещё раз, поэтому кнопка блокируется. */
function RepeatSheet({ date, onClose }: { date: string; onClose: () => void }) {
  const app = useApp();
  const all = useList("food");
  const days = [...new Set(all.filter((f) => f.date < date).map((f) => f.date))].sort().reverse().slice(0, 14);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const copy = async (from: string, meal?: number) => {
    setBusy(true);
    const list = all.filter((f) => f.date === from && (meal === undefined || f.meal === meal));
    const e = await app.save(list.map((f) => ({ c: "food", id: newId("f"), d: { ...stripD(f), date } }) as Change), `Добавлено записей: ${list.length}`);
    if (e) (setErr(e), setBusy(false));
    else onClose();
  };
  return (
    <Sheet title="Повторить" onClose={onClose}>
      {days.length === 0 && <p className="muted">Раньше этой даты записей питания нет.</p>}
      <ul className="list">
        {days.map((d) => {
          const list = all.filter((f) => f.date === d);
          return (
            <li key={d} className="repeat">
              <button type="button" className="row" disabled={busy} onClick={() => void copy(d)}>
                <span className="row__main">
                  <span className="row__title">{shortDate(d)} — весь день</span>
                  <span className="row__sub">{list.map((f) => f.name).join(", ").slice(0, 90)}</span>
                </span>
              </button>
              <div className="chips">
                {meals.map((m, i) =>
                  list.some((f) => f.meal === i) ? (
                    <button key={m} type="button" className="chip" disabled={busy} onClick={() => void copy(d, i)}>
                      {m}
                    </button>
                  ) : null,
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <FormError text={err} />
    </Sheet>
  );
}

/** Поиск и выбор продукта (дневник, рецепт, план). */
/** Справочная база: загружена, грузится или недоступна (нет сети до первого кэширования). */
function useFoodBase() {
  const [base, setBase] = useState<FoodBase | undefined>(foodBaseNow);
  const [failed, setFailed] = useState(false);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (base) return;
    let live = true;
    loadFoodBase().then(
      (b) => live && setBase(b),
      () => live && setFailed(true),
    );
    return () => void (live = false);
  }, [base, n]);
  return { base, failed: failed && !base, retry: () => (setFailed(false), setN((x) => x + 1)) };
}

function useFoodOptions() {
  const cfood = useList("cfood");
  const recipes = useList("recipe");
  const fb = useFoodBase();
  const base = useMemo(() => baseOptions(fb.base), [fb.base]);
  return { all: useMemo(() => [...mineOptions(cfood, recipes), ...base], [cfood, recipes, base]), fb };
}

function FoodPicker({ onPick, onManual, showRecent = true }: { onPick: (o: FoodOption) => void; onManual?: (barcode?: string) => void; showRecent?: boolean }) {
  const { all, fb } = useFoodOptions();
  const foods = useList("food");
  const favs = useList("fav");
  const cfood = useList("cfood");
  const app = useApp();
  const [q, setQ] = useState("");
  const [scan, setScan] = useState<"open" | Extract<CodeCheck, { ok: true }>>();
  const byRef = useMemo(() => new Map(all.map((o) => [o.ref, o])), [all]);
  const favSet = new Set(favs.map((f) => f.ref));
  const recent = useMemo(() => {
    const seen = new Set<string>();
    return foods
      .sort((a, b) => b.at - a.at)
      .filter((f) => f.ref && byRef.has(f.ref) && !seen.has(f.ref) && seen.add(f.ref))
      .slice(0, 8)
      .map((f) => byRef.get(f.ref!)!);
  }, [foods, byRef]);
  const list = q ? searchFoods(q, all) : [...favs.map((f) => byRef.get(f.ref)).filter((x): x is FoodOption => !!x), ...recent.filter((r) => !favSet.has(r.ref))];
  const toggleFav = (ref: string) => {
    const f = favs.find((x) => x.ref === ref);
    void app.save([f ? { c: "fav", id: f.id, d: null } : { c: "fav", id: newId("fv"), d: { ref } }]);
  };
  // Код → сначала свои продукты (работает без сети), затем экран неизвестного кода.
  const onCode = (c: Extract<CodeCheck, { ok: true }>) => {
    const mine = cfood.find((x) => sameCode(x.barcode, c.code));
    const o = mine && byRef.get(`cf:${mine.id}`);
    if (o) return (setScan(undefined), onPick(o));
    setScan(c);
  };
  if (scan === "open") return <BarcodeFlow onCode={onCode} onCancel={() => setScan(undefined)} />;
  if (scan) return <UnknownCode code={scan} onPick={(o) => (setScan(undefined), onPick(o))} onManual={() => (setScan(undefined), onManual?.(scan.code))} onCancel={() => setScan(undefined)} />;
  return (
    <>
      <div className="search">
        <Icon name="list" size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Продукт, блюдо или рецепт" aria-label="Поиск продукта" />
      </div>
      {!q && showRecent && list.length > 0 && <p className="label">Избранное и недавние</p>}
      <ul className="list">
        {list.map((o) => (
          <li key={o.ref} className="food-opt">
            <button type="button" className="row" onClick={() => onPick(o)}>
              <span className="row__main">
                <span className="row__title">
                  {o.name}
                  {o.origin !== "base" && <span className="tag">{o.origin === "recipe" ? "рецепт" : "мой"}</span>}
                </span>
                <span className="row__sub num">
                  на 100 {unitText(o.unit)}: {macroText(o.per100)}
                </span>
              </span>
            </button>
            <button type="button" className={`icon-btn${favSet.has(o.ref) ? " is-on" : ""}`} aria-pressed={favSet.has(o.ref)} aria-label={`Избранное: ${o.name}`} onClick={() => toggleFav(o.ref)}>
              <Icon name="sparkle" size={18} />
            </button>
          </li>
        ))}
      </ul>
      {q && !fb.base && !fb.failed && <p className="muted">Загружаем справочник продуктов…</p>}
      {fb.failed && (
        <p className="note">
          Справочник продуктов не загрузился — нужна сеть при первом открытии. Свои продукты и рецепты ищутся.{" "}
          <button type="button" className="link" onClick={fb.retry}>
            Повторить
          </button>
        </p>
      )}
      {q && fb.base && list.length === 0 && <p className="muted">Ничего не нашли. Добавьте продукт вручную — с этикетки.</p>}
      {onManual && (
        <div className="grid2">
          <Button variant="secondary" icon="plus" onClick={() => onManual()}>
            Ввести вручную
          </Button>
          <Button variant="secondary" icon="target" onClick={() => setScan("open")}>
            Штрихкод
          </Button>
        </div>
      )}
      <p className="muted small">
        Справочник: {fb.base ? `${fb.base.source}, ${fb.base.license}` : "USDA FoodData Central, CC0"}. Значения на 100 г из источника без изменений; прочерк — значение неизвестно.
      </p>
    </>
  );
}

/** Код не найден среди своих продуктов: Open Food Facts по нажатию или своя карточка с этикетки. */
function UnknownCode({ code, onPick, onManual, onCancel }: { code: Extract<CodeCheck, { ok: true }>; onPick: (o: FoodOption) => void; onManual: () => void; onCancel: () => void }) {
  const app = useApp();
  const [state, setState] = useState<{ k: "idle" } | { k: "busy" } | { k: "found"; p: OffProduct } | { k: "none" } | { k: "error"; m: string }>({ k: "idle" });
  const [err, setErr] = useState("");
  const ask = async () => {
    setState({ k: "busy" });
    const r = await offLookup(code.code);
    setState(r.kind === "found" ? { k: "found", p: r.product } : r.kind === "notfound" ? { k: "none" } : { k: "error", m: r.message });
  };
  const keep = async (p: OffProduct) => {
    const id = newId("cf");
    const d = { name: p.name || `Товар ${code.code}`, per100: p.per100, barcode: code.code, unit: p.unit, src: "off" as const, brand: p.brand, serving: p.serving };
    const e = await app.save([{ c: "cfood", id, d }], "Продукт сохранён в ваши");
    if (e) return setErr(e);
    onPick({ ref: `cf:${id}`, name: d.name, per100: d.per100, origin: "mine", unit: d.unit, serving: d.serving, barcode: d.barcode, src: "off" });
  };
  return (
    <section className="scan" aria-label="Неизвестный штрихкод">
      <p className="num">
        Штрихкод <b>{code.code}</b> ({code.format}) — среди ваших продуктов его нет.
      </p>
      {state.k === "found" ? (
        <div className="card off-card" aria-label="Карточка Open Food Facts">
          <p className="label">Open Food Facts</p>
          <h2>{state.p.name || "Без названия"}</h2>
          {state.p.brand && <p className="muted">{state.p.brand}</p>}
          <p className="num">
            на 100 {unitText(state.p.unit)}: {macroText(state.p.per100)}
          </p>
          {state.p.serving && <p className="muted num">Порция по данным товара: {fmt(state.p.serving)} {unitText(state.p.unit)}</p>}
          {state.p.missing.length > 0 && <p className="note">Нет данных: {state.p.missing.join(", ")}. Эти значения не будут считаться нулём.</p>}
          <p className="muted small">
            Данные: <a href={`${OFF_ORIGIN}/product/${code.code}`} target="_blank" rel="noreferrer noopener">Open Food Facts</a>, лицензия ODbL. Заполняются добровольцами — сверьте с этикеткой.
          </p>
          <FormError text={err} />
          <Button wide icon="check" onClick={() => void keep(state.p)}>
            Сохранить в мои продукты
          </Button>
        </div>
      ) : (
        <>
          {state.k === "none" && <p className="note">В Open Food Facts этого товара нет. Создайте свою карточку с этикетки — она будет находиться по этому коду.</p>}
          {state.k === "error" && <p className="error-text" role="alert">{state.m}</p>}
          {offEnabled && state.k !== "none" && (
            <Button wide variant="secondary" disabled={state.k === "busy"} onClick={() => void ask()}>
              {state.k === "busy" ? "Ищем в Open Food Facts…" : state.k === "error" ? "Повторить поиск в Open Food Facts" : "Найти в Open Food Facts"}
            </Button>
          )}
          {offEnabled && state.k === "idle" && <p className="muted small">Отправится только номер штрихкода — без фото, профиля и дневника.</p>}
        </>
      )}
      <Button wide variant={state.k === "found" ? "ghost" : "primary"} icon="plus" onClick={onManual}>
        Создать свою карточку
      </Button>
      <Button wide variant="ghost" onClick={onCancel}>
        Отмена
      </Button>
    </section>
  );
}

const macroFields = [
  ["kcal", "Калории", "ккал", 950],
  ["p", "Белки", "г", 100],
  ["f", "Жиры", "г", 100],
  ["c", "Углеводы", "г", 100],
] as const;

/** Свой продукт с этикетки: значения на 100 г, пустое поле = неизвестно. */
function ManualFood({ barcode, onDone }: { barcode?: string; onDone: (o: FoodOption) => void }) {
  const app = useApp();
  const [name, setName] = useState("");
  const [unit, setUnit] = useState<"g" | "ml">("g");
  const [vals, setVals] = useState<Record<string, string>>({});
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  const save = async () => {
    const e: Record<string, string> = {};
    const per100: Macro = {};
    if (!name.trim()) e.name = "Название обязательно";
    for (const [k, , unit, max] of macroFields) {
      if (!vals[k]?.trim()) continue;
      const r = parseDec(vals[k], 0, max, unit);
      if (r.error) e[k] = r.error;
      else per100[k] = r.value;
    }
    setErrs(e);
    if (Object.keys(e).length) return;
    const id = newId("cf");
    const er = await app.save([{ c: "cfood", id, d: { name: name.trim(), per100, barcode, unit: unit === "ml" ? "ml" : undefined, src: "label" } }], "Продукт сохранён");
    if (er) return setErr(er);
    onDone({ ref: `cf:${id}`, name: name.trim(), per100, origin: "mine", unit, barcode, src: "label" });
  };
  return (
    <>
      {barcode && <p className="note num">Штрихкод {barcode} пока не в ваших продуктах — внесите значения с этикетки один раз.</p>}
      <Field label="Название" value={name} onChange={setName} error={errs.name} />
      <div className="chips" role="radiogroup" aria-label="Значения указаны на">
        <Choice compact selected={unit === "g"} onToggle={() => setUnit("g")} title="на 100 г" />
        <Choice compact selected={unit === "ml"} onToggle={() => setUnit("ml")} title="на 100 мл" />
      </div>
      <p className="muted">Значения на 100 {unitText(unit)}, как на этикетке. Оставьте поле пустым, если значения нет — оно не будет считаться нулём.</p>
      <div className="grid2">
        {macroFields.map(([k, t, unit]) => (
          <Field key={k} label={t} unit={unit} inputMode="decimal" maxLength={6} value={vals[k] ?? ""} error={errs[k]} onChange={(v) => setVals({ ...vals, [k]: v })} />
        ))}
      </div>
      <FormError text={err} />
      <Button wide onClick={() => void save()}>
        Сохранить продукт
      </Button>
    </>
  );
}

function PortionForm({ o, cta, onSave, gramsOnly }: { o: FoodOption; cta: string; onSave: (grams: number, m: Macro) => Promise<string | undefined>; gramsOnly?: boolean }) {
  const [grams, setGrams] = useState(o.serving ? String(o.serving).replace(".", ",") : "100");
  const u = unitText(o.unit);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  if (gramsOnly && o.unit === "ml")
    return (
      <>
        <h2>{o.name}</h2>
        <p className="note">Значения этого продукта указаны на 100 мл. Рецепт считается на 100 г готового веса, а объём в массу без плотности не пересчитывается — добавьте продукт в дневник напрямую.</p>
      </>
    );
  const r = parseDec(grams, 0.1, 10000, u);
  const m = r.value ? portion(o.per100, r.value) : undefined;
  return (
    <>
      <h2>{o.name}</h2>
      {o.partial && <p className="note">В рецепте есть ингредиенты с неизвестными значениями — эти поля не посчитаны.</p>}
      <Field label="Порция" unit={u} inputMode="decimal" maxLength={6} value={grams} onChange={(v) => (setGrams(v), setErr(""))} error={grams && r.error ? r.error : undefined} autoFocus />
      <div className="chips">
        {o.serving && (
          <button type="button" className="chip" onClick={() => setGrams(String(o.serving).replace(".", ","))}>
            Порция {fmt(o.serving)} {u}
          </button>
        )}
        {[50, 100, 150, 200, 250].map((g) => (
          <button key={g} type="button" className="chip" onClick={() => setGrams(String(g))}>
            {g} {u}
          </button>
        ))}
      </div>
      {m && <p className="num">{macroText(m)}</p>}
      <FormError text={err} />
      <Button
        wide
        icon="check"
        disabled={busy}
        onClick={async () => {
          if (!r.value) return setErr(r.error ?? "Укажите порцию");
          setBusy(true);
          const e = await onSave(r.value, portion(o.per100, r.value));
          setBusy(false);
          if (e) setErr(e);
        }}
      >
        {cta}
      </Button>
    </>
  );
}

/** Экран добавления в дневник. date приходит как "YYYY-MM-DD|meal". */
export function FoodScreen({ date: param }: { date?: string }) {
  const app = useApp();
  const [d, m] = (param ?? "").split("|");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(d ?? "") ? d : app.today;
  const [meal, setMeal] = useState(m !== undefined && /^[0-3]$/.test(m) ? Number(m) : defaultMeal());
  const [picked, setPicked] = useState<FoodOption>();
  const [manual, setManual] = useState<{ barcode?: string }>();
  const pendingId = useRef(newId("f"));
  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={picked || manual ? () => (setPicked(undefined), setManual(undefined)) : app.back} />
        <h1>{shortDate(date)}</h1>
        <span />
      </header>
      <div className="chips" role="radiogroup" aria-label="Приём пищи">
        {meals.map((t, i) => (
          <Choice key={t} compact selected={meal === i} onToggle={() => setMeal(i)} title={t} />
        ))}
      </div>
      {picked ? (
        <PortionForm
          o={picked}
          cta={`Добавить в «${meals[meal]}»`}
          onSave={async (grams, mm) => {
            const e = await app.save([{ c: "food", id: pendingId.current, d: { date, meal, name: picked.name.slice(0, 80), grams, ...mm, ref: picked.ref, ...(picked.unit === "ml" ? { unit: "ml" as const } : {}) } }], `${picked.name}: добавлено`);
            if (!e) app.back();
            return e;
          }}
        />
      ) : manual ? (
        <ManualFood barcode={manual.barcode} onDone={(o) => (setManual(undefined), setPicked(o))} />
      ) : (
        <FoodPicker onPick={setPicked} onManual={(barcode) => setManual({ barcode })} />
      )}
    </div>
  );
}

function defaultMeal() {
  const h = new Date().getHours();
  return h < 11 ? 0 : h < 16 ? 1 : h < 21 ? 2 : 3;
}

export function Recipes() {
  const app = useApp();
  const recipes = useList("recipe").sort((a, b) => a.name.localeCompare(b.name, "ru"));
  const cfood = useList("cfood").sort((a, b) => a.name.localeCompare(b.name, "ru"));
  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={app.back} />
        <h1>Рецепты и мои продукты</h1>
        <span />
      </header>
      <p className="label">Рецепты</p>
      {recipes.length ? (
        <ul className="list">
          {recipes.map((r) => {
            const per = recipePer100(r.items, r.yield);
            return (
              <li key={r.id}>
                <button type="button" className="row" onClick={() => app.go({ k: "recipe", id: r.id })}>
                  <span className="row__main">
                    <span className="row__title">{r.name}</span>
                    <span className="row__sub num">на 100 г: {macroText(per)}</span>
                  </span>
                  <Icon name="chevronRight" size={20} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted">Рецептов пока нет. Соберите блюдо из продуктов — РОСТ посчитает значения на 100 г готового веса.</p>
      )}
      <Button variant="secondary" icon="plus" onClick={() => app.go({ k: "recipe" })}>
        Новый рецепт
      </Button>
      <p className="label">Мои продукты</p>
      {cfood.length ? (
        <ul className="list">
          {cfood.map((c) => (
            <li key={c.id} className="row row--static">
              <span className="row__main">
                <span className="row__title">{c.name}</span>
                <span className="row__sub num">
                  на 100 г: {macroText(c.per100)}
                  {c.barcode ? ` · ${c.barcode}` : ""}
                </span>
              </span>
              <Button variant="ghost" icon="trash" label={`Удалить ${c.name}`} onClick={() => void app.save([{ c: "cfood", id: c.id, d: null }], "Продукт удалён")} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Свои продукты появляются при ручном вводе в дневнике.</p>
      )}
    </div>
  );
}

type Ingredient = { name: string; ref?: string; grams: number } & Macro;

export function RecipeEditor({ id }: { id?: string }) {
  const app = useApp();
  const cur = id ? app.store.get("recipe", id) : undefined;
  const [name, setName] = useState(cur?.name ?? "");
  const [items, setItems] = useState<Ingredient[]>(cur?.items ?? []);
  const [yieldText, setYield] = useState(cur ? String(cur.yield) : "");
  const [adding, setAdding] = useState<FoodOption | "pick">();
  const [err, setErr] = useState("");
  const total = items.reduce((n, i) => n + i.grams, 0);
  const yr = yieldText ? parseDec(yieldText, 1, 50000, "г") : { value: total || undefined };
  const per = items.length && yr.value ? recipePer100(items, yr.value) : undefined;
  const save = async () => {
    if (!name.trim()) return setErr("Укажите название");
    if (!items.length) return setErr("Добавьте хотя бы один ингредиент");
    if (!yr.value) return setErr("error" in yr && yr.error ? yr.error : "Укажите вес готового блюда");
    const e = await app.save([{ c: "recipe", id: id ?? newId("rc"), d: { name: name.trim(), items, yield: yr.value } }], "Рецепт сохранён");
    if (e) setErr(e);
    else app.back();
  };
  if (adding)
    return (
      <div className="page">
        <header className="page__head">
          <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={() => setAdding(adding === "pick" ? undefined : "pick")} />
          <h1>Ингредиент</h1>
          <span />
        </header>
        {adding === "pick" ? (
          <FoodPicker onPick={setAdding} showRecent />
        ) : (
          <PortionForm
            o={adding}
            gramsOnly
            cta="Добавить в рецепт"
            onSave={async (grams, m) => {
              setItems([...items, { name: adding.name.slice(0, 80), ref: adding.ref, grams, ...m }]);
              setAdding(undefined);
              return undefined;
            }}
          />
        )}
      </div>
    );
  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={app.back} />
        <h1>{cur ? "Рецепт" : "Новый рецепт"}</h1>
        <span />
      </header>
      <Field label="Название" value={name} onChange={setName} />
      <p className="label">Ингредиенты</p>
      <ul className="list">
        {items.map((it, i) => (
          <li key={i} className="row row--static">
            <span className="row__main">
              <span className="row__title">{it.name}</span>
              <span className="row__sub num">
                {fmt(it.grams)} г · {macroText(it)}
              </span>
            </span>
            <Button variant="ghost" icon="trash" label={`Убрать ${it.name}`} onClick={() => setItems(items.filter((_, j) => j !== i))} />
          </li>
        ))}
      </ul>
      <Button variant="secondary" icon="plus" onClick={() => setAdding("pick")}>
        Добавить ингредиент
      </Button>
      <Field label="Вес готового блюда" unit="г" inputMode="decimal" value={yieldText} placeholder={total ? fmt(total) : ""} hint="Если пусто — сумма ингредиентов (без уварки)." onChange={setYield} error={"error" in yr ? yr.error : undefined} />
      {per && <p className="num">На 100 г: {macroText(per)}</p>}
      {per?.partial && <p className="note">У части ингредиентов значения неизвестны — эти поля рецепта не посчитаны.</p>}
      <FormError text={err} />
      <Button wide icon="check" onClick={() => void save()}>
        Сохранить
      </Button>
      {cur && (
        <Button wide variant="ghost" icon="trash" onClick={() => void app.save([{ c: "recipe", id: cur.id, d: null }], "Рецепт удалён").then((e) => !e && app.back())}>
          Удалить рецепт
        </Button>
      )}
    </div>
  );
}

export function Shopping() {
  const app = useApp();
  const list = useList("shop").sort((a, b) => +a.done - +b.done || a.at - b.at);
  const plan = useList("mealplan").filter((p) => p.date >= app.today && p.date <= addDays(app.today, 6));
  const recipes = useList("recipe");
  const [text, setText] = useState("");
  const add = async (names: { name: string; qty?: string }[]) => {
    const have = new Set(list.filter((x) => !x.done).map((x) => x.name.toLowerCase()));
    const fresh = names.filter((n) => !have.has(n.name.toLowerCase()));
    if (!fresh.length) return app.toast("Всё уже в списке");
    return app.save(fresh.map((n) => ({ c: "shop", id: newId("sh"), d: { name: n.name.slice(0, 80), qty: n.qty, done: false } }) as Change), `В списке: +${fresh.length}`);
  };
  const fromPlan = () => {
    const sum = new Map<string, number>();
    for (const p of plan) {
      const r = p.ref?.startsWith("rc:") ? recipes.find((x) => x.id === p.ref!.slice(3)) : undefined;
      if (r) {
        const k = (p.grams ?? r.yield) / r.yield;
        for (const it of r.items) sum.set(it.name, (sum.get(it.name) ?? 0) + it.grams * k);
      } else sum.set(p.name, (sum.get(p.name) ?? 0) + (p.grams ?? 0));
    }
    return add([...sum].map(([name, g]) => ({ name, qty: g ? `${Math.round(g)} г` : undefined })));
  };
  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={app.back} />
        <h1>Покупки</h1>
        <span />
      </header>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          void add([{ name: text.trim() }]).then(() => setText(""));
        }}
      >
        <input value={text} maxLength={80} onChange={(e) => setText(e.target.value)} placeholder="Что купить" aria-label="Что купить" />
        <Button type="submit" icon="plus" label="Добавить" />
      </form>
      {plan.length > 0 && (
        <Button variant="secondary" icon="calendar" onClick={() => void fromPlan()}>
          Добавить из плана на неделю
        </Button>
      )}
      {list.length ? (
        <ul className="list" aria-label="Список покупок">
          {list.map((s) => (
            <li key={s.id} className={`shop${s.done ? " is-done" : ""}`}>
              <label>
                <input type="checkbox" checked={s.done} onChange={() => void app.save([{ c: "shop", id: s.id, d: { ...stripD(s), done: !s.done } }])} />
                <span>
                  {s.name}
                  {s.qty && <small className="muted"> · {s.qty}</small>}
                </span>
              </label>
              <Button variant="ghost" icon="close" label={`Удалить ${s.name}`} onClick={() => void app.save([{ c: "shop", id: s.id, d: null }])} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Список пуст.</p>
      )}
      {list.some((s) => s.done) && (
        <Button variant="ghost" onClick={() => void app.save(list.filter((s) => s.done).map((s) => ({ c: "shop", id: s.id, d: null }) as Change), "Купленное убрано")}>
          Убрать купленное
        </Button>
      )}
    </div>
  );
}

export function MealPlan() {
  const app = useApp();
  const plan = useList("mealplan");
  const [day, setDay] = useState(app.today);
  const [adding, setAdding] = useState<{ meal: number; o?: FoodOption }>();
  const days = Array.from({ length: 7 }, (_, i) => addDays(app.today, i));
  // После полуночи прошедший день выпадает из недели плана — выбор переходит на сегодня.
  useEffect(() => {
    if (day < app.today && !adding) setDay(app.today);
  }, [app.today, day, adding]);
  const list = plan.filter((p) => p.date === day);
  const { all: opts } = useFoodOptions();
  const food = useList("food");
  const toDiary = async (p: (typeof plan)[number]) => {
    let o = opts.find((x) => x.ref === p.ref);
    // Справочник ещё не загружен — дождаться, а не записать продукт без значений.
    if (!o && p.ref?.startsWith("usda:")) {
      try {
        o = baseOptions(await loadFoodBase()).find((x) => x.ref === p.ref);
      } catch {
        app.toast("Справочник продуктов не загрузился — нужна сеть. Запись не сделана.", true);
        return "base";
      }
    }
    const m = o && p.grams ? portion(o.per100, p.grams) : {};
    return app.save([{ c: "food", id: `fp${p.id}`.slice(0, 64), d: { date: p.date, meal: p.meal, name: p.name, grams: p.grams, ...m, ref: p.ref } }], `${p.name}: в дневнике`);
  };
  if (adding)
    return (
      <div className="page">
        <header className="page__head">
          <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={() => setAdding(adding.o ? { meal: adding.meal } : undefined)} />
          <h1>
            {meals[adding.meal]}, {shortDate(day)}
          </h1>
          <span />
        </header>
        {adding.o ? (
          <PortionForm
            o={adding.o}
            cta="В план"
            onSave={async (grams) => {
              const e = await app.save([{ c: "mealplan", id: newId("mp"), d: { date: day, meal: adding.meal, name: adding.o!.name.slice(0, 80), ref: adding.o!.ref, grams } }], "Добавлено в план");
              if (!e) setAdding(undefined);
              return e;
            }}
          />
        ) : (
          <FoodPicker onPick={(o) => setAdding({ meal: adding.meal, o })} />
        )}
      </div>
    );
  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={app.back} />
        <h1>План питания</h1>
        <span />
      </header>
      <div className="chips" role="radiogroup" aria-label="День">
        {days.map((d) => (
          <Choice key={d} compact selected={day === d} onToggle={() => setDay(d)} title={relativeDay(d, app.today) ?? shortDate(d)} />
        ))}
      </div>
      {meals.map((m, i) => (
        <section key={m} aria-label={m}>
          <div className="page__head">
            <p className="label">{m}</p>
            <Button variant="ghost" icon="plus" label={`Запланировать: ${m}`} onClick={() => setAdding({ meal: i })} />
          </div>
          <ul className="list">
            {list
              .filter((p) => p.meal === i)
              .map((p) => {
                const inDiary = food.some((f) => f.id === `fp${p.id}`.slice(0, 64));
                return (
                  <li key={p.id} className="row row--static">
                    <span className="row__main">
                      <span className="row__title">{p.name}</span>
                      <span className="row__sub num">{p.grams ? `${fmt(p.grams)} г` : ""}</span>
                    </span>
                    {day <= app.today && (
                      <Button variant="ghost" icon="check" disabled={inDiary} label={inDiary ? "Уже в дневнике" : `В дневник: ${p.name}`} onClick={() => void toDiary(p)} />
                    )}
                    <Button variant="ghost" icon="trash" label={`Убрать ${p.name}`} onClick={() => void app.save([{ c: "mealplan", id: p.id, d: null }])} />
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
    </div>
  );
}
