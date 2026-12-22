import { describe, expect, it } from "vitest";
import { parseCsv, parseLine, parseTable, parseText } from "../../src/domain/importText";

describe("разбор строки", () => {
  it("подходы × повторы и вес в кг", () => {
    const l = parseLine("Жим лёжа 4x8 60 кг");
    expect(l).toMatchObject({ name: "Жим штанги лёжа", exId: "c-bench", status: "ok", target: { sets: 4, reps: 8, kg: 60 } });
  });
  it("русская «х», диапазон повторов, отдых в минутах", () => {
    expect(parseLine("Тяга штанги в наклоне 3х8-12 отдых 2 мин").target).toEqual({ sets: 3, reps: 8, repsMax: 12, rest: 120 });
  });
  it("время и дистанция, без веса", () => {
    expect(parseLine("Бег 5 км 30 мин").target).toEqual({ km: 5, sec: 1800 });
    expect(parseLine("Планка 3 подхода 1:00").target).toEqual({ sets: 3, sec: 60 });
  });
  it("числа без единиц — ошибка, а не догадка", () => {
    expect(parseLine("Жим 80").status).toBe("error");
  });
  it("незнакомое упражнение помечается как новое", () => {
    expect(parseLine("Жим Арнольда стоя 3x10").status).toBe("new");
  });
  it("строка без названия — ошибка", () => {
    expect(parseLine("3x10").status).toBe("error");
  });
});

describe("разбор текста", () => {
  it("дни по заголовкам и дням недели", () => {
    const p = parseText("День 1 — понедельник\nЖим лёжа 4x8\n\nПятница:\nПриседания 5x5 100 кг");
    expect(p.days.map((d) => [d.title, d.weekdays, d.lines.length])).toEqual([
      ["День 1 — понедельник", [0], 1],
      ["Пятница", [4], 1],
    ]);
  });
  it("без заголовков — один день", () => {
    expect(parseText("Отжимания 3x15\nПодтягивания 3x8").days).toHaveLength(1);
  });
});

describe("CSV", () => {
  it("кавычки, точка с запятой, переводы строк в ячейке", () => {
    expect(parseCsv('a;"b ""c""";d\n"x\ny";2;3\n')).toEqual([
      ["a", 'b "c"', "d"],
      ["x\ny", "2", "3"],
    ]);
  });
  it("таблица с заголовком", () => {
    const p = parseTable(parseCsv("День,Упражнение,Подходы,Повторы,Вес\nВерх,Жим лёжа,4,8,60\nНиз,Приседания,5,5,100\nНиз,,3,3,3"));
    expect(p.days.map((d) => d.title)).toEqual(["Верх", "Низ"]);
    expect(p.days[0].lines[0].target).toEqual({ sets: 4, reps: 8, kg: 60 });
    expect(p.days[1].lines[1].status).toBe("error");
  });
});
