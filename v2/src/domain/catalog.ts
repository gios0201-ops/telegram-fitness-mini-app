// Собственный каталог упражнений РОСТ 2.0 (текст — собственный, без заимствованных описаний и медиа).
// Это справочник для поиска и подбора, а не готовые программы: ничего не назначается пользователю автоматически.
import type { ExerciseKind } from "../data/schema";

export type Muscle =
  | "chest" | "lats" | "traps" | "shoulders" | "rearDelts" | "biceps" | "triceps" | "forearms"
  | "abs" | "obliques" | "lowerBack" | "glutes" | "quads" | "hamstrings" | "calves" | "adductors";

export const muscleNames: Record<Muscle, string> = {
  chest: "Грудь",
  lats: "Широчайшие",
  traps: "Трапеции",
  shoulders: "Дельты",
  rearDelts: "Задние дельты",
  biceps: "Бицепс",
  triceps: "Трицепс",
  forearms: "Предплечья",
  abs: "Пресс",
  obliques: "Косые мышцы",
  lowerBack: "Поясница",
  glutes: "Ягодицы",
  quads: "Квадрицепс",
  hamstrings: "Задняя поверхность бедра",
  calves: "Икры",
  adductors: "Приводящие",
};
export const muscleList = Object.keys(muscleNames) as Muscle[];

export const equipmentNames: Record<string, string> = {
  bodyweight: "Без инвентаря",
  dumbbells: "Гантели",
  barbell: "Штанга",
  machines: "Тренажёры",
  cable: "Блок",
  pullup: "Турник",
  dips: "Брусья",
  bands: "Резинки",
  kettlebell: "Гири",
  bench: "Скамья",
  cardio: "Кардиотренажёры",
  mat: "Коврик",
  rope: "Скакалка",
};
/** Дистанция этих упражнений вводится и показывается в метрах (хранится, как и вся дистанция, в км). */
const METERS = new Set(["c-swim", "c-rower"]);
export const inMeters = (exId?: string) => !!exId && METERS.has(exId);
export const placeNames: Record<string, string> = { gym: "Зал", home: "Дом", outdoor: "Улица", pool: "Бассейн", playground: "Площадка" };

export type CatalogExercise = {
  id: string;
  name: string;
  kind: ExerciseKind;
  muscles: Muscle[];
  secondary: Muscle[];
  equipment: string[];
  places: string[];
  cue: string;
  aliases?: string[];
  /** Есть ли согласованная 3D-анимация техники (этап 08). */
  anim?: "bench" | "squat" | "pullup" | "curl" | "pushup";
};

type Row = [id: string, name: string, kind: ExerciseKind, muscles: Muscle[], secondary: Muscle[], equipment: string[], places: string[], cue: string, aliases?: string[], anim?: CatalogExercise["anim"]];
const G = ["gym"], GH = ["gym", "home"], ALL = ["gym", "home", "outdoor", "playground"];

