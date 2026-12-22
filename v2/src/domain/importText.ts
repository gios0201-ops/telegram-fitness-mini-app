// Распознавание программы из текста, CSV и таблиц XLSX. Только локально: файлы никуда не отправляются.
// Непонятная строка не отбрасывается молча: она остаётся в предпросмотре с пометкой, её можно исправить или исключить.
import type { ExerciseKind, Target } from "../data/schema";
import { matchCatalog } from "./catalog";

export type Line = {
  raw: string; name: string; exId?: string; kind: ExerciseKind; target: Target; status: "ok" | "new" | "error"; message?: string; skip?: boolean;
  /** Исходный фрагмент распознавания (OCR) — показывается рядом с редактируемой строкой. */
  orig?: string;
  /** Низкая уверенность распознавания: нужно подтвердить или исправить вручную. */
  doubt?: boolean;
};
export type ParsedDay = { title: string; weekdays: number[]; lines: Line[] };
export type Parsed = { days: ParsedDay[] };

const WD: [RegExp, number][] = [
  [/(?<!\p{L})(понедельник|пн|mon(day)?)(?!\p{L})/iu, 0],
  [/(?<!\p{L})(вторник|вт|tue(sday)?)(?!\p{L})/iu, 1],
  [/(?<!\p{L})(среда|ср|wed(nesday)?)(?!\p{L})/iu, 2],
  [/(?<!\p{L})(четверг|чт|thu(rsday)?)(?!\p{L})/iu, 3],
  [/(?<!\p{L})(пятница|пт|fri(day)?)(?!\p{L})/iu, 4],
  [/(?<!\p{L})(суббота|сб|sat(urday)?)(?!\p{L})/iu, 5],
  [/(?<!\p{L})(воскресенье|вс|sun(day)?)(?!\p{L})/iu, 6],
];
const num = (s: string) => Number(s.replace(",", "."));

