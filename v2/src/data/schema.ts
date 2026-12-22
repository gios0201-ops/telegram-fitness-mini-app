// Схемы записей РОСТ 2.0. Каждая запись — сущность {id, rev, at, dev, del?, d}: стабильный id, номер ревизии,
// время изменения, устройство-автор и данные коллекции. Данные проверяются при каждом чтении и записи.
import { z } from "zod";

export const SCHEMA_VERSION = 1;

const num = (min: number, max: number) => z.number().finite().min(min).max(max);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text = (max: number) => z.string().max(max);
const name = z.string().trim().min(1).max(80);
const id = z.string().regex(/^[A-Za-z0-9_:.-]{1,64}$/);

const answers = z.object({
  goal: z.enum(["muscle", "lose", "maintain", "strength", "endurance", "flexibility", "activity", "other"]).optional(),
  goalOther: text(80).optional(),
  sex: z.enum(["male", "female"]).optional(),
  age: num(14, 90).int().optional(),
  height: num(120, 230).optional(),
  weight: num(35, 250).optional(),
  targetWeight: num(35, 250).optional(),
  level: z.enum(["new", "lt6m", "6to12m", "1to3y", "gt3y"]).optional(),
  activities: z.array(text(30)).max(20),
  places: z.array(text(30)).max(10),
  equipment: z.array(text(30)).max(20),
  scheduleMode: z.enum(["days", "free"]).optional(),
  days: z.array(num(0, 6).int()).max(7),
  duration: num(5, 300).optional(),
  nutrition: z.enum(["diary", "calories", "macros", "off"]).optional(),
  program: z.enum(["have", "build", "learn", "later"]).optional(),
});
export type AnswersData = z.infer<typeof answers>;

/** Как записывается упражнение: вес × повторы, только повторы, время, дистанция (+ время). */
export const exerciseKind = z.enum(["weight", "reps", "time", "distance"]);
export type ExerciseKind = z.infer<typeof exerciseKind>;

const target = z.object({
  sets: num(1, 20).int().optional(),
  reps: num(1, 200).int().optional(),
  /** Верхняя граница диапазона повторов («3×8–12»): reps — нижняя. */
  repsMax: num(1, 200).int().optional(),
  kg: num(0, 1000).optional(),
  sec: num(1, 86400).int().optional(),
  km: num(0.01, 500).optional(),
  rest: num(0, 1800).int().optional(),
  /** Интервалы: работа/отдых в секундах × раунды. */
  work: num(1, 3600).int().optional(),
  rounds: num(1, 100).int().optional(),
});
export type Target = z.infer<typeof target>;

const programItem = z.object({
  id,
  exId: id,
  target,
  /** Связка упражнений: суперсет или круг; одинаковый group у соседних упражнений. */
  group: id.optional(),
  groupKind: z.enum(["superset", "circuit"]).optional(),
  /** Дроп-сет после последнего рабочего подхода. */
  drop: z.boolean().optional(),
  note: text(200).optional(),
});
export type ProgramItem = z.infer<typeof programItem>;

const programDay = z.object({ id, title: name, weekdays: z.array(num(0, 6).int()).max(7), items: z.array(programItem).max(40) });
export type ProgramDay = z.infer<typeof programDay>;

const sessionItem = z.object({
  id,
  exId: id,
  name,
  kind: exerciseKind,
  target,
  group: id.optional(),
  groupKind: z.enum(["superset", "circuit"]).optional(),
  drop: z.boolean().optional(),
});
export type SessionItem = z.infer<typeof sessionItem>;

const per100 = z.object({ kcal: num(0, 950).optional(), p: num(0, 100).optional(), f: num(0, 100).optional(), c: num(0, 100).optional() });

