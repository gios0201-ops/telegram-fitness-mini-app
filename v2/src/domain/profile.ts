// Модель анкеты и чистые вычисления прототипа. Без доступа к хранилищу и DOM.

export type Goal = "muscle" | "lose" | "maintain" | "strength" | "endurance" | "flexibility" | "activity" | "other";
export type Level = "new" | "lt6m" | "6to12m" | "1to3y" | "gt3y";
export type NutritionMode = "diary" | "calories" | "macros" | "off";
export type ProgramChoice = "have" | "build" | "learn" | "later";
export type Sex = "male" | "female";

export type Answers = {
  goal?: Goal;
  goalOther?: string;
  sex?: Sex;
  age?: number;
  height?: number;
  weight?: number;
  targetWeight?: number;
  level?: Level;
  activities: string[];
  places: string[];
  equipment: string[];
  scheduleMode?: "days" | "free";
  days: number[]; // 0 = понедельник
  duration?: number;
  nutrition?: NutritionMode;
  program?: ProgramChoice;
};

export const emptyAnswers = (): Answers => ({ activities: [], places: [], equipment: [], days: [] });

type Option<T extends string> = { id: T; title: string; hint?: string };

export const goals: Option<Goal>[] = [
  { id: "muscle", title: "Набрать мышечную массу" },
  { id: "lose", title: "Снизить вес" },
  { id: "maintain", title: "Поддерживать форму" },
  { id: "strength", title: "Стать сильнее" },
  { id: "endurance", title: "Развить выносливость" },
  { id: "flexibility", title: "Улучшить гибкость" },
  { id: "activity", title: "Больше двигаться" },
  { id: "other", title: "Своя цель" },
];

export const levels: Option<Level>[] = [
  { id: "new", title: "Только начинаю" },
  { id: "lt6m", title: "До 6 месяцев" },
  { id: "6to12m", title: "6–12 месяцев" },
  { id: "1to3y", title: "1–3 года" },
  { id: "gt3y", title: "Больше 3 лет" },
];

/** Виды занятий — без мест. `kind` определяет, нужен ли инвентарь и как записывается занятие. */
export const activities: (Option<string> & { kind: "strength" | "time"; top?: boolean })[] = [
  { id: "strength", title: "Силовые", kind: "strength", top: true },
  { id: "run", title: "Бег", kind: "time", top: true },
  { id: "functional", title: "Домашние тренировки", kind: "strength", top: true },
  { id: "yoga", title: "Йога", kind: "time", top: true },
  { id: "swim", title: "Плавание", kind: "time", top: true },
  { id: "walk", title: "Ходьба", kind: "time", top: true },
  { id: "bodybuilding", title: "Бодибилдинг", kind: "strength" },
  { id: "powerlifting", title: "Пауэрлифтинг", kind: "strength" },
  { id: "calisthenics", title: "Калистеника", kind: "strength" },
  { id: "bike", title: "Велосипед", kind: "time" },
  { id: "stretch", title: "Растяжка", kind: "time" },
  { id: "hiit", title: "Интервальные (HIIT)", kind: "time" },
  { id: "other", title: "Другое", kind: "time" },
];

/** Совместимость: в версии прототипа 1 «Тренажёрный зал» и «Дома» были занятиями — это места. */
export function normalizeAnswers(a: Answers): Answers {
  const acts = new Set<string>();
  const places = new Set(a.places);
  for (const id of a.activities) {
    if (id === "gym") (acts.add("strength"), places.add("gym"));
    else if (id === "home") (acts.add("functional"), places.add("home"));
    else acts.add(id);
  }
  return { ...a, activities: [...acts], places: [...places], scheduleMode: (a.scheduleMode as string) === "none" ? "free" : a.scheduleMode };
}

export const places: Option<string>[] = [
  { id: "gym", title: "Тренажёрный зал" },
  { id: "home", title: "Дом" },
  { id: "outdoor", title: "Улица" },
  { id: "pool", title: "Бассейн" },
  { id: "playground", title: "Спортплощадка" },
  { id: "other", title: "Другое" },
];

