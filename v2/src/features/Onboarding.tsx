// Экраны 3–13: знакомство, анкета и сводка.
// Подтверждённые ответы (draft.answers) меняются только кнопками «Далее» / «Готово» после проверки шага.
// Черновой ввод текущего шага (pending, texts) живёт отдельно: «Пропустить» и «Назад» его отбрасывают.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  activities,
  answersErrors,
  formatNum,
  goals,
  levels,
  limits,
  needsEquipment,
  nutritionModes,
  nutritionTarget,
  parseNumber,
  places,
  plural,
  programChoices,
  relevantEquipment,
  steps,
  stepSummary,
  weekDays,
  type Answers,
  type StepId,
} from "../domain/profile";
import { telegram } from "../shared/telegram/telegram";
import { Icon } from "../shared/ui/icons";
import { Avatar, Button, Choice, Field, FormError } from "../shared/ui/kit";

export type Pos = "intro" | StepId | "summary";
export type Draft = { step: Pos; name: string; answers: Answers };

type Texts = { age: string; height: string; weight: string; targetWeight: string };
type Errors = Partial<Record<keyof Texts | "goal" | "goalOther" | "days", string>>;
const textsOf = (a: Answers): Texts => ({
  age: a.age === undefined ? "" : String(a.age),
  height: a.height === undefined ? "" : formatNum(a.height),
  weight: a.weight === undefined ? "" : formatNum(a.weight),
  targetWeight: a.targetWeight === undefined ? "" : formatNum(a.targetWeight),
});
const order: Pos[] = ["intro", ...steps.map((s) => s.id), "summary"];
const wantsTarget = (a: Answers) => a.goal === "lose" || a.goal === "muscle";

/** Проверка шага: возвращает ошибки у полей или подтверждаемую часть ответов. */
function checkStep(step: StepId, p: Answers, t: Texts): { errors: Errors; patch?: Partial<Answers> } {
  const errors: Errors = {};
  if (step === "goal") {
    if (!p.goal) errors.goal = "Выберите цель";
    if (p.goal === "other" && !p.goalOther?.trim()) errors.goalOther = "Опишите цель в нескольких словах";
    return Object.keys(errors).length ? { errors } : { errors, patch: { goal: p.goal, goalOther: p.goal === "other" ? p.goalOther!.trim() : undefined } };
  }
  if (step === "body") {
    const age = parseNumber(t.age, "int", limits.age.min, limits.age.max, "лет");
    const height = parseNumber(t.height, "decimal", limits.height.min, limits.height.max, "см");
    const weight = parseNumber(t.weight, "decimal", limits.weight.min, limits.weight.max, "кг");
    const target = wantsTarget(p) ? parseNumber(t.targetWeight, "decimal", limits.weight.min, limits.weight.max, "кг") : {};
    if (age.error) errors.age = age.error;
    if (height.error) errors.height = height.error;
    if (weight.error) errors.weight = weight.error;
    if (target.error) errors.targetWeight = target.error;
    return Object.keys(errors).length ? { errors } : { errors, patch: { sex: p.sex, age: age.value, height: height.value, weight: weight.value, targetWeight: target.value } };
  }
  if (step === "level") return { errors, patch: { level: p.level, activities: p.activities } };
  if (step === "place") return { errors, patch: { places: p.places, equipment: p.equipment } };
  if (step === "schedule") {
    if (p.scheduleMode === "days" && !p.days.length) errors.days = "Отметьте хотя бы один день или выберите свободный график";
    return Object.keys(errors).length ? { errors } : { errors, patch: { scheduleMode: p.scheduleMode, days: p.scheduleMode === "days" ? p.days : [], duration: p.duration } };
  }
  if (step === "nutrition") return { errors, patch: { nutrition: p.nutrition } };
  return { errors, patch: { program: p.program } };
}

