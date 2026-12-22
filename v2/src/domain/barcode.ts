// Проверка розничных штрихкодов EAN-13, EAN-8, UPC-A, UPC-E: формат и контрольная цифра (GTIN, модуль 10).
// Нормализация: UPC-A и UPC-E → EAN-13 (ведущий 0), чтобы один товар находился по любому написанию.

export type CodeCheck = { ok: true; code: string; gtin: string; format: "EAN-13" | "EAN-8" | "UPC-A" | "UPC-E" } | { ok: false; error: string };

export function gtinCheckDigit(body: string) {
  let sum = 0;
  for (let i = 0; i < body.length; i++) sum += Number(body[body.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10;
}
const valid = (code: string) => gtinCheckDigit(code.slice(0, -1)) === Number(code.at(-1));

/** UPC-E (8 цифр: система, 6 данных, контрольная) → UPC-A (12 цифр). */
export function upcEtoA(e: string) {
  const s = e[0], d = e.slice(1, 7), c = e[7];
  const last = d[5];
  let m: string;
  if ("012".includes(last)) m = `${d.slice(0, 2)}${last}0000${d.slice(2, 5)}`;
  else if (last === "3") m = `${d.slice(0, 3)}00000${d.slice(3, 5)}`;
  else if (last === "4") m = `${d.slice(0, 4)}00000${d[4]}`;
  else m = `${d.slice(0, 5)}0000${last}`;
  return `${s}${m}${c}`;
}

export function checkCode(input: string, hint?: string): CodeCheck {
  const code = input.replace(/[\s-]/g, "");
  if (!/^\d+$/.test(code)) return { ok: false, error: "Штрихкод состоит только из цифр." };
  if (code.length === 13) return valid(code) ? { ok: true, code, gtin: code, format: "EAN-13" } : { ok: false, error: "Неверная контрольная цифра — проверьте цифры под штрихкодом." };
  if (code.length === 12) return valid(code) ? { ok: true, code, gtin: `0${code}`, format: "UPC-A" } : { ok: false, error: "Неверная контрольная цифра — проверьте цифры под штрихкодом." };
  if (code.length === 8) {
    // 8 цифр: EAN-8 или UPC-E. Подсказка формата от сканера решает; без неё — EAN-8, если контрольная сходится.
    if (hint !== "UPC-E" && valid(code)) return { ok: true, code, gtin: `00000${code}`, format: "EAN-8" };
    if (/^[01]/.test(code)) {
      const a = upcEtoA(code);
      if (valid(a)) return { ok: true, code, gtin: `0${a}`, format: "UPC-E" };
    }
    return { ok: false, error: "Неверная контрольная цифра — проверьте цифры под штрихкодом." };
  }
  return { ok: false, error: "Нужно 8, 12 или 13 цифр (EAN-13, EAN-8, UPC)." };
}

/** Один и тот же товар при разной записи кода. */
export const sameCode = (a?: string, b?: string) => {
  if (!a || !b) return false;
  const x = checkCode(a), y = checkCode(b);
  return x.ok && y.ok ? x.gtin === y.gtin : a === b;
};