export const equipment: (Option<string> & { places: string[] })[] = [
  { id: "bodyweight", title: "Без инвентаря", places: ["gym", "home", "outdoor", "playground", "pool", "other"] },
  { id: "dumbbells", title: "Гантели", places: ["gym", "home", "other"] },
  { id: "barbell", title: "Штанга", places: ["gym", "home", "other"] },
  { id: "machines", title: "Тренажёры", places: ["gym", "other"] },
  { id: "pullup", title: "Турник", places: ["gym", "home", "outdoor", "playground", "other"] },
  { id: "dips", title: "Брусья", places: ["gym", "outdoor", "playground", "other"] },
  { id: "bands", title: "Резинки", places: ["gym", "home", "outdoor", "playground", "other"] },
  { id: "kettlebell", title: "Гири", places: ["gym", "home", "outdoor", "other"] },
  { id: "cardio", title: "Кардиотренажёры", places: ["gym", "home", "other"] },
];

export function relevantEquipment(selectedPlaces: string[]) {
  if (!selectedPlaces.length) return equipment;
  return equipment.filter((e) => e.places.some((p) => selectedPlaces.includes(p)));
}
/** Инвентарь нужен, только если выбрано хотя бы одно силовое занятие. */
export const needsEquipment = (acts: string[]) => acts.some((id) => activities.find((x) => x.id === id)?.kind === "strength");

export const nutritionModes: Option<NutritionMode>[] = [
  { id: "diary", title: "Дневник питания", hint: "Записываю, что ел. Калории — по желанию" },
  { id: "calories", title: "Только калории", hint: "Сумма калорий за день" },
  { id: "macros", title: "Калории и БЖУ", hint: "Калории, белки, жиры, углеводы" },
  { id: "off", title: "Не отслеживать", hint: "Питания не будет на главной" },
];

export const programChoices: Option<ProgramChoice>[] = [
  { id: "have", title: "У меня есть программа", hint: "Вставлю её текстом" },
  { id: "build", title: "Составлю сам", hint: "Начну с первого занятия" },
  { id: "learn", title: "Хочу разобраться", hint: "Короткий гайд о структуре занятия" },
  { id: "later", title: "Без программы", hint: "Буду просто записывать занятия" },
];

export const weekDays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
export const titleOf = <T extends string>(list: Option<T>[], id?: T) => list.find((o) => o.id === id)?.title;

export const limits = {
  age: { min: 14, max: 90 },
  height: { min: 120, max: 230 },
  weight: { min: 35, max: 250 },
} as const;

export type Parsed = { value?: number; error?: string };
/** Строгий разбор: пустая строка — «не указано», любой другой неверный текст — ошибка (без подстановки). */
export function parseNumber(text: string, kind: "int" | "decimal", min: number, max: number, unit: string): Parsed {
  const t = text.trim();
  if (!t) return {};
  const ok = kind === "int" ? /^\d{1,4}$/.test(t) : /^\d{1,4}(?:[.,]\d{1,2})?$/.test(t);
  if (!ok) return { error: kind === "int" ? "Только целое число" : "Число, например 70,5" };
  const v = Number(t.replace(",", "."));
  if (v < min || v > max) return { error: `От ${min} до ${max} ${unit}` };
  return { value: v };
}

export const formatNum = (n: number) => n.toLocaleString("ru-RU", { maximumFractionDigits: 2 });

/** Проверка итогового набора ответов перед сохранением и расчётами. */
export function answersErrors(a: Answers): string[] {
  const e: string[] = [];
  if (!a.goal) e.push("Не выбрана цель");
  if (a.goal === "other" && !a.goalOther?.trim()) e.push("Не указана своя цель");
  const range = (v: number | undefined, k: keyof typeof limits, int = false) =>
    v !== undefined && (!Number.isFinite(v) || v < limits[k].min || v > limits[k].max || (int && !Number.isInteger(v)));
  if (range(a.age, "age", true)) e.push("Некорректный возраст");
  if (range(a.height, "height")) e.push("Некорректный рост");
  if (range(a.weight, "weight")) e.push("Некорректный вес");
  if (range(a.targetWeight, "weight")) e.push("Некорректный желаемый вес");
  return e;
}