/** Зависимые ответы пересматриваются при подтверждении, чтобы в сводке не оставалось скрытого выбора. */
export function reconcile(a: Answers): Answers {
  const next = { ...a };
  if (!wantsTarget(next)) next.targetWeight = undefined;
  if (next.activities.length && !needsEquipment(next.activities)) next.equipment = [];
  const allowed = new Set(relevantEquipment(next.places).map((e) => e.id));
  next.equipment = next.equipment.filter((e) => allowed.has(e));
  return next;
}

export function Onboarding({
  initial,
  single,
  tgName,
  tgPhoto,
  onExit,
  onPersist,
  onDone,
}: {
  initial: Draft;
  /** Правка одного раздела из профиля: «Назад» — отмена, «Готово» — сохранить и вернуться. */
  single?: Pos;
  tgName?: string;
  tgPhoto?: string;
  onExit: () => void;
  onPersist: (d: Draft) => Promise<string | undefined>;
  onDone: (name: string, answers: Answers) => Promise<string | undefined>;
}) {
  const [draft, setDraft] = useState<Draft>(() => (single ? { ...initial, step: single } : initial));
  const [pending, setPending] = useState<Answers>(initial.answers);
  const [texts, setTexts] = useState<Texts>(() => textsOf(initial.answers));
  const [pendingName, setPendingName] = useState(initial.name);
  const [errors, setErrors] = useState<Errors>({});
  const [editing, setEditing] = useState<Pos>();
  const [saveError, setSaveError] = useState("");
  const [allActs, setAllActs] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const busy = useRef(false);

  /** Переход на позицию: черновой ввод сбрасывается к подтверждённым ответам. */
  const goTo = useCallback(
    (d: Draft, persist: boolean) => {
      setDraft(d);
      setPending(d.answers);
      setTexts(textsOf(d.answers));
      setPendingName(d.name);
      setErrors({});
      setAllActs(false);
      setSaveError("");
      if (persist && !single) void onPersist(d).then((err) => err && setSaveError(err));
      requestAnimationFrame(() => {
        window.scrollTo(0, 0);
        top.current?.focus({ preventScroll: true });
      });
    },
    [onPersist, single],
  );

  const idx = order.indexOf(draft.step);
  const back = useCallback(() => {
    if (single) return onExit();
    if (editing) {
      setEditing(undefined);
      return goTo({ ...draft, step: "summary" }, false);
    }
    if (idx <= 0) return onExit();
    goTo({ ...draft, step: order[idx - 1] }, true);
  }, [single, editing, idx, draft, goTo, onExit]);
  useEffect(() => telegram.back(back), [back]);

  /** Подтвердить текущий шаг. Возвращает новый черновик или undefined при ошибках. */
  const confirm = (): Draft | undefined => {
    if (draft.step === "intro") return { ...draft, name: pendingName.trim() };
    if (draft.step === "summary") return draft;
    const r = checkStep(draft.step, pending, texts);
    if (!r.patch) {
      setErrors(r.errors);
      requestAnimationFrame(() => document.querySelector<HTMLElement>("[aria-invalid='true'], .choices-error")?.focus());
      return undefined;
    }
    return { ...draft, answers: reconcile({ ...draft.answers, ...r.patch }) };
  };

  const next = () => {
    const d = confirm();
    if (!d) return;
    if (single) {
      void onDone(d.name, d.answers).then((err) => err && setSaveError(err));
      return;
    }
    if (editing) {
      setEditing(undefined);
      return goTo({ ...d, step: "summary" }, true);
    }
    goTo({ ...d, step: order[idx + 1] }, true);
  };
  const skip = () => goTo({ ...draft, step: order[idx + 1] }, true);
  const quickStart = () => {
    const d = confirm();
    if (d) goTo({ ...d, step: "summary" }, true);
  };
  const edit = (step: Pos) => {
    setEditing(step);
    goTo({ ...draft, step }, false);
  };
  const finish = () => {
    const problems = answersErrors(draft.answers);
    if (problems.length) return setSaveError(`Проверьте ответы: ${problems.join(", ").toLowerCase()}.`);
    if (busy.current) return;
    busy.current = true;
    void onDone(draft.name, draft.answers).then((err) => {
      busy.current = false;
      if (err) setSaveError(err);
    });
  };

  const p = pending;
  const set = (patch: Partial<Answers>) => setPending({ ...p, ...patch });
  const setText = (k: keyof Texts, v: string) => {
    setTexts({ ...texts, [k]: v });
    if (errors[k]) setErrors({ ...errors, [k]: undefined });
  };
  const stepNo = steps.findIndex((s) => s.id === draft.step) + 1;
  const isStep = stepNo > 0;
  const inEdit = !!editing || !!single;

  return (
    <main className="onb" aria-labelledby="onb-title">
      <header className="onb__bar">
        <Button variant="ghost" icon="chevronLeft" label={inEdit ? "Отменить правку" : "Назад"} onClick={back} />
        {isStep && !inEdit ? (
          <>
            <div className="progress" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={stepNo} aria-label={`Шаг ${stepNo} из ${steps.length}`}>
              {steps.map((s, i) => (
                <span key={s.id} className={i < stepNo ? "is-done" : ""} />
              ))}
            </div>
            <span className="onb__count">
              {stepNo} из {steps.length}
            </span>
          </>
        ) : (
          <span className="onb__bar-title">{inEdit ? "Правка" : draft.step === "intro" ? "Знакомство" : "Проверка"}</span>
        )}
      </header>

      <div className="onb__body" ref={top} tabIndex={-1}>
        {draft.step === "intro" && (
          <Step title="Как к вам обращаться?" why="Имя видно только вам — в приветствии. Можно не указывать.">
            <div className="intro">
              <Avatar name={pendingName} photo={tgPhoto} size={64} />
              <Field label="Имя" value={pendingName} onChange={setPendingName} maxLength={32} autoComplete="given-name" enterKeyHint="next" placeholder="Необязательно" hint={tgName ? "Взято из Telegram — можно изменить или стереть." : undefined} />
            </div>
          </Step>
        )}

        {draft.step === "goal" && (
          <Step title="Какая у вас главная цель?" why="Цель — единственный обязательный ответ. От неё зависит, что будет на главной.">
            <div className={`choices${errors.goal ? " choices-error" : ""}`} role="radiogroup" aria-label="Цель" aria-describedby={errors.goal ? "goal-err" : undefined} tabIndex={errors.goal ? -1 : undefined}>
              {goals.map((g) => (
                <Choice key={g.id} title={g.title} selected={p.goal === g.id} onToggle={() => (set({ goal: g.id }), setErrors({}))} />
              ))}
            </div>
            {errors.goal && (
              <p className="field__error" id="goal-err">
                {errors.goal}
              </p>
            )}
            {p.goal === "other" && <Field label="Своя цель" value={p.goalOther ?? ""} onChange={(v) => (set({ goalOther: v }), setErrors({}))} placeholder="Например, пробежать 10 км" error={errors.goalOther} />}
            {!inEdit && (
              <div className="explain">
                <p>
                  <b>Продолжить настройку</b> — ещё 6 коротких шагов. Любой можно пропустить.
                </p>
                <p>
                  <b>Быстрый старт</b> — короткая сводка и сразу главная. Остальное добавите в профиле.
                </p>
              </div>
            )}
          </Step>
        )}

        {draft.step === "body" && (
          <Step title="Параметры" why="Нужны для ориентира калорий и графика веса. Каждое поле необязательно.">
            <h3 className="group-title">Пол</h3>
            <div className="choices choices--row" role="radiogroup" aria-label="Пол">
              <Choice compact title="Мужской" selected={p.sex === "male"} onToggle={() => set({ sex: p.sex === "male" ? undefined : "male" })} />
              <Choice compact title="Женский" selected={p.sex === "female"} onToggle={() => set({ sex: p.sex === "female" ? undefined : "female" })} />
            </div>
            <div className="numgrid">
              <Field label="Возраст" unit="лет" inputMode="numeric" maxLength={3} value={texts.age} onChange={(v) => setText("age", v)} error={errors.age} />
              <Field label="Рост" unit="см" inputMode="decimal" maxLength={6} value={texts.height} onChange={(v) => setText("height", v)} error={errors.height} />
              <Field label="Текущий вес" unit="кг" inputMode="decimal" maxLength={6} value={texts.weight} onChange={(v) => setText("weight", v)} error={errors.weight} />
              {wantsTarget(p) && <Field label="Желаемый вес" unit="кг" inputMode="decimal" maxLength={6} value={texts.targetWeight} onChange={(v) => setText("targetWeight", v)} error={errors.targetWeight} />}
            </div>
            <p className="note">Дробный вес — через запятую или точку: 70,5. Текущий вес станет первой точкой графика.</p>
          </Step>
        )}

        {draft.step === "level" && (
          <Step title="Опыт и занятия" why="Опыт — один вариант, занятий можно несколько. От них зависят следующие вопросы.">
            <h3 className="group-title">Сколько вы занимаетесь</h3>
            <div className="choices" role="radiogroup" aria-label="Опыт">
              {levels.map((l) => (
                <Choice key={l.id} title={l.title} selected={p.level === l.id} onToggle={() => set({ level: p.level === l.id ? undefined : l.id })} />
              ))}
            </div>
            <h3 className="group-title">Чем занимаетесь</h3>
            <div className="chips" role="group" aria-label="Занятия">
              {activities
                .filter((o) => allActs || o.top || p.activities.includes(o.id))
                .map((o) => (
                  <Choice key={o.id} compact multi title={o.title} selected={p.activities.includes(o.id)} onToggle={() => set({ activities: toggle(p.activities, o.id) })} />
                ))}
            </div>
            {!allActs && (
              <button type="button" className="link link--start" onClick={() => setAllActs(true)}>
                Все направления
              </button>
            )}
          </Step>
        )}

        {draft.step === "place" && <PlaceStep p={p} set={set} />}

        {draft.step === "schedule" && (
          <Step title="Расписание" why="План — это намерение. Выполненным день станет, только когда вы запишете занятие.">
            <div className="choices" role="radiogroup" aria-label="Режим расписания">
              <Choice title="Фиксированные дни" hint="Отмечу дни недели" selected={p.scheduleMode === "days"} onToggle={() => (set({ scheduleMode: "days" }), setErrors({}))} />
              <Choice title="Свободный график" hint="Занимаюсь, когда получается" selected={p.scheduleMode === "free"} onToggle={() => (set({ scheduleMode: "free" }), setErrors({}))} />
            </div>
            {p.scheduleMode === "days" && (
              <>
                <div className="weekpick" role="group" aria-label="Дни недели" aria-describedby={errors.days ? "days-err" : undefined}>
                  {weekDays.map((d, i) => (
                    <button key={d} type="button" role="checkbox" aria-checked={p.days.includes(i)} className={p.days.includes(i) ? "is-selected" : ""} onClick={() => (set({ days: toggleNum(p.days, i) }), setErrors({}))}>
                      {d}
                    </button>
                  ))}
                </div>
                {errors.days ? (
                  <p className="field__error" id="days-err">
                    {errors.days}
                  </p>
                ) : (
                  <p className="note">{p.days.length ? `${p.days.length} ${plural(p.days.length, "день", "дня", "дней")} в неделю` : "Отметьте дни занятий"}</p>
                )}
              </>
            )}
            {p.scheduleMode && (
              <>
                <h3 className="group-title">Обычная длительность</h3>
                <div className="chips" role="radiogroup" aria-label="Длительность">
                  {[30, 45, 60, 75, 90].map((m) => (
                    <Choice key={m} compact title={`${m} мин`} selected={p.duration === m} onToggle={() => set({ duration: p.duration === m ? undefined : m })} />
                  ))}
                </div>
              </>
            )}
          </Step>
        )}

        {draft.step === "nutrition" && (
          <Step title="Питание" why="Насколько подробно записывать. Режим можно сменить в профиле.">
            <div className="choices" role="radiogroup" aria-label="Режим питания">
              {nutritionModes.map((o) => (
                <Choice key={o.id} title={o.title} hint={o.hint} selected={p.nutrition === o.id} onToggle={() => set({ nutrition: o.id })} />
              ))}
            </div>
            <NutritionNote answers={{ ...draft.answers, nutrition: p.nutrition }} />
          </Step>
        )}

        {draft.step === "program" && (
          <Step title="Программа тренировок" why="Рост не назначает тренировки сам. От ответа зависит первый шаг на главной.">
            <div className="choices" role="radiogroup" aria-label="Программа">
              {programChoices.map((o) => (
                <Choice key={o.id} title={o.title} hint={o.hint} selected={p.program === o.id} onToggle={() => set({ program: o.id })} />
              ))}
            </div>
          </Step>
        )}

        {draft.step === "summary" && <Summary draft={draft} onEdit={edit} />}
        <FormError text={saveError} />
      </div>

      <footer className="onb__footer">
        {draft.step === "summary" ? (
          <Button wide onClick={finish}>
            Сохранить и начать
          </Button>
        ) : inEdit ? (
          <Button wide onClick={next}>
            Готово
          </Button>
        ) : draft.step === "goal" ? (
          <>
            <Button wide onClick={next}>
              Продолжить настройку
            </Button>
            <Button wide variant="secondary" onClick={quickStart}>
              Быстрый старт
            </Button>
          </>
        ) : (
          <>
            <Button wide onClick={next}>
              Далее
            </Button>
            {isStep && (
              <button type="button" className="link" onClick={skip}>
                Пропустить
              </button>
            )}
          </>
        )}
      </footer>
    </main>
  );
}