const rows: Row[] = [
  // Грудь
  ["c-bench", "Жим штанги лёжа", "weight", ["chest"], ["triceps", "shoulders"], ["barbell", "bench"], G, "Лопатки сведены, стопы на полу. Гриф опускается к нижней части груди под контролем.", ["Жим лёжа", "жим штанги"], "bench"],
  ["c-incline-db", "Жим гантелей на наклонной скамье", "weight", ["chest"], ["shoulders", "triceps"], ["dumbbells", "bench"], GH, "Наклон 30–45°. Гантели опускаются по дуге до уровня груди.", ["жим гантелей наклон"]],
  ["c-db-press", "Жим гантелей лёжа", "weight", ["chest"], ["triceps", "shoulders"], ["dumbbells", "bench"], GH, "Локти под углом около 45° к корпусу, без удара гантелей вверху.", ["жим гантелей"]],
  ["c-pushup", "Отжимания", "reps", ["chest"], ["triceps", "shoulders", "abs"], ["bodyweight"], ALL, "Корпус — прямая линия, грудь опускается почти до пола.", ["отжимания от пола"], "pushup"],
  ["c-dips", "Отжимания на брусьях", "reps", ["chest", "triceps"], ["shoulders"], ["dips"], ["gym", "outdoor", "playground"], "Небольшой наклон вперёд, плечи не поднимаются к ушам.", ["брусья"]],
  ["c-fly", "Разведение гантелей лёжа", "weight", ["chest"], ["shoulders"], ["dumbbells", "bench"], GH, "Локти слегка согнуты и не меняют угол по ходу движения."],
  ["c-crossover", "Сведение рук в кроссовере", "weight", ["chest"], ["shoulders"], ["cable"], G, "Руки сводятся по дуге перед грудью, корпус неподвижен."],
  ["c-chest-press", "Жим в тренажёре от груди", "weight", ["chest"], ["triceps", "shoulders"], ["machines"], G, "Спина прижата к спинке, рукояти на уровне середины груди."],
  // Спина
  ["c-pullup", "Подтягивания", "reps", ["lats"], ["biceps", "rearDelts", "forearms"], ["pullup"], ALL, "Из виса без раскачки, подбородок над перекладиной, опускание под контролем.", ["подтягивание"], "pullup"],
  ["c-chinup", "Подтягивания обратным хватом", "reps", ["lats", "biceps"], ["forearms"], ["pullup"], ALL, "Ладони к себе, локти идут вниз вдоль корпуса."],
  ["c-australian", "Австралийские подтягивания", "reps", ["lats"], ["biceps", "rearDelts"], ["pullup"], ALL, "Тело прямое, грудь тянется к перекладине.", ["горизонтальные подтягивания"]],
  ["c-pulldown", "Тяга верхнего блока", "weight", ["lats"], ["biceps", "rearDelts"], ["cable"], G, "Рукоять — к верхней части груди, не за голову.", ["тяга блока к груди"]],
  ["c-row-cable", "Тяга горизонтального блока", "weight", ["lats"], ["traps", "biceps", "rearDelts"], ["cable"], G, "Спина нейтральна, лопатки сводятся в конце движения.", ["горизонтальная тяга"]],
  ["c-row-barbell", "Тяга штанги в наклоне", "weight", ["lats"], ["traps", "rearDelts", "lowerBack", "biceps"], ["barbell"], G, "Наклон 30–45°, гриф идёт к поясу, спина ровная.", ["тяга в наклоне"]],
  ["c-row-db", "Тяга гантели одной рукой", "weight", ["lats"], ["rearDelts", "biceps"], ["dumbbells", "bench"], GH, "Опора на скамью, локоть идёт назад вдоль корпуса."],
  ["c-deadlift", "Становая тяга", "weight", ["lowerBack", "glutes", "hamstrings"], ["traps", "quads", "forearms"], ["barbell"], G, "Гриф близко к ногам, спина нейтральна на всём движении.", ["становая"]],
  ["c-hyper", "Гиперэкстензия", "reps", ["lowerBack"], ["glutes", "hamstrings"], ["machines"], G, "Подъём до прямой линии корпуса, без переразгибания."],
  ["c-band-row", "Тяга резинки к поясу", "reps", ["lats"], ["rearDelts", "biceps"], ["bands"], ["gym", "home", "outdoor"], "Резинка закреплена на уровне пояса, лопатки сводятся."],
  // Плечи
  ["c-ohp", "Жим штанги стоя", "weight", ["shoulders"], ["triceps", "abs"], ["barbell"], G, "Ягодицы и пресс напряжены, гриф идёт вверх близко к лицу.", ["армейский жим"]],
  ["c-db-ohp", "Жим гантелей сидя", "weight", ["shoulders"], ["triceps"], ["dumbbells", "bench"], GH, "Поясница прижата к спинке, гантели над плечами."],
  ["c-lateral", "Махи гантелями в стороны", "weight", ["shoulders"], ["traps"], ["dumbbells"], GH, "Подъём до уровня плеч, без рывка корпусом.", ["махи в стороны"]],
  ["c-rear-fly", "Разведение в наклоне", "weight", ["rearDelts"], ["traps"], ["dumbbells"], GH, "Наклон корпуса, руки разводятся в стороны локтями."],
  ["c-facepull", "Тяга каната к лицу", "weight", ["rearDelts"], ["traps"], ["cable"], G, "Канат к лицу, локти высоко, кисти расходятся в стороны."],
  ["c-pike-pushup", "Отжимания углом", "reps", ["shoulders"], ["triceps"], ["bodyweight"], ALL, "Таз высоко, голова опускается между кистями."],
  ["c-shrug", "Шраги с гантелями", "weight", ["traps"], ["forearms"], ["dumbbells"], GH, "Плечи поднимаются вертикально вверх, без вращения."],
  // Руки
  ["c-curl", "Сгибание рук с гантелями", "weight", ["biceps"], ["forearms"], ["dumbbells"], GH, "Локти прижаты к корпусу, без раскачки.", ["подъём на бицепс", "бицепс гантели"], "curl"],
  ["c-barbell-curl", "Сгибание рук со штангой", "weight", ["biceps"], ["forearms"], ["barbell"], G, "Корпус неподвижен, штанга опускается до полного выпрямления рук."],
  ["c-hammer", "Молотки с гантелями", "weight", ["biceps", "forearms"], [], ["dumbbells"], GH, "Нейтральный хват, ладони смотрят друг на друга."],
  ["c-band-curl", "Сгибание рук с резинкой", "reps", ["biceps"], ["forearms"], ["bands"], ["gym", "home", "outdoor"], "Резинка под стопами, локти неподвижны."],
  ["c-pushdown", "Разгибание рук на блоке", "weight", ["triceps"], [], ["cable"], G, "Локти у корпуса, движется только предплечье.", ["трицепс на блоке"]],
  ["c-french", "Французский жим", "weight", ["triceps"], [], ["barbell", "bench"], G, "Плечи неподвижны, гриф опускается ко лбу."],
  ["c-db-extension", "Разгибание гантели из-за головы", "weight", ["triceps"], [], ["dumbbells"], GH, "Локти направлены вверх, без разведения в стороны."],
  ["c-bench-dips", "Обратные отжимания от скамьи", "reps", ["triceps"], ["shoulders", "chest"], ["bench"], ["gym", "home", "outdoor"], "Спина близко к скамье, плечи опущены."],
  ["c-close-pushup", "Отжимания узким хватом", "reps", ["triceps"], ["chest"], ["bodyweight"], ALL, "Кисти под плечами, локти вдоль корпуса."],
  // Ноги
  ["c-squat", "Приседание со штангой", "weight", ["quads", "glutes"], ["adductors", "lowerBack", "hamstrings"], ["barbell"], G, "Колени по направлению носков, спина нейтральна, глубина — комфортная.", ["приседания", "присед"], "squat"],
  ["c-goblet", "Гоблет-приседание", "weight", ["quads", "glutes"], ["adductors", "abs"], ["dumbbells", "kettlebell"], GH, "Снаряд у груди, корпус вертикальный."],
  ["c-bw-squat", "Приседания без веса", "reps", ["quads", "glutes"], ["adductors"], ["bodyweight"], ALL, "Вес на всей стопе, колени по направлению носков."],
  ["c-leg-press", "Жим ногами", "weight", ["quads", "glutes"], ["hamstrings", "adductors"], ["machines"], G, "Поясница прижата, колени не замыкаются вверху."],
  ["c-lunge", "Выпады", "reps", ["quads", "glutes"], ["hamstrings", "adductors"], ["bodyweight"], ALL, "Шаг достаточной длины, колено задней ноги почти касается пола.", ["выпады"]],
  ["c-db-lunge", "Выпады с гантелями", "weight", ["quads", "glutes"], ["hamstrings", "adductors"], ["dumbbells"], GH, "Корпус вертикальный, гантели вдоль корпуса."],
  ["c-bulgarian", "Болгарские сплит-приседания", "weight", ["quads", "glutes"], ["hamstrings"], ["dumbbells", "bench"], GH, "Задняя нога на скамье, движение вниз, а не вперёд."],
  ["c-rdl", "Румынская тяга", "weight", ["hamstrings", "glutes"], ["lowerBack"], ["barbell"], G, "Таз уходит назад, гриф близко к ногам.", ["румынка"]],
  ["c-db-rdl", "Румынская тяга с гантелями", "weight", ["hamstrings", "glutes"], ["lowerBack"], ["dumbbells"], GH, "Колени слегка согнуты, спина ровная."],
  ["c-leg-curl", "Сгибание ног в тренажёре", "weight", ["hamstrings"], ["calves"], ["machines"], G, "Без отрыва таза, опускание под контролем."],
  ["c-leg-ext", "Разгибание ног в тренажёре", "weight", ["quads"], [], ["machines"], G, "Спина прижата, верхняя точка без рывка."],
  ["c-hip-thrust", "Ягодичный мост со штангой", "weight", ["glutes"], ["hamstrings"], ["barbell", "bench"], G, "Подбородок к груди, таз поднимается до линии корпуса."],
  ["c-glute-bridge", "Ягодичный мост", "reps", ["glutes"], ["hamstrings"], ["bodyweight", "mat"], ["gym", "home", "outdoor"], "Пятки ближе к тазу, подъём за счёт ягодиц."],
  ["c-calf", "Подъём на носки", "weight", ["calves"], [], ["machines"], G, "Полная амплитуда, пауза в верхней точке.", ["икры"]],
  ["c-bw-calf", "Подъём на носки без веса", "reps", ["calves"], [], ["bodyweight"], ALL, "На краю ступени, медленное опускание."],
  ["c-kb-swing", "Махи гирей", "weight", ["glutes", "hamstrings"], ["lowerBack", "shoulders"], ["kettlebell"], ["gym", "home", "outdoor"], "Движение тазом, а не руками; спина нейтральна."],
  ["c-step-up", "Зашагивания на тумбу", "reps", ["quads", "glutes"], ["calves"], ["bench"], ALL, "Вся стопа на опоре, подъём за счёт рабочей ноги."],
  // Кор
  ["c-plank", "Планка", "time", ["abs"], ["obliques", "shoulders"], ["bodyweight", "mat"], ALL, "Таз не проваливается и не поднимается, дыхание ровное."],
  ["c-side-plank", "Боковая планка", "time", ["obliques"], ["abs", "shoulders"], ["bodyweight", "mat"], ALL, "Корпус одной линией, таз не опускается."],
  ["c-crunch", "Скручивания", "reps", ["abs"], [], ["mat"], ["gym", "home", "outdoor"], "Поясница прижата, подъём за счёт пресса, не рук."],
  ["c-leg-raise", "Подъём ног в висе", "reps", ["abs"], ["obliques", "forearms"], ["pullup"], ALL, "Без раскачки, подъём таза в конце."],
  ["c-russian-twist", "Русские скручивания", "reps", ["obliques"], ["abs"], ["mat"], ["gym", "home", "outdoor"], "Поворот корпуса, а не только рук."],
  ["c-deadbug", "Мёртвый жук", "reps", ["abs"], ["obliques"], ["mat"], ["gym", "home"], "Поясница прижата к полу на всём движении."],
  ["c-ab-wheel", "Ролик для пресса", "reps", ["abs"], ["lats", "shoulders"], ["mat"], ["gym", "home"], "Амплитуда — пока поясница не прогибается."],
  // Кардио и время
  ["c-run", "Бег", "distance", ["quads", "calves"], ["hamstrings", "glutes"], ["bodyweight"], ["outdoor", "gym"], "Записываются дистанция и время; темп считается автоматически.", ["пробежка"]],
  ["c-walk", "Ходьба", "distance", ["calves"], ["quads", "glutes"], ["bodyweight"], ["outdoor", "gym", "home"], "Дистанция и время прогулки.", ["прогулка"]],
  ["c-swim", "Плавание", "distance", ["lats", "shoulders"], ["triceps", "abs"], ["bodyweight"], ["pool", "outdoor"], "Дистанция и время заплыва.", ["бассейн"]],
  ["c-bike", "Велосипед", "distance", ["quads"], ["calves", "glutes"], ["cardio"], ["outdoor", "gym", "home"], "Дистанция и время поездки.", ["велотренажёр"]],
  ["c-rower", "Гребной тренажёр", "distance", ["lats", "quads"], ["biceps", "glutes"], ["cardio"], G, "Толчок ногами, затем тяга руками.", ["гребля"]],
  ["c-elliptical", "Эллипсоид", "time", ["quads"], ["glutes", "calves"], ["cardio"], GH, "Время и при желании дистанция по тренажёру."],
  ["c-rope", "Скакалка", "time", ["calves"], ["shoulders"], ["rope"], ALL, "Прыжки на передней части стопы, кисти работают у корпуса."],
  ["c-burpee", "Бёрпи", "reps", ["quads", "chest"], ["shoulders", "abs"], ["bodyweight"], ALL, "Присед, упор лёжа, отжимание, прыжок вверх."],
  ["c-intervals", "Интервальная тренировка", "time", ["quads"], ["abs", "calves"], ["bodyweight"], ALL, "Работа и отдых чередуются по таймеру.", ["HIIT", "табата"]],
  ["c-yoga", "Йога", "time", ["abs"], ["hamstrings", "shoulders"], ["mat"], ["home", "gym", "outdoor"], "Записывается время занятия."],
  ["c-stretch", "Растяжка", "time", ["hamstrings"], ["adductors", "lowerBack"], ["mat"], ["home", "gym", "outdoor"], "Плавно, без боли; записывается время."],
];

