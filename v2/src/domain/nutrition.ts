// Питание: итоги дня и порции. Неизвестное значение НЕ равно нулю: итог помечается как неполный.
export type Macro = { kcal?: number; p?: number; f?: number; c?: number };
export type Sum = { sum: number; partial: boolean; none: boolean };

export function sumOf<T extends Macro>(list: T[], key: keyof Macro): Sum {
  const known = list.map((x) => x[key]).filter((x): x is number => x !== undefined);
  return { sum: Math.round(known.reduce((n, x) => n + x, 0) * 10) / 10, partial: known.length < list.length, none: known.length === 0 };
}
export function foodTotals<T extends Macro>(list: T[]) {
  return { kcal: sumOf(list, "kcal"), p: sumOf(list, "p"), f: sumOf(list, "f"), c: sumOf(list, "c") };
}

/** Пищевая ценность порции по значениям на 100 г. Неизвестные значения остаются неизвестными. */
export function portion(per100: Macro, grams: number): Macro {
  const k = grams / 100;
  const r = (v?: number) => (v === undefined ? undefined : Math.round(v * k * 10) / 10);
  return { kcal: r(per100.kcal), p: r(per100.p), f: r(per100.f), c: r(per100.c) };
}

/** Рецепт → значения на 100 г готового блюда. Если у ингредиента значение неизвестно — итог по этому полю неизвестен. */
export function recipePer100(items: (Macro & { grams: number })[], yieldGrams: number): Macro & { partial: boolean } {
  const out: Macro = {};
  let partial = false;
  for (const key of ["kcal", "p", "f", "c"] as const) {
    if (items.some((i) => i[key] === undefined)) {
      partial = true;
      continue;
    }
    out[key] = Math.round((items.reduce((n, i) => n + (i[key] as number), 0) / yieldGrams) * 1000) / 10;
  }
  return { ...out, partial };
}

export const meals = ["Завтрак", "Обед", "Ужин", "Перекус"] as const;