/**
 * Ориентир калорий (формула этапа 01 без изменений): Миффлин — Сан Жеор × активность × цель.
 * Только при полном и корректном наборе данных и возрасте 18+.
 */
export function nutritionTarget(a: Answers) {
  if (answersErrors(a).length) return undefined;
  if (!a.sex || !a.age || !a.height || !a.weight || a.age < 18) return undefined;
  if (a.nutrition !== "calories" && a.nutrition !== "macros") return undefined;
  const bmr = 10 * a.weight + 6.25 * a.height - 5 * a.age + (a.sex === "male" ? 5 : -161);
  const sessions = a.scheduleMode === "days" ? a.days.length : 2;
  const factor = 1.2 + Math.min(sessions, 6) * 0.075;
  const shift = a.goal === "lose" ? 0.85 : a.goal === "muscle" ? 1.1 : 1;
  const calories = Math.round((bmr * factor * shift) / 10) * 10;
  const protein = Math.round(a.weight * (a.goal === "lose" || a.goal === "muscle" ? 1.8 : 1.4));
  const fat = Math.round(a.weight * 0.9);
  const carbs = Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4));
  return { calories, protein, fat, carbs };
}

export function levelFromXp(xp: number) {
  let level = 1, floor = 0, need = 100;
  while (xp >= floor + need) {
    floor += need;
    level++;
    need = Math.round(100 * level ** 1.4);
  }
  return { level, into: xp - floor, need };
}

export type StepId = "goal" | "body" | "level" | "place" | "schedule" | "nutrition" | "program";
export const steps: { id: StepId; title: string }[] = [
  { id: "goal", title: "Цель" },
  { id: "body", title: "Параметры" },
  { id: "level", title: "Опыт и занятия" },
  { id: "place", title: "Место и инвентарь" },
  { id: "schedule", title: "Расписание" },
  { id: "nutrition", title: "Питание" },
  { id: "program", title: "Программа" },
];

/** Какие поля принадлежат шагу: пропуск шага отбрасывает только их. */
export const stepFields: Record<StepId, (keyof Answers)[]> = {
  goal: ["goal", "goalOther"],
  body: ["sex", "age", "height", "weight", "targetWeight"],
  level: ["level", "activities"],
  place: ["places", "equipment"],
  schedule: ["scheduleMode", "days", "duration"],
  nutrition: ["nutrition"],
  program: ["program"],
};

export function stepSummary(a: Answers, s: StepId): string | undefined {
  switch (s) {
    case "goal":
      return a.goal === "other" ? a.goalOther?.trim() : titleOf(goals, a.goal);
    case "body":
      return [a.sex === "male" ? "Мужской" : a.sex === "female" ? "Женский" : "", a.age && `${a.age} лет`, a.height && `${a.height} см`, a.weight && `${formatNum(a.weight)} кг`, a.targetWeight && `цель ${formatNum(a.targetWeight)} кг`].filter(Boolean).join(", ") || undefined;
    case "level":
      return [titleOf(levels, a.level), a.activities.map((x) => titleOf(activities, x)).filter(Boolean).join(", ")].filter(Boolean).join(" · ") || undefined;
    case "place":
      return [a.places.map((x) => titleOf(places, x)).join(", "), a.equipment.map((x) => equipment.find((e) => e.id === x)?.title).filter(Boolean).join(", ")].filter(Boolean).join(" · ") || undefined;
    case "schedule":
      return a.scheduleMode === "free" ? "Свободный график" + (a.duration ? `, ${a.duration} мин` : "") : a.days.length ? `${a.days.map((d) => weekDays[d]).join(", ")}${a.duration ? `, ${a.duration} мин` : ""}` : undefined;
    case "nutrition":
      return titleOf(nutritionModes, a.nutrition);
    case "program":
      return titleOf(programChoices, a.program);
  }
}

export function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
}