export function isHeader(line: string) {
  const t = line.trim().replace(/^#+\s*/, "");
  if (!t) return false;
  if (/:$/.test(t) && !/\d\s*[xх×*]\s*\d/i.test(t)) return true;
  if (/^(день|day|тренировка|workout|неделя)(?!\p{L})/iu.test(t) && !/\d\s*[xх×*]\s*\d/i.test(t)) return true;
  return WD.some(([re]) => re.exec(t)?.index === 0) && !/\d\s*[xх×*]\s*\d/i.test(t) && t.length < 40;
}

export function headerOf(line: string): { title: string; weekdays: number[] } {
  const title = line.trim().replace(/^#+\s*/, "").replace(/:$/, "").trim() || "День";
  const weekdays = WD.filter(([re]) => re.test(title)).map(([, d]) => d);
  return { title: title.slice(0, 40), weekdays };
}

/** Разбор строки упражнения. Числа без единиц не угадываются: «Жим 80» — ошибка, а не 80 повторов. */
export function parseLine(raw: string): Line {
  const text = raw.trim().replace(/^(\d{1,2}[.)]|[-•*–—])\s*/, "");
  const target: Target = {};
  let rest = text;
  const take = (re: RegExp) => {
    const m = re.exec(rest);
    if (m) rest = rest.slice(0, m.index) + " " + rest.slice(m.index + m[0].length);
    return m;
  };
  const restM = take(/отдых\s*(\d{1,4})\s*(сек\p{L}*|с|мин\p{L}*)?/iu);
  if (restM) target.rest = Math.min(1800, num(restM[1]) * (/мин/i.test(restM[2] ?? "") ? 60 : 1));
  const sr = take(/(\d{1,2})\s*(?:[xх×*]|по)\s*(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?/i);
  if (sr) {
    target.sets = num(sr[1]);
    target.reps = num(sr[2]);
    if (sr[3] && num(sr[3]) > num(sr[2])) target.repsMax = num(sr[3]);
  }
  const kg = take(/(\d{1,4}(?:[.,]\d{1,2})?)\s*(кг|kg)(?!\p{L})/iu) ?? take(/@\s*(\d{1,4}(?:[.,]\d{1,2})?)/);
  if (kg) target.kg = num(kg[1]);
  const km = take(/(\d{1,3}(?:[.,]\d{1,3})?)\s*(км|km)(?!\p{L})/iu);
  if (km) target.km = num(km[1]);
  const meters = !km && take(/(\d{2,5})\s*(м|m|метр\p{L}*)(?!\p{L})/iu);
  if (meters) target.km = num(meters[1]) / 1000;
  const mmss = take(/\b(\d{1,3}):([0-5]\d)(?!\p{L})/u);
  if (mmss) target.sec = num(mmss[1]) * 60 + num(mmss[2]);
  const min = !mmss && take(/(\d{1,3}(?:[.,]\d)?)\s*(мин\p{L}*|min|минут\p{L}*)(?!\p{L})/iu);
  if (min) target.sec = Math.round(num(min[1]) * 60);
  const sec = take(/(\d{1,4})\s*(сек\p{L}*|с(?!\p{L})|sec|s(?!\p{L}))/iu);
  if (sec) target.sec = (target.sec ?? 0) + num(sec[1]);
  const setsOnly = !sr && take(/(\d{1,2})\s*(подход\p{L}*|сет\p{L}*|sets?)(?!\p{L})/iu);
  if (setsOnly) target.sets = num(setsOnly[1]);
  const repsOnly = !sr && take(/(\d{1,3})\s*(повтор\p{L}*|раз\p{L}*|reps?)(?!\p{L})/iu);
  if (repsOnly) target.reps = num(repsOnly[1]);

  const name = rest.replace(/[\d.,:;()[\]+@=]+/g, " ").replace(/\s{2,}/g, " ").replace(/^[\s\-–—,]+|[\s\-–—,]+$/g, "").trim();
  const leftoverNumbers = /\d/.test(rest.replace(/[^\d]/g, "") ? rest.replace(name, "") : "");
  if (!name || !/[a-zа-яё]/i.test(name)) return { raw, name: "", kind: "weight", target, status: "error", message: "Не найдено название упражнения" };
  const c = matchCatalog(name);
  const kind: ExerciseKind = c?.kind ?? (target.km ? "distance" : target.sec && !target.reps ? "time" : target.kg ? "weight" : target.reps ? "reps" : "weight");
  const hasTarget = Object.keys(target).length > 0;
  if (!hasTarget && leftoverNumbers) return { raw, name, exId: c?.id, kind, target, status: "error", message: "Числа без единиц: укажите, например, 3×10 или 80 кг" };
  if (kind === "weight" && target.sets && target.sets > 20) return { raw, name, exId: c?.id, kind, target, status: "error", message: "Слишком много подходов" };
  return { raw, name: c?.name ?? name.slice(0, 80), exId: c?.id, kind, target, status: c ? "ok" : "new" };
}

export function parseText(text: string): Parsed {
  const days: ParsedDay[] = [];
  let cur: ParsedDay | undefined;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (isHeader(line)) {
      cur = { ...headerOf(line), lines: [] };
      days.push(cur);
      continue;
    }
    if (!cur) {
      cur = { title: "День 1", weekdays: [], lines: [] };
      days.push(cur);
    }
    cur.lines.push(parseLine(line));
  }
  return { days: days.filter((d) => d.lines.length) };
}

/** CSV по RFC 4180: кавычки, удвоенные кавычки, переводы строк в кавычках; разделитель , ; или табуляция. */
export function parseCsv(text: string): string[][] {
  const head = text.slice(0, 2000);
  const delim = [";", "\t", ","].map((d) => [d, head.split("\n")[0].split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') (cell += '"'), i++;
        else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) (row.push(cell), (cell = ""));
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) (row.push(cell), rows.push(row));
  return rows.filter((r) => r.some((c) => c.trim()));
}

const COLS: Record<string, RegExp> = {
  day: /^(день|day|тренировка|workout)$/i,
  name: /^(упражнение|exercise|название|name)$/i,
  sets: /^(подходы|подходов|sets?)$/i,
  reps: /^(повторы|повторения|повторений|reps?)$/i,
  kg: /^(вес|кг|weight|kg)$/i,
  time: /^(время|time|мин|минуты)$/i,
  km: /^(дистанция|км|distance|km)$/i,
  rest: /^(отдых|rest)$/i,
};

/** Таблица (CSV или XLSX) → дни. Без заголовка: упражнение, подходы, повторы, вес. */
export function parseTable(rows: string[][]): Parsed {
  if (!rows.length) return { days: [] };
  const header = rows[0].map((h) => h.trim());
  const idx: Record<string, number> = {};
  for (const [k, re] of Object.entries(COLS)) {
    const i = header.findIndex((h) => re.test(h));
    if (i >= 0) idx[k] = i;
  }
  const hasHeader = idx.name !== undefined;
  if (!hasHeader) Object.assign(idx, { name: 0, sets: 1, reps: 2, kg: 3 });
  const days = new Map<string, ParsedDay>();
  for (const r of hasHeader ? rows.slice(1) : rows) {
    const get = (k: string) => (idx[k] !== undefined ? (r[idx[k]] ?? "").trim() : "");
    const title = get("day") || "День 1";
    const day = days.get(title) ?? { ...headerOf(title), lines: [] };
    days.set(title, day);
    const parts = [get("name"), get("sets") && get("reps") ? `${get("sets")}x${get("reps")}` : get("sets") ? `${get("sets")} подхода` : get("reps") ? `${get("reps")} повторов` : "", get("kg") && `${get("kg")} кг`, get("time") && (/:/.test(get("time")) ? get("time") : `${get("time")} мин`), get("km") && `${get("km")} км`, get("rest") && `отдых ${get("rest")} с`].filter(Boolean);
    const raw = parts.join(" ");
    if (!get("name")) {
      day.lines.push({ raw: r.join(" | "), name: "", kind: "weight", target: {}, status: "error", message: "Пустое название упражнения" });
      continue;
    }
    day.lines.push(parseLine(raw));
  }
  return { days: [...days.values()].filter((d) => d.lines.length) };
}
