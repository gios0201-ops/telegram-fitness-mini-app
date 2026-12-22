// Штрихкод без встроенного BarcodeDetector: настоящее изображение EAN-13 (нарисовано в canvas по стандарту кодирования)
// → zxing-wasm из сборки → проверка контрольной цифры → свои продукты / Open Food Facts (ответ имитируется) → дневник.
// Затем повторное использование сохранённого продукта без сети.
// Open Food Facts по умолчанию выключен (ревью 09): сценарии с OFF идут на втором dev-сервере 5183 со сборкой VITE_OFF_ENABLED=1,
// основной сервер 5181 проверяет, что без включения кнопки OFF нет и запросов наружу нет.
import { expect, test, type Page } from "@playwright/test";
import { gtinCheckDigit } from "../../src/domain/barcode";
import { btn, checkWatch, quickProfile, tab, watch } from "./helpers";

test.afterEach(async ({ page }) => checkWatch(page));
// Поддельная камера Chromium (тестовый узор) — только чтобы проверить включение и остановку потока.
test.use({ launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] } });

const withCheck = (body: string) => body + gtinCheckDigit(body);
const OFF_BASE = "http://127.0.0.1:5183/telegram-fitness-mini-app/v2/";

async function ean13png(page: Page, code: string) {
  const data = await page.evaluate((code) => {
    const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
    const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
    const R = L.map((p) => [...p].map((b) => (b === "0" ? "1" : "0")).join(""));
    const PAR = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
    const d = [...code].map(Number);
    let bits = "101";
    for (let i = 1; i <= 6; i++) bits += (PAR[d[0]][i - 1] === "L" ? L : G)[d[i]];
    bits += "01010";
    for (let i = 7; i <= 12; i++) bits += R[d[i]];
    bits += "101";
    const m = 4, q = 48;
    const c = document.createElement("canvas");
    c.width = bits.length * m + q * 2;
    c.height = 260;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#000";
    [...bits].forEach((b, i) => b === "1" && g.fillRect(q + i * m, 20, m, 190));
    g.font = "28px 'DejaVu Sans Mono', monospace";
    g.fillText(code, q + 10, 245);
    return c.toDataURL("image/png").split(",")[1];
  }, code);
  return Buffer.from(data, "base64");
}

async function openDiary(page: Page, meal: string) {
  await btn(page, `Добавить: ${meal}`).click();
  await btn(page, "Штрихкод").click();
}