export const catalog: CatalogExercise[] = rows.map(([id, name, kind, muscles, secondary, equipment, places, cue, aliases, anim]) => ({ id, name, kind, muscles, secondary, equipment, places, cue, aliases, anim }));
export const catalogById = new Map(catalog.map((e) => [e.id, e]));

const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/g, " ").trim();

/** Поиск по названию и синонимам. */
export function searchCatalog(q: string, list = catalog) {
  const n = norm(q);
  if (!n) return list;
  const words = n.split(" ");
  return list
    .map((e) => {
      const hay = norm([e.name, ...(e.aliases ?? [])].join(" "));
      const score = words.every((w) => hay.includes(w)) ? (hay.startsWith(n) ? 2 : 1) : 0;
      return { e, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name, "ru"))
    .map((x) => x.e);
}

/** Точное сопоставление строки импорта с каталогом (название или синоним). */
export function matchCatalog(text: string): CatalogExercise | undefined {
  const n = norm(text);
  if (!n) return undefined;
  return catalog.find((e) => norm(e.name) === n || e.aliases?.some((a) => norm(a) === n)) ?? searchCatalog(text).find((e) => norm(e.name).startsWith(n) || n.startsWith(norm(e.name)));
}

/** Аналоги: та же основная мышца и тот же способ записи, отсортированы по совпадению инвентаря. */
export function analogs(ex: { id: string; muscles: string[]; kind: ExerciseKind; equipment: string[] }, limit = 6) {
  return catalog
    .filter((e) => e.id !== ex.id && e.muscles[0] === ex.muscles[0])
    .map((e) => ({ e, score: (e.kind === ex.kind ? 2 : 0) + e.equipment.filter((x) => ex.equipment.includes(x)).length }))
    .sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name, "ru"))
    .slice(0, limit)
    .map((x) => x.e);
}

export type Filter = { q?: string; muscle?: Muscle; equipment?: string; place?: string };
export function filterCatalog(f: Filter, list = catalog) {
  return searchCatalog(f.q ?? "", list).filter(
    (e) =>
      (!f.muscle || e.muscles.includes(f.muscle) || e.secondary.includes(f.muscle)) &&
      (!f.equipment || e.equipment.includes(f.equipment)) &&
      (!f.place || e.places.includes(f.place)),
  );
}

/** «Подходит мне»: место и инвентарь из анкеты. Пустой ответ не сужает выбор. */
export function fitsProfile(e: { places: string[]; equipment: string[] }, places: string[], equipment: string[]) {
  return (!places.length || e.places.some((p) => places.includes(p))) && (!equipment.length || e.equipment.every((x) => x === "bodyweight" || x === "mat" || x === "bench" || equipment.includes(x)));
}