export const collections = {
  profile: z.object({
    name: text(40),
    answers,
    createdAt: z.string().max(40),
    activeProgramId: id.optional(),
  }),
  program: z.object({
    title: name,
    source: z.enum(["manual", "text", "csv", "xlsx", "legacy", "guide"]),
    days: z.array(programDay).min(1).max(14),
    archived: z.boolean().optional(),
  }),
  /** Свои упражнения. Переименование меняет name, id остаётся — история не теряется. */
  exercise: z.object({
    name,
    kind: exerciseKind,
    muscles: z.array(text(30)).max(12),
    secondary: z.array(text(30)).max(12),
    equipment: z.array(text(30)).max(12),
    places: z.array(text(30)).max(10),
    from: id.optional(),
  }),
  session: z.object({
    date,
    title: name,
    programId: id.optional(),
    dayId: id.optional(),
    status: z.enum(["active", "done"]),
    startedAt: num(0, 9e15),
    endedAt: num(0, 9e15).optional(),
    items: z.array(sessionItem).max(60),
    cur: num(0, 59).int(),
    restUntil: num(0, 9e15).optional(),
    restFor: num(0, 1800).int().optional(),
    /** Идущий интервальный таймер: время старта (мс). Фазы вычисляются от него — переживает сворачивание и перезапуск. */
    timer: z.object({ item: id, start: num(0, 9e15) }).optional(),
    note: text(500).optional(),
  }),
  /** Один подтверждённый подход. Просмотр упражнения записей не создаёт. */
  set: z.object({
    sid: id,
    item: id,
    exId: id,
    date,
    n: num(0, 9e15),
    kg: num(0, 1000).optional(),
    reps: num(1, 1000).int().optional(),
    sec: num(1, 86400).int().optional(),
    km: num(0.001, 500).optional(),
    rpe: num(1, 10).optional(),
    rir: num(0, 10).int().optional(),
    drop: z.boolean().optional(),
  }),
  food: z.object({
    date,
    meal: num(0, 3).int(),
    name,
    grams: num(0.1, 10000).optional(),
    kcal: num(0, 20000).optional(),
    p: num(0, 2000).optional(),
    f: num(0, 2000).optional(),
    c: num(0, 2000).optional(),
    ref: text(64).optional(),
    /** Единица количества: граммы (по умолчанию) или миллилитры — объём в массу не пересчитывается. */
    unit: z.enum(["g", "ml"]).optional(),
  }),
  /** Свой продукт. unit — значения на 100 г или 100 мл; src — откуда взяты значения (этикетка или Open Food Facts); serving — порция в unit. */
  cfood: z.object({ name, per100, fav: z.boolean().optional(), barcode: text(32).optional(), unit: z.enum(["g", "ml"]).optional(), src: z.enum(["label", "off"]).optional(), brand: text(60).optional(), serving: num(0.1, 5000).optional() }),
  fav: z.object({ ref: text(64) }),
  recipe: z.object({
    name,
    items: z.array(z.object({ name, ref: text(64).optional(), grams: num(0.1, 10000), kcal: num(0, 20000).optional(), p: num(0, 2000).optional(), f: num(0, 2000).optional(), c: num(0, 2000).optional() })).min(1).max(40),
    yield: num(1, 50000),
  }),
  mealplan: z.object({ date, meal: num(0, 3).int(), name, ref: text(64).optional(), grams: num(0.1, 10000).optional() }),
  shop: z.object({ name, qty: text(40).optional(), done: z.boolean() }),
  water: z.object({ date, ml: num(10, 3000).int() }),
  weight: z.object({ date, kg: num(20, 400) }),
  measure: z.object({
    date,
    waist: num(20, 300).optional(),
    chest: num(20, 300).optional(),
    hips: num(20, 300).optional(),
    arm: num(5, 100).optional(),
    thigh: num(10, 150).optional(),
    neck: num(10, 100).optional(),
  }),
  /** Фото прогресса: метаданные; сам файл — только в локальной базе (blobs). В облако и файл резерва не попадает. */
  photo: z.object({ date, note: text(200).optional(), type: text(40), bytes: num(0, 50e6).int() }),
  /** Черновики: анкета, импорт программы. Только на этом устройстве. */
  draft: z.object({ kind: z.enum(["onboarding", "import"]), body: z.unknown() }),
} as const;

export type Collection = keyof typeof collections;
export type Data<C extends Collection> = z.infer<(typeof collections)[C]>;
export const collectionNames = Object.keys(collections) as Collection[];

/** Коллекции, которые синхронизируются через CloudStorage. Фото и черновики остаются на устройстве. */
export const syncedCollections: Collection[] = collectionNames.filter((c) => c !== "photo" && c !== "draft");

export type Entity<C extends Collection = Collection> = {
  c: C;
  id: string;
  rev: number;
  at: number;
  dev: string;
  del?: 1;
  d?: Data<C>;
  /** У удалённой записи: дата прежней версии, чтобы надгробие попало на ту же страницу облака. */
  b?: string;
};

export const entityEnvelope = z.object({
  c: z.enum(collectionNames as [Collection, ...Collection[]]),
  id,
  rev: num(1, 1e9).int(),
  at: num(0, 9e15),
  dev: z.string().regex(/^[a-z0-9]{1,12}$/),
  del: z.literal(1).optional(),
  d: z.unknown().optional(),
  b: z.string().regex(/^(\d{4}-\d{2}-\d{2}|\d{4}|0)$/).optional(),
});

export class CorruptionError extends Error {
  constructor(public readonly where: string) {
    super(`Запись «${where}» повреждена или несовместима. Ничего не перезаписано.`);
  }
}

/** Проверка сущности при чтении. Бросает CorruptionError: повреждённая запись не превращается в пустую. */
export function parseEntity(raw: unknown): Entity {
  const env = entityEnvelope.safeParse(raw);
  if (!env.success) throw new CorruptionError("неизвестная запись");
  const e = env.data as Entity;
  if (e.del) return { ...e, d: undefined };
  const d = collections[e.c].safeParse(e.d);
  if (!d.success) throw new CorruptionError(`${e.c}/${e.id}`);
  return { ...e, d: d.data } as Entity;
}

export function validateData<C extends Collection>(c: C, d: unknown): Data<C> {
  const r = collections[c].safeParse(d);
  if (!r.success) throw new Error(`Проверка данных не пройдена (${c}): ${r.error.issues[0]?.path.join(".")} ${r.error.issues[0]?.message}`);
  return r.data as Data<C>;
}
