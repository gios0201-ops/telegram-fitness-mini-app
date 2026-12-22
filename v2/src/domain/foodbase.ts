// Поиск продуктов: своя база человека (cfood), рецепты и локальная справочная база (USDA FoodData Central: Foundation Foods
// и SR Legacy, CC0; сборка — v2/tools/build-foods.py). Поиск учитывает русские синонимы.
// Ссылка на источник записи хранится в поле ref: "usda:<fdcId>", "cf:<id>", "rc:<id>".
// 09.1 O-14: база (~75 КБ) — отдельный чанк, загружается при первом обращении к питанию и дальше берётся из кэша браузера.
import { recipePer100, type Macro } from "./nutrition";

export type BaseFood = Macro & { id: string; name: string; src: string; fdcId: number; ds: "FF" | "SR"; unit: "g"; syn?: string };
export type FoodBase = { source: string; url: string; license: string; note: string; foods: BaseFood[] };
let loaded: FoodBase | undefined;
let pending: Promise<FoodBase> | undefined;
/** Загрузка справочной базы; при сбое (нет сети до первого кэширования) следующий вызов пробует снова. */
export function loadFoodBase(): Promise<FoodBase> {
  if (loaded) return Promise.resolve(loaded);
  return (pending ??= import("./foods.json").then(
    (m) => (loaded = m.default as FoodBase),
    (e) => {
      pending = undefined;
      throw e;
    },
  ));
}
/** База, если уже загружена. */
export const foodBaseNow = () => loaded;

export type FoodOption = { ref: string; name: string; per100: Macro; origin: "base" | "mine" | "recipe"; partial?: boolean; detail?: string; unit?: "g" | "ml"; serving?: number; barcode?: string; src?: "label" | "off" };

const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9%]+/g, " ").trim();

export function baseOptions(base: FoodBase | undefined = loaded): FoodOption[] {
  if (!base) return [];
  return base.foods.map((f) => ({ ref: `usda:${f.fdcId}`, name: f.name, per100: { kcal: f.kcal, p: f.p, f: f.f, c: f.c }, origin: "base", unit: "g", detail: `${f.syn ? f.syn + " · " : ""}USDA ${f.ds} ${f.fdcId}: ${f.src}` }));
}

export function mineOptions(cfood: { id: string; name: string; per100: Macro; unit?: "g" | "ml"; serving?: number; barcode?: string; src?: "label" | "off"; brand?: string }[], recipes: { id: string; name: string; items: (Macro & { grams: number })[]; yield: number }[]): FoodOption[] {
  return [
    ...cfood.map((c) => ({ ref: `cf:${c.id}`, name: c.name, per100: c.per100, origin: "mine" as const, unit: c.unit, serving: c.serving, barcode: c.barcode, src: c.src, detail: [c.brand, c.barcode].filter(Boolean).join(" ") || undefined })),
    ...recipes.map((r) => {
      const { partial, ...per100 } = recipePer100(r.items, r.yield);
      return { ref: `rc:${r.id}`, name: r.name, per100, origin: "recipe" as const, partial };
    }),
  ];
}

export function searchFoods(q: string, list: FoodOption[], limit = 30) {
  const n = norm(q);
  if (!n) return list.slice(0, limit);
  const words = n.split(" ");
  return list
    .map((o) => ({ o, h: norm(o.name + " " + (o.detail ?? "")) }))
    .filter((x) => words.every((w) => x.h.includes(w)))
    .sort((a, b) => (a.o.origin === "base" ? 1 : 0) - (b.o.origin === "base" ? 1 : 0) || +!norm(a.o.name).startsWith(n) - +!norm(b.o.name).startsWith(n) || a.o.name.localeCompare(b.o.name, "ru"))
    .slice(0, limit)
    .map((x) => x.o);
}

export const macroText = (m: Macro) =>
  [m.kcal === undefined ? "ккал —" : `${Math.round(m.kcal)} ккал`, `Б ${m.p ?? "—"}`, `Ж ${m.f ?? "—"}`, `У ${m.c ?? "—"}`].join(" · ").replace(/\./g, ",");
