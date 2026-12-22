// Позы пяти упражнений для общего скелета. Углы в градусах, сагиттальная плоскость (вид сбоку).
// Положительное сгибание: плечо — рука вперёд/вверх, локоть/колено — сгибание, бедро — бедро вперёд, корпус — наклон вперёд.
// Каждое упражнение — две крайние позы; движение между ними — плавный цикл (синусоида).
import type { Muscle } from "../../domain/catalog";

export type Pose = {
  /** Наклон всего тела: 0 — стоя, -90 — лёжа на спине, 90 — лицом вниз, 180 — вниз головой. */
  pitch: number;
  spine: number;
  shoulder: number;
  /** Отведение рук в стороны. */
  abduct: number;
  /** Вращение плеча вокруг своей оси: 90 — локоть сгибается в стороны (подтягивания). */
  twist: number;
  elbow: number;
  hip: number;
  knee: number;
  ankle: number;
};

/** Чем удерживается тело: ноги на полу, руки на перекладине, руки и ноги на полу, корпус на скамье. */
export type Anchor = "feet" | "bar" | "plank" | "bench";

export type Anim = {
  id: AnimId; title: string; anchor: Anchor; a: Pose; b: Pose; period: number; prop: "barbell" | "bar" | "dumbbells" | "none"; cues: string[];
  /** Полуширина хвата (м) для опоры двумя руками: ладони не скользят по грифу, перекладине или полу. */
  grip?: number;
  /** Мышцы для подсветки на фигуре (как в каталоге). */
  muscles: Muscle[];
  secondary: Muscle[];
};
export type AnimId = "bench" | "squat" | "pullup" | "curl" | "pushup";

const P = (p: Partial<Pose>): Pose => ({ pitch: 0, spine: 0, shoulder: 0, abduct: 0, twist: 0, elbow: 0, hip: 0, knee: 0, ankle: 0, ...p });

export const anims: Record<AnimId, Anim> = {
  bench: {
    id: "bench",
    title: "Жим штанги лёжа",
    anchor: "bench",
    prop: "barbell",
    period: 3,
    grip: 0.42,
    muscles: ["chest"],
    secondary: ["triceps", "shoulders"],
    a: P({ pitch: -90, shoulder: 90, abduct: 10, elbow: 0, hip: -10, knee: 80 }),
    b: P({ pitch: -90, shoulder: 15, abduct: 55, elbow: 95, hip: -10, knee: 80 }),
    cues: ["Лопатки сведены, стопы упираются в пол", "Гриф опускается к низу груди, локти под углом к корпусу", "Жим вверх без отрыва таза от скамьи"],
  },
  squat: {
    id: "squat",
    title: "Приседание со штангой",
    anchor: "feet",
    prop: "barbell",
    period: 3.2,
    muscles: ["quads", "glutes"],
    secondary: ["hamstrings", "adductors", "lowerBack"],
    a: P({ shoulder: 150, abduct: 60, elbow: 150, hip: 0, knee: 0 }),
    b: P({ spine: 40, shoulder: 150, abduct: 60, elbow: 150, hip: 100, knee: 115, ankle: 25 }),
    cues: ["Стопы на ширине плеч, колени по линии носков", "Таз назад и вниз, спина нейтральная", "Подъём через всю стопу, не отрывая пятки"],
  },
  pullup: {
    id: "pullup",
    title: "Подтягивания",
    anchor: "bar",
    prop: "bar",
    period: 3,
    grip: 0.36,
    muscles: ["lats"],
    secondary: ["biceps", "rearDelts", "forearms"],
    a: P({ shoulder: 0, abduct: 165, twist: 90, elbow: 5, hip: 5, knee: 30 }),
    b: P({ shoulder: -50, abduct: 30, twist: 90, elbow: 145, hip: 10, knee: 40, spine: -10 }),
    cues: ["Хват чуть шире плеч, старт из полного виса", "Тянитесь грудью к перекладине, лопатки вниз", "Опускание под контролем, без раскачки"],
  },
  curl: {
    id: "curl",
    title: "Сгибание рук с гантелями",
    anchor: "feet",
    prop: "dumbbells",
    period: 2.6,
    muscles: ["biceps"],
    secondary: ["forearms"],
    a: P({ shoulder: 0, abduct: 12, elbow: 5 }),
    b: P({ shoulder: 10, abduct: 12, elbow: 135 }),
    cues: ["Локти прижаты к корпусу и не уходят вперёд", "Подъём без рывка корпусом", "Опускание медленнее подъёма"],
  },
  pushup: {
    id: "pushup",
    title: "Отжимания",
    anchor: "plank",
    prop: "none",
    period: 2.6,
    grip: 0.3,
    muscles: ["chest"],
    secondary: ["triceps", "shoulders", "abs"],
    a: P({ pitch: 72, shoulder: 75, abduct: 10, elbow: 0, ankle: -60 }),
    b: P({ pitch: 85, shoulder: 15, abduct: 35, elbow: 95, ankle: -70 }),
    cues: ["Тело — прямая линия от пяток до макушки", "Ладони под плечами, локти под углом ~45° к корпусу", "Грудь почти касается пола, пресс напряжён"],
  },
};

export const animIds = Object.keys(anims) as AnimId[];

/** Фаза цикла 0→1→0 по времени (секунды) с плавными концами. */
export const phase = (t: number, period: number) => (1 - Math.cos((2 * Math.PI * t) / period)) / 2;

export function lerpPose(a: Pose, b: Pose, k: number): Pose {
  const out = {} as Pose;
  for (const key of Object.keys(a) as (keyof Pose)[]) out[key] = a[key] + (b[key] - a[key]) * k;
  return out;
}