function PlaceStep({ p, set }: { p: Answers; set: (patch: Partial<Answers>) => void }) {
  const showEquipment = !p.activities.length || needsEquipment(p.activities);
  const list = relevantEquipment(p.places);
  const toggleEq = (id: string) => {
    if (id === "bodyweight") return set({ equipment: p.equipment.includes(id) ? [] : ["bodyweight"] });
    set({ equipment: toggle(p.equipment.filter((e) => e !== "bodyweight"), id) });
  };
  return (
    <Step title="Место и инвентарь" why={showEquipment ? "Чтобы в упражнениях было только то, что у вас есть." : "Где обычно занимаетесь. Для выбранных занятий инвентарь не нужен."}>
      <h3 className="group-title">Где занимаетесь</h3>
      <div className="chips" role="group" aria-label="Место">
        {places.map((o) => (
          <Choice
            key={o.id}
            compact
            multi
            title={o.title}
            selected={p.places.includes(o.id)}
            onToggle={() => {
              const nextPlaces = toggle(p.places, o.id);
              const allowed = new Set(relevantEquipment(nextPlaces).map((e) => e.id));
              set({ places: nextPlaces, equipment: p.equipment.filter((e) => allowed.has(e)) });
            }}
          />
        ))}
      </div>
      {showEquipment && (
        <>
          <h3 className="group-title">Что есть под рукой</h3>
          <div className="chips" role="group" aria-label="Инвентарь">
            {list.map((o) => (
              <Choice key={o.id} compact multi title={o.title} selected={p.equipment.includes(o.id)} onToggle={() => toggleEq(o.id)} />
            ))}
          </div>
        </>
      )}
    </Step>
  );
}

