// Понятное описание версии записи для выбора при конфликте (вместо JSON): «8 декабря • 65,2 кг».
import type { Entity } from "../../data/schema";
import { fmt, secText } from "../../shared/lib/format";

const day = (iso?: unknown) => (typeof iso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "long" }) : undefined);
const join = (...p: (string | undefined | false)[]) => p.filter(Boolean).join(" • ");

export function describeEntity(e: Entity): string {
  if (e.del) return "удалено";
  const d = (e.d ?? {}) as Record<string, unknown>;
  const n = (v: unknown, u: string) => (typeof v === "number" ? `${fmt(v)} ${u}` : undefined);
  switch (e.c) {
    case "weight":
      return join(day(d.date), n(d.kg, "кг"));
    case "set": {
      const work = typeof d.km === "number" ? join(n(d.km, "км"), typeof d.sec === "number" && secText(d.sec)) : typeof d.reps === "number" ? `${typeof d.kg === "number" ? fmt(d.kg) + " кг" : "без веса"} × ${d.reps}` : typeof d.sec === "number" ? secText(d.sec) : undefined;
      return join(day(d.date), work, typeof d.rpe === "number" && `RPE ${fmt(d.rpe)}`);
    }
    case "food":
      return join(day(d.date), String(d.name ?? ""), n(d.grams, d.unit === "ml" ? "мл" : "г"), n(d.kcal, "ккал"));
    case "water":
      return join(day(d.date), n(d.ml, "мл"));
    case "measure":
      return join(day(d.date), n(d.waist, "см талия"), n(d.chest, "см грудь"), n(d.hips, "см бёдра"));
    case "session":
      return join(day(d.date), String(d.title ?? ""), Array.isArray(d.items) && `упражнений: ${d.items.length}`);
    case "program":
      return join(String(d.title ?? ""), Array.isArray(d.days) && `дней: ${d.days.length}`, d.archived === true && "в архиве");
    case "profile":
      return join(String(d.name ?? ""), "анкета");
    default:
      return join(day(d.date), typeof d.name === "string" ? d.name : typeof d.title === "string" ? d.title : undefined) || "запись";
  }
}
