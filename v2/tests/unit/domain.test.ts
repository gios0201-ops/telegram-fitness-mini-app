import { beforeAll, describe, expect, it } from "vitest";
import { nextCursor, records, sessionRecords, totals, type SessionRec, type SetRec } from "../../src/domain/workout";
import type { SessionItem } from "../../src/data/schema";
import { badges, streak, xpTotal, type Inputs } from "../../src/domain/gamification";
import { foodTotals, portion, recipePer100 } from "../../src/domain/nutrition";
import { loadFoodBase, searchFoods, baseOptions, type FoodBase } from "../../src/domain/foodbase";
import { readXlsx } from "../../src/domain/xlsx";
import { anims, lerpPose, phase } from "../../src/features/three/poses";

const s = (id: string, item: string, n: number, p: Partial<SetRec> = {}): SetRec => ({ id, sid: "w", item, exId: "c-bench", date: "2026-12-10", n, kg: 80, reps: 8, ...p });
const item = (id: string, p: Partial<SessionItem> = {}): SessionItem => ({ id, exId: "c-bench", name: id, kind: "weight", target: { sets: 2 }, ...p });

describe("тренировка", () => {
  it("итоги не смешивают единицы", () => {
    expect(totals([s("1", "a", 1), s("2", "a", 2, { kg: 20, reps: 10 }), { kg: undefined, reps: undefined, km: 5.2, sec: 1710 } as SetRec])).toEqual({ sets: 3, reps: 18, tonnage: 840, sec: 1710, km: 5.2 });
  });
  it("курсор: после плана — следующее упражнение; суперсет — поочерёдно", () => {
    const items = [item("a"), item("b")];
    expect(nextCursor(items, [s("1", "a", 1)], 0)).toBe(0);
    expect(nextCursor(items, [s("1", "a", 1), s("2", "a", 2)], 0)).toBe(1);
    const ss = [item("a", { group: "g" }), item("b", { group: "g" }), item("c")];
    expect(nextCursor(ss, [s("1", "a", 1)], 0)).toBe(1);
    expect(nextCursor(ss, [s("1", "a", 1), s("2", "b", 2)], 1)).toBe(0);
  });
  it("рекорды и рекорд занятия; первая запись — не рекорд", () => {
    const old = [s("1", "a", 1, { sid: "old", kg: 80 })];
    const mine = [s("2", "a", 5000, { kg: 85, reps: 5 })];
    expect(records("c-bench", "weight", [...old, ...mine]).find((r) => r.kind === "kg")!.value).toBe(85);
    const session = { id: "w", startedAt: 4000 } as SessionRec;
    expect(sessionRecords(session, [...old, ...mine], () => "weight").map((r) => r.kind)).toEqual(["kg"]);
    expect(sessionRecords(session, mine, () => "weight")).toEqual([]);
  });
});

describe("опыт и серия", () => {
  const base: Inputs = { sessions: [], sets: [], weights: [], foods: [], water: [], measures: [], plannedWeekdays: [] };
  const done = (id: string, date: string) => ({ id, date, status: "done", title: "x", startedAt: 0, items: [], cur: 0 }) as SessionRec;
  it("опыт считается из записей: удаление уменьшает, повтор не удваивает", () => {
    const i = { ...base, sessions: [done("a", "2026-12-01")], sets: [s("1", "a", 1, { sid: "a" })] };
    expect(xpTotal(i).xp).toBe(52);
    expect(xpTotal({ ...i, sessions: [...i.sessions, ...i.sessions] }).xp).toBe(102); // разные записи — разные занятия
    expect(xpTotal({ ...i, sessions: [] }).xp).toBe(0);
  });
  it("дни отдыха не обрывают серию; пропуск планового дня обрывает", () => {
    // 2026-12-07 — понедельник.
    const sessions = [done("a", "2026-12-07"), done("b", "2026-12-09"), done("c", "2026-12-11")];
    expect(streak({ ...base, sessions, plannedWeekdays: [0, 2, 4] }, "2026-12-12")).toEqual({ days: 5, workouts: 3 });
    expect(streak({ ...base, sessions: [done("a", "2026-12-07"), done("c", "2026-12-11")], plannedWeekdays: [0, 2, 4] }, "2026-12-12").workouts).toBe(1);
    expect(streak({ ...base, sessions }, "2026-12-12").workouts).toBe(3);
  });
  it("награды по реальным данным", () => {
    expect(badges({ ...base, sessions: [done("a", "2026-12-01")] }).find((b) => b.id === "first")).toMatchObject({ done: true, date: "2026-12-01" });
  });
});

