// Даты прототипа: всё считается в местном времени устройства, ключ дня — «ГГГГ-ММ-ДД».
import { useEffect, useState } from "react";

export const todayIso = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function fromIso(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
export const addDays = (iso: string, n: number) => {
  const d = fromIso(iso);
  return todayIso(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
};
/** 0 = понедельник … 6 = воскресенье. */
export const mondayIndex = (iso: string) => (fromIso(iso).getDay() + 6) % 7;
export const weekStart = (iso: string) => addDays(iso, -mondayIndex(iso));

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const longDate = (iso: string) => cap(fromIso(iso).toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" }));
export const shortDate = (iso: string) => fromIso(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
/** «Декабрь 2026» — без «г.» и без капса. */
export const monthTitle = (year: number, month: number) =>
  `${cap(new Date(year, month, 1).toLocaleDateString("ru-RU", { month: "long" }))} ${year}`;

export function relativeDay(iso: string, today: string) {
  if (iso === today) return "сегодня";
  if (iso === addDays(today, -1)) return "вчера";
  if (iso === addDays(today, 1)) return "завтра";
  return shortDate(iso);
}

export function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 5 ? "Доброй ночи" : h < 12 ? "Доброе утро" : h < 18 ? "Добрый день" : "Добрый вечер";
}

/** Текущая местная дата; перепроверяется при возврате из фона и раз в минуту (переход через полночь). */
export function useToday() {
  const [today, setToday] = useState(() => todayIso());
  useEffect(() => {
    const check = () => setToday((prev) => (prev === todayIso() ? prev : todayIso()));
    const onVis = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", check);
    const t = setInterval(check, 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", check);
      clearInterval(t);
    };
  }, []);
  return today;
}
