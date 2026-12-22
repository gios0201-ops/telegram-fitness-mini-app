// Open Food Facts — внешний справочник товаров по штрихкоду. Условия (проверено 22.12.2026, openfoodfacts.github.io/openfoodfacts-server/api/):
// чтение без ключа и авторизации; данные под ODbL/DbCL — нужна атрибуция; лимит 15 чтений продукта в минуту (на IP / на пользователя);
// просят свой User-Agent «Имя/Версия (контакт)». Chrome молча выбрасывает User-Agent из fetch (MDN, Chromium 571722), а другой
// способ идентификации для чтения (X-User-Agent, параметры) в документации OFF НЕ описан. Поэтому онлайн-обращение ВЫКЛЮЧЕНО
// по умолчанию (VITE_OFF_ENABLED=1 включает его только после подтверждения условий у OFF; ревью 09, Р-09-1).
// Отправляется только номер штрихкода и по явному действию человека. Фото, профиль, дневник и данные Telegram не передаются.
// Результат не смешивается с локальной базой: человек сохраняет его как свой продукт с пометкой источника.
import type { Macro } from "../../domain/nutrition";

/** Включено ли онлайн-обращение к OFF (по умолчанию нет). */
export const offEnabled = import.meta.env.VITE_OFF_ENABLED === "1";
/** Адрес сервиса; переопределяется только для локального тестового приёмника (VITE_OFF_ORIGIN). */
export const OFF_ORIGIN = ((import.meta.env.VITE_OFF_ORIGIN as string | undefined) || "https://world.openfoodfacts.org").replace(/\/$/, "");
/** Идентификатор клиента для OFF. Контакт владелец задаёт при сборке (VITE_OFF_USER_AGENT); в коде его нет. */
const USER_AGENT = (import.meta.env.VITE_OFF_USER_AGENT as string | undefined) ?? "ROST-v2/2.0-dev";

export type OffProduct = { code: string; name: string; brand?: string; unit: "g" | "ml"; per100: Macro; serving?: number; missing: string[] };
export type OffResult = { kind: "found"; product: OffProduct } | { kind: "notfound" } | { kind: "error"; message: string };

const recent: number[] = [];
const LIMIT = 10; // запас до 15/мин

const fieldName: Record<keyof Macro, string> = { kcal: "калории", p: "белки", f: "жиры", c: "углеводы" };

export function parseOff(code: string, json: unknown): OffResult {
  const j = json as { status?: string; result?: { id?: string }; product?: Record<string, unknown> };
  if (j?.result?.id === "product_not_found" || (j?.status === "failure" && !j.product)) return { kind: "notfound" };
  const p = j?.product;
  if (!p) return { kind: "error", message: "Ответ Open Food Facts не распознан." };
  const n = (p.nutriments ?? {}) as Record<string, unknown>;
  const val = (k: string, max: number) => {
    const v = n[k];
    return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v * 10) / 10 : undefined;
  };
  const per100: Macro = { kcal: val("energy-kcal_100g", 950), p: val("proteins_100g", 100), f: val("fat_100g", 100), c: val("carbohydrates_100g", 100) };
  for (const k of Object.keys(per100) as (keyof Macro)[]) if (per100[k] === undefined) delete per100[k];
  const name = String(p.product_name_ru || p.product_name || "").trim().slice(0, 80);
  const per = String(p.nutrition_data_per ?? "");
  const unit: "g" | "ml" = /ml/i.test(per) || /^ml$/i.test(String(p.serving_quantity_unit ?? "")) ? "ml" : "g";
  const sq = Number(p.serving_quantity);
  const missing = (Object.keys(fieldName) as (keyof Macro)[]).filter((k) => per100[k] === undefined).map((k) => fieldName[k]);
  if (!name) missing.unshift("название");
  return { kind: "found", product: { code, name, brand: typeof p.brands === "string" ? p.brands.split(",")[0].trim().slice(0, 60) || undefined : undefined, unit, per100, serving: Number.isFinite(sq) && sq > 0 && sq <= 5000 ? sq : undefined, missing } };
}

export async function offLookup(code: string, signal?: AbortSignal): Promise<OffResult> {
  if (!offEnabled) return { kind: "error", message: "Поиск в Open Food Facts выключен в этой сборке." };
  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= LIMIT) return { kind: "error", message: "Слишком много запросов подряд. Подождите минуту — так требует Open Food Facts." };
  if (typeof navigator !== "undefined" && navigator.onLine === false) return { kind: "error", message: "Нет подключения к интернету." };
  recent.push(now);
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 12_000);
  signal?.addEventListener("abort", () => ac.abort(), { once: true });
  try {
    const fields = "code,product_name,product_name_ru,brands,nutriments,nutrition_data_per,serving_quantity,serving_quantity_unit";
    const r = await fetch(`${OFF_ORIGIN}/api/v3/product/${encodeURIComponent(code)}?fields=${fields}`, {
      // User-Agent отправят браузеры, которые это разрешают (Chrome — нет); X-User-Agent — недокументированный дубль.
      headers: { "User-Agent": USER_AGENT, "X-User-Agent": USER_AGENT },
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: ac.signal,
    });
    if (r.status === 404) return parseOff(code, await r.json().catch(() => ({ result: { id: "product_not_found" } })));
    if (r.status === 429 || r.status === 503) return { kind: "error", message: "Open Food Facts сейчас перегружен. Попробуйте позже." };
    if (!r.ok) return { kind: "error", message: `Open Food Facts ответил ошибкой ${r.status}.` };
    return parseOff(code, await r.json());
  } catch (e) {
    return { kind: "error", message: (e as Error).name === "AbortError" ? "Open Food Facts не ответил вовремя." : "Не удалось связаться с Open Food Facts. Проверьте интернет." };
  } finally {
    clearTimeout(t);
  }
}