test.describe("Open Food Facts включён (VITE_OFF_ENABLED=1, порт 5183)", () => {
  test.use({ baseURL: OFF_BASE });

  test("EAN-13 с фото без BarcodeDetector → Open Food Facts → дневник → повтор без сети", async ({ page, context }) => {
    const w = watch(page);
    const code = withCheck("460123456789");
    const offCalls: { url: string; ua?: string; method: string }[] = [];
    await page.route("https://world.openfoodfacts.org/**", async (r) => {
      offCalls.push({ url: r.request().url(), ua: r.request().headers()["x-user-agent"], method: r.request().method() });
      await r.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({ code, status: "success", result: { id: "product_found" }, product: { code, product_name: "Curd 5%", product_name_ru: "Творог 5%", brands: "Тестовая марка", nutrition_data_per: "100g", serving_quantity: 180, nutriments: { "energy-kcal_100g": 121, proteins_100g: 17.2, fat_100g: 5 } } }),
      });
    });
    await page.addInitScript(() => delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector);
    const zx: string[] = [];
    page.on("request", (r) => /vendor\/zxing\//.test(r.url()) && zx.push(r.url()));
    await quickProfile(page);
    expect(zx, "WASM сканера не грузится при старте").toEqual([]);
    await tab(page, "Питание").click();
    await openDiary(page, "Завтрак");
    await page.getByLabel("Фото штрихкода").setInputFiles({ name: "code.png", mimeType: "image/png", buffer: await ean13png(page, code) });

    // Код считан и проверен, среди своих продуктов его нет → запрос только по нажатию.
    await expect(page.getByText(`Штрихкод ${code} (EAN-13)`, { exact: false })).toBeVisible({ timeout: 20_000 });
    expect(zx.some((u) => u.endsWith("zxing_reader.wasm"))).toBe(true);
    expect(offCalls).toEqual([]);
    await btn(page, "Найти в Open Food Facts").click();
    const card = page.getByLabel("Карточка Open Food Facts");
    await expect(card).toContainText("Творог 5%");
    await expect(card).toContainText("121 ккал · Б 17,2 · Ж 5 · У —");
    await expect(card).toContainText("Нет данных: углеводы");
    await expect(card).toContainText("лицензия ODbL");
    // Отправлен только номер кода (GET, без тела), с идентификатором клиента.
    expect(offCalls).toHaveLength(1);
    expect(offCalls[0].method).toBe("GET");
    expect(new URL(offCalls[0].url).pathname).toBe(`/api/v3/product/${code}`);
    expect(offCalls[0].ua).toMatch(/^ROST-v2\//);

    await btn(page, "Сохранить в мои продукты").click();
    await expect(page.getByLabel("Порция")).toHaveValue("180");
    await btn(page, "Добавить в «Завтрак»").click();
    await expect(page.getByRole("region", { name: "Завтрак" })).toContainText("Творог 5%");
    await expect(page.getByRole("region", { name: "Завтрак" })).toContainText("180 г");

    // Без сети: тот же код находится среди своих продуктов, в Open Food Facts не обращаемся.
    await context.setOffline(true);
    await openDiary(page, "Ужин");
    await page.getByLabel("Фото штрихкода").setInputFiles({ name: "code.png", mimeType: "image/png", buffer: await ean13png(page, code) });
    await expect(btn(page, "Добавить в «Ужин»")).toBeVisible({ timeout: 20_000 });
    await page.getByLabel("Порция").fill("100");
    await btn(page, "Добавить в «Ужин»").click();
    await expect(page.getByRole("region", { name: "Ужин" })).toContainText("Творог 5%");
    expect(offCalls).toHaveLength(1);
    await context.setOffline(false);
    w.external.splice(0, w.external.length, ...w.external.filter((u) => !u.startsWith("https://world.openfoodfacts.org/api/v3/product/")));
  });

  test("неизвестный код: нет в OFF → своя карточка; ошибка сети; неверная контрольная цифра", async ({ page }) => {
    const w = watch(page);
    let mode: "none" | "fail" = "fail";
    await page.route("https://world.openfoodfacts.org/**", (r) =>
      mode === "fail" ? r.abort("internetdisconnected") : r.fulfill({ status: 404, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ status: "failure", result: { id: "product_not_found" } }) }),
    );
    await quickProfile(page);
    await tab(page, "Питание").click();
    await openDiary(page, "Обед");

    // Ввод цифр: неверная контрольная цифра не принимается.
    const good = withCheck("400638133393");
    const bad = good.slice(0, 12) + ((Number(good[12]) + 1) % 10);
    await page.getByLabel("Цифры под штрихкодом").fill(bad);
    await btn(page, "Найти по коду").click();
    await expect(page.getByText("Неверная контрольная цифра", { exact: false })).toBeVisible();
    await page.getByLabel("Цифры под штрихкодом").fill(good);
    await btn(page, "Найти по коду").click();

    // Ошибка сети → понятное сообщение и повтор.
    await btn(page, "Найти в Open Food Facts").click();
    await expect(page.getByRole("alert")).toContainText("Не удалось связаться с Open Food Facts");
    mode = "none";
    await btn(page, "Повторить поиск в Open Food Facts").click();
    await expect(page.getByText("В Open Food Facts этого товара нет.", { exact: false })).toBeVisible();

    // Своя карточка с привязкой к коду, значения на 100 мл; объём не пересчитывается в массу.
    await btn(page, "Создать свою карточку").click();
    await expect(page.getByText(`Штрихкод ${good}`, { exact: false })).toBeVisible();
    await page.getByLabel("Название").fill("Кефир 1%");
    await page.getByRole("radio", { name: "на 100 мл" }).click();
    await page.getByLabel("Калории").fill("40");
    await btn(page, "Сохранить продукт").click();
    await expect(page.getByText("Порция", { exact: true }).first()).toBeVisible();
    await page.getByLabel("Порция").fill("250");
    await btn(page, "Добавить в «Обед»").click();
    await expect(page.getByRole("region", { name: "Обед" })).toContainText("250 мл");
    await expect(page.getByRole("region", { name: "Обед" })).toContainText("100 ккал");

    // Повторно тот же код — сразу свой продукт.
    await openDiary(page, "Перекус");
    await page.getByLabel("Цифры под штрихкодом").fill(good);
    await btn(page, "Найти по коду").click();
    await expect(page.getByRole("heading", { name: "Кефир 1%" })).toBeVisible();
    // Ожидаемые сообщения браузера об имитированных сбое сети и 404 — не ошибки приложения.
    w.errors.splice(0, w.errors.length, ...w.errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|status of 404/.test(e)));
    w.external.splice(0, w.external.length, ...w.external.filter((u) => !u.startsWith("https://world.openfoodfacts.org/api/v3/product/")));
  });
});

