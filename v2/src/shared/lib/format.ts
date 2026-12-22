// Форматирование и строгий разбор ввода. Пустая строка — «не указано», неверный текст — ошибка (без подстановки).
import { parseNumber, type Parsed } from "../../domain/profile";

export { parseNumber, plural, formatNum } from "../../domain/profile";

export const fmt = (n: number, digits = 2) => n.toLocaleString("ru-RU", { maximumFractionDigits: digits });

export function parseDec(text: string, min: number, max: number, unit: string): Parsed {
  return parseNumber(text, "decimal", min, max, unit);
}
export function parseInt10(text: string, min: number, max: number, unit: string): Parsed {
  return parseNumber(text, "int", min, max, unit);
}

/** Длительность: «25» (минуты), «25:30» (мм:сс), «1:05:00» (ч:мм:сс), «25,5» (минуты). Возвращает секунды. */
export function parseDuration(text: string, maxSec = 86400): Parsed {
  const t = text.trim();
  if (!t) return {};
  let sec: number | undefined;
  if (/^\d{1,4}(?:[.,]\d{1,2})?$/.test(t)) sec = Math.round(Number(t.replace(",", ".")) * 60);
  else if (/^\d{1,3}:[0-5]\d$/.test(t)) {
    const [m, s] = t.split(":").map(Number);
    sec = m * 60 + s;
  } else if (/^\d{1,2}:[0-5]\d:[0-5]\d$/.test(t)) {
    const [h, m, s] = t.split(":").map(Number);
    sec = h * 3600 + m * 60 + s;
  } else return { error: "Минуты или мм:сс, например 25:30" };
  if (sec < 1 || sec > maxSec) return { error: "Слишком большое или нулевое время" };
  return { value: sec };
}

export const secText = (sec?: number) => {
  if (sec === undefined) return "";
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
};
export const numText = (n?: number) => (n === undefined ? "" : String(n).replace(".", ","));