function Step({ title, why, children }: { title: string; why: string; children: ReactNode }) {
  return (
    <section className="step">
      <h1 id="onb-title">{title}</h1>
      <p className="step__why">{why}</p>
      {children}
    </section>
  );
}

function NutritionNote({ answers }: { answers: Answers }) {
  const m = answers.nutrition;
  if (!m) return null;
  if (m === "off") return <p className="note">Блока питания на главной не будет.</p>;
  if (m === "diary") return <p className="note">Калории указывать не обязательно. Целей и расчётов нет.</p>;
  if (answers.age !== undefined && answers.age < 18) return <p className="note">До 18 лет ориентир калорий не рассчитывается. Записывать калории можно.</p>;
  const t = nutritionTarget(answers);
  if (!t) return <p className="note">Ориентир на день появится, когда в параметрах будут пол, возраст, рост и вес. До этого — только сумма за день.</p>;
  return (
    <div className="callout">
      <Icon name="target" />
      <div>
        <p>
          Ориентир: <b className="num">{t.calories.toLocaleString("ru-RU")} ккал</b>
          {m === "macros" && (
            <span className="num">
              {" "}
              · Б {t.protein} · Ж {t.fat} · У {t.carbs} г
            </span>
          )}
        </p>
        <p className="note">Формула Миффлина — Сан Жеора с поправкой на цель. Ориентир, не медицинская рекомендация.</p>
      </div>
    </div>
  );
}