test("по умолчанию OFF выключен: нет кнопки и запросов, своя карточка; без сети и без камеры код вводится вручную", async ({ page, context }) => {
  const w = watch(page);
  const offCalls: string[] = [];
  page.on("request", (r) => /openfoodfacts/.test(r.url()) && offCalls.push(r.url()));
  await page.addInitScript(() => {
    // Человек запретил доступ к камере.
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("denied", "NotAllowedError");
    };
  });
  await quickProfile(page);
  await tab(page, "Питание").click();
  await openDiary(page, "Ужин");
  await btn(page, "Камера").click();
  await expect(page.getByText("Доступ к камере не разрешён. Можно выбрать фото или ввести цифры.")).toBeVisible();
  await context.setOffline(true);
  const code = withCheck("460700000001");
  await page.getByLabel("Цифры под штрихкодом").fill(code);
  await btn(page, "Найти по коду").click();
  await expect(page.getByText(`Штрихкод ${code}`, { exact: false })).toBeVisible();
  await expect(btn(page, "Найти в Open Food Facts")).toHaveCount(0);
  await expect(page.getByText("Отправится только номер штрихкода", { exact: false })).toHaveCount(0);
  await btn(page, "Создать свою карточку").click();
  await page.getByLabel("Название").fill("Творог 5%");
  await page.getByLabel("Калории").fill("121");
  await btn(page, "Сохранить продукт").click();
  await page.getByLabel("Порция").fill("200");
  await btn(page, "Добавить в «Ужин»").click();
  await expect(page.getByRole("region", { name: "Ужин" })).toContainText("242 ккал");
  await context.setOffline(false);
  expect(offCalls).toEqual([]);
  expect(await page.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content") ?? "")).not.toContain("openfoodfacts");
  void w;
});

test.describe("камера", () => {
  test("включается только по нажатию и останавливается при выключении", async ({ page }) => {
    watch(page);
    await page.addInitScript(() => {
      const w = window as unknown as { __tracks: MediaStreamTrack[] };
      w.__tracks = [];
      const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (c) => {
        const s = await orig(c);
        w.__tracks.push(...s.getTracks());
        return s;
      };
    });
    await quickProfile(page);
    await tab(page, "Питание").click();
    await openDiary(page, "Завтрак");
    expect(await page.evaluate(() => (window as unknown as { __tracks: unknown[] }).__tracks.length)).toBe(0);
    await btn(page, "Камера").click();
    await expect(page.getByLabel("Камера: наведите на штрихкод")).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __tracks: MediaStreamTrack[] }).__tracks.some((t) => t.readyState === "live"))).toBe(true);
    await btn(page, "Выключить камеру").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __tracks: MediaStreamTrack[] }).__tracks.every((t) => t.readyState === "ended"))).toBe(true);
    // Закрытие экрана тоже останавливает камеру.
    await btn(page, "Камера").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __tracks: MediaStreamTrack[] }).__tracks.some((t) => t.readyState === "live"))).toBe(true);
    await btn(page, "Назад").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __tracks: MediaStreamTrack[] }).__tracks.every((t) => t.readyState === "ended"))).toBe(true);
  });
});