describe("питание", () => {
  let foodBase: FoodBase;
  beforeAll(async () => {
    foodBase = await loadFoodBase();
  });
  it("неизвестное значение не равно нулю", () => {
    const t = foodTotals([{ kcal: 100, p: 5 }, { kcal: undefined, p: 3 }]);
    expect(t.kcal).toEqual({ sum: 100, partial: true, none: false });
    expect(foodTotals([{}]).kcal.none).toBe(true);
    expect(portion({ kcal: 200, p: undefined }, 150)).toEqual({ kcal: 300, p: undefined, f: undefined, c: undefined });
    const r = recipePer100([{ grams: 100, kcal: 100, p: 10, f: 1, c: 1 }, { grams: 100, kcal: undefined, p: 2, f: 1, c: 1 }], 200);
    expect(r).toMatchObject({ p: 6, partial: true });
    expect(r.kcal).toBeUndefined();
  });
  it("локальная база: источник указан, у каждой записи fdcId и исходное название", () => {
    expect(foodBase.license).toMatch(/CC0/);
    // План — 300–500 разных продуктов; дубли запрещены (fdcId и нормализованное название уникальны).
    expect(foodBase.foods.length).toBeGreaterThanOrEqual(300);
    expect(foodBase.foods.length).toBeLessThanOrEqual(500);
    expect(new Set(foodBase.foods.map((f) => f.fdcId)).size).toBe(foodBase.foods.length);
    expect(new Set(foodBase.foods.map((f) => f.name.toLowerCase().replace(/ё/g, "е"))).size).toBe(foodBase.foods.length);
    expect(foodBase.foods.every((f) => f.unit === "g" && (f.ds === "FF" || f.ds === "SR"))).toBe(true);
    for (const f of foodBase.foods) {
      expect(f.fdcId).toBeGreaterThan(0);
      expect(f.src.length).toBeGreaterThan(2);
      for (const k of ["kcal", "p", "f", "c"] as const) if (f[k] !== undefined) expect(f[k]).toBeGreaterThanOrEqual(0);
    }
    expect(searchFoods("гречка", baseOptions())[0].name).toMatch(/Гречка/);
    // Сырое и приготовленное различаются; поиск по синониму.
    const buck = searchFoods("гречка", baseOptions()).map((o) => o.name);
    expect(buck).toEqual(expect.arrayContaining(["Гречка, крупа", "Гречка, варёная"]));
    expect(searchFoods("сгущёнка", baseOptions())[0].name).toBe("Сгущённое молоко с сахаром");
    expect(searchFoods("овсянка", baseOptions()).map((o) => o.name)).toEqual(expect.arrayContaining(["Овсяные хлопья", "Овсяная каша на воде"]));
    // В источнике у 7 продуктов нет значения энергии: оно остаётся неизвестным, а не нулём.
    expect(baseOptions().filter((o) => o.per100.kcal === undefined)).toHaveLength(7);
  });
});

/** Минимальная книга XLSX: ZIP со сжатием deflate (как у Excel). */
async function xlsx(files: Record<string, string>) {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = enc.encode(text);
    const data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
    const nm = enc.encode(name);
    const local = new Uint8Array(30 + nm.length);
    const dv = new DataView(local.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(8, 8, true);
    dv.setUint32(18, data.length, true);
    dv.setUint32(22, raw.length, true);
    dv.setUint16(26, nm.length, true);
    local.set(nm, 30);
    const cd = new Uint8Array(46 + nm.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nm.length, true);
    cv.setUint32(42, offset, true);
    cd.set(nm, 46);
    parts.push(local, data);
    central.push(cd);
    offset += local.length + data.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(10, central.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end] as BlobPart[]).arrayBuffer();
}

describe("XLSX", () => {
  it("первый лист: общие строки, числа, пропуски столбцов", async () => {
    const book = await xlsx({
      "xl/workbook.xml": '<workbook><sheets><sheet name="План" sheetId="1" r:id="rId1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/sharedStrings.xml": "<sst><si><t>Упражнение</t></si><si><t>Подходы</t></si><si><t>Жим лёжа &amp; пауза</t></si></sst>",
      "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>4</v></c></row></sheetData></worksheet>',
    });
    expect(await readXlsx(book)).toEqual([
      ["Упражнение", "", "Подходы"],
      ["Жим лёжа & пауза", "", "4"],
    ]);
  });
  it("не ZIP — понятная ошибка", async () => {
    await expect(readXlsx(new TextEncoder().encode("hello").buffer as ArrayBuffer)).rejects.toThrow(/XLSX/);
  });
});

describe("3D-позы", () => {
  it("пять упражнений на одном скелете, плавный цикл", () => {
    expect(Object.keys(anims).sort()).toEqual(["bench", "curl", "pullup", "pushup", "squat"]);
    expect(phase(0, 2)).toBe(0);
    expect(phase(1, 2)).toBeCloseTo(1);
    expect(lerpPose(anims.squat.a, anims.squat.b, 0.5).knee).toBeCloseTo(57.5);
  });
});
