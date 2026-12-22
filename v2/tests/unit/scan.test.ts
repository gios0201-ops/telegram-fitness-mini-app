import { describe, expect, it } from "vitest";
import { checkCode, sameCode, upcEtoA } from "../../src/domain/barcode";
import { parseOff } from "../../src/features/scan/off";

describe("штрихкоды", () => {
  it("EAN-13, EAN-8, UPC-A, UPC-E с контрольной цифрой", () => {
    expect(checkCode("4006381333931")).toMatchObject({ ok: true, format: "EAN-13" });
    expect(checkCode("4006381333932")).toMatchObject({ ok: false });
    expect(checkCode("96385074")).toMatchObject({ ok: true, format: "EAN-8" });
    expect(checkCode("036000291452")).toMatchObject({ ok: true, format: "UPC-A", gtin: "0036000291452" });
    expect(upcEtoA("01234565")).toBe("012345000065");
    expect(checkCode("01234565", "UPC-E")).toMatchObject({ ok: true, format: "UPC-E", gtin: "0012345000065" });
    expect(checkCode("12ab")).toMatchObject({ ok: false });
    expect(checkCode("12345")).toMatchObject({ ok: false });
    expect(sameCode("036000291452", "0036000291452")).toBe(true);
  });
});

describe("ответ Open Food Facts", () => {
  it("значения на 100 г/мл, неизвестное не становится нулём", () => {
    const r = parseOff("1", { status: "success", product: { product_name: "Milk", nutrition_data_per: "100ml", nutriments: { "energy-kcal_100g": 52, proteins_100g: 3, fat_100g: "x" } } });
    expect(r).toMatchObject({ kind: "found", product: { name: "Milk", unit: "ml", per100: { kcal: 52, p: 3 }, missing: ["жиры", "углеводы"] } });
    if (r.kind === "found") expect("f" in r.product.per100).toBe(false);
  });
  it("не найден и мусор", () => {
    expect(parseOff("1", { status: "failure", result: { id: "product_not_found" } })).toEqual({ kind: "notfound" });
    expect(parseOff("1", { status: "success", product: { product_name: "X", nutriments: { "energy-kcal_100g": 99999 } } })).toMatchObject({ kind: "found", product: { per100: {} } });
  });
});