/** Что появится на главной сразу после сохранения — по фактическим ответам. */
export function availableNow(a: Answers): string[] {
  const first = { have: "Вставить свою программу текстом", build: "Создать первое занятие", learn: "Короткий гайд: как устроено занятие", later: "Записывать занятия: вид и длительность" }[a.program ?? "later"];
  const out = [first];
  out.push(a.weight ? `Вес: первая запись ${formatNum(a.weight)} кг` : "Вес: записать первый замер");
  if (a.nutrition !== "off") {
    const t = nutritionTarget(a);
    out.push(a.nutrition === "calories" || a.nutrition === "macros" ? (t ? `Питание: ориентир ${t.calories.toLocaleString("ru-RU")} ккал` : "Питание: сумма калорий без ориентира") : "Питание: дневник и вода");
  }
  if (a.scheduleMode === "days" && a.days.length) out.push(`План недели: ${a.days.map((d) => weekDays[d]).join(", ")}`);
  return out;
}

function Summary({ draft, onEdit }: { draft: Draft; onEdit: (s: Pos) => void }) {
  const a = draft.answers;
  const rows = steps.map((s) => ({ step: s.id, label: s.title, value: stepSummary(a, s.id) })).filter((r) => r.value);
  const skipped = steps.filter((s) => !stepSummary(a, s.id)).map((s) => s.title.toLowerCase());
  return (
    <section className="step">
      <h1 id="onb-title">{draft.name ? `${draft.name}, всё готово` : "Всё готово"}</h1>
      <p className="step__why">Нажмите на строку, чтобы изменить ответ.</p>
      <div className="summary">
        {draft.name && <SummaryRow label="Имя" value={draft.name} onClick={() => onEdit("intro")} />}
        {rows.map((r) => (
          <SummaryRow key={r.step} label={r.label} value={r.value!} onClick={() => onEdit(r.step)} />
        ))}
      </div>
      <h2 className="group-title">Сразу будет доступно</h2>
      <ul className="ticks">
        {availableNow(a).map((t) => (
          <li key={t}>
            <Icon name="check" size={18} />
            <span>{t}</span>
          </li>
        ))}
      </ul>
      {skipped.length > 0 && <p className="note">Пропущено: {skipped.join(", ")}. Добавить можно в профиле.</p>}
    </section>
  );
}

function SummaryRow({ label, value, onClick }: { label: string; value: string; onClick: () => void }) {
  return (
    <button type="button" className="summary__row" onClick={onClick} aria-label={`${label}: ${value}. Изменить`}>
      <span className="summary__k">{label}</span>
      <span className="summary__v">{value}</span>
      <Icon name="chevronRight" size={18} />
    </button>
  );
}

const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
const toggleNum = (list: number[], id: number) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id].sort((x, y) => x - y));

export const newDraft = (name: string): Draft => ({ step: "intro", name, answers: { activities: [], places: [], equipment: [], days: [] } });
