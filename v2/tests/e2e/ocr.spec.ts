// Импорт со скриншота без встроенного TextDetector: настоящее растровое изображение (нарисовано локально, без персональных данных)
// → локальный tesseract.js (worker, WASM и языки из сборки) → тот же разбор, что и для текста → правка → сохранённая программа.
import { expect, test, type Page } from "@playwright/test";
import { btn, checkWatch, quickProfile, tab, watch } from "./helpers";

test.describe.configure({ timeout: 180_000 });
test.afterEach(async ({ page }) => checkWatch(page));

/** PNG с текстом, нарисованный canvas в браузере. Возвращает байты файла — это растр, а не строка. */
async function png(page: Page, lines: string[], opts: { noise?: boolean } = {}) {
  const data = await page.evaluate(
    ({ lines, noise }) => {
      const c = document.createElement("canvas");
      c.width = 1000;
      c.height = 80 + lines.length * 70;
      const g = c.getContext("2d")!;
      g.fillStyle = "#fff";
      g.fillRect(0, 0, c.width, c.height);
      if (noise) {
        // «Плохой снимок»: шум без текста.
        let seed = 7;
        for (let y = 0; y < c.height; y += 4)
          for (let x = 0; x < c.width; x += 4) {
            seed = (seed * 16807) % 2147483647;
            const v = seed % 255;
            g.fillStyle = `rgb(${v},${v},${v})`;
            g.fillRect(x, y, 4, 4);
          }
      }
      g.fillStyle = "#111";
      g.font = "40px 'DejaVu Sans', sans-serif";
      lines.forEach((t, i) => g.fillText(t, 40, 80 + i * 70));
      return c.toDataURL("image/png").split(",")[1];
    },
    { lines, noise: opts.noise ?? false },
  );
  return Buffer.from(data, "base64");
}

async function openImport(page: Page) {
  await page.addInitScript(() => {
    delete (window as unknown as { TextDetector?: unknown }).TextDetector;
  });
  await quickProfile(page);
  await tab(page, "Тренировки").click();
  await btn(page, "Импорт").click();
}

const file = (page: Page) => page.locator('input[type="file"]');

test("скриншот без TextDetector → локальное распознавание → правка → сохранённая программа", async ({ page }) => {
  const w = watch(page);
  const ocrRequests: string[] = [];
  page.on("request", (r) => /vendor\/ocr\//.test(r.url()) && ocrRequests.push(r.url()));
  await openImport(page);
  expect(await page.evaluate(() => "TextDetector" in window)).toBe(false);
  // До распознавания тяжёлые ресурсы не запрашиваются.
  expect(ocrRequests).toEqual([]);

  const img = await png(page, ["Жим лёжа 2x8 80 кг", "Сгибание рук с гантелями 3x10 20 кг"]);
  await file(page).setInputFiles({ name: "program.png", mimeType: "image/png", buffer: img });
  await expect(page.getByRole("img", { name: "Предпросмотр снимка" })).toBeVisible();
  await btn(page, "Повернуть вправо").click();
  await btn(page, "Повернуть влево").click();
  await btn(page, "Распознать на устройстве").click();
  await expect(page.locator(".ocr__progress")).toBeVisible();

  // Предпросмотр строк: исходный фрагмент распознавания рядом с редактируемым полем.
  await expect(page.getByText("Распознано:").first()).toBeVisible({ timeout: 120_000 });
  const rows = page.locator(".import-line input");
  await expect(rows).toHaveCount(2);
  const raw = [await rows.nth(0).inputValue(), await rows.nth(1).inputValue()];
  console.log("OCR:", JSON.stringify(raw));
  // Распознано то, что нарисовано: разбор нашёл упражнения каталога и цели.
  await expect(page.getByText("Жим штанги лёжа", { exact: true })).toBeVisible();
  await expect(page.getByText("Сгибание рук с гантелями", { exact: true })).toBeVisible();
  await expect(page.getByText(/2 × 8 · 80 кг/)).toBeVisible();
  await expect(page.getByText(/3 × 10 · 20 кг/)).toBeVisible();

  // Правка строки: исходный фрагмент остаётся, цель пересчитывается тем же разбором.
  await rows.nth(1).fill("Сгибание рук с гантелями 3x12 17,5 кг");
  await expect(page.getByText(/3 × 12 · 17,5 кг/)).toBeVisible();
  for (const b of await page.getByRole("button", { name: "Верно" }).all()) await b.click();

  await btn(page, "Сохранить программу").click();
  await expect(page.getByLabel("Название", { exact: true })).toHaveValue("Моя программа");
  await expect(page.getByText("Жим штанги лёжа").first()).toBeVisible();
  await expect(page.getByText(/3 × 12 · 17,5 кг/).first()).toBeVisible();

  // Ресурсы распознавания — только из сборки, наружу ничего не уходило (checkWatch).
  expect(ocrRequests.some((u) => u.includes("vendor/ocr/worker.min.js"))).toBe(true);
  expect(ocrRequests.some((u) => /lang\/rus\.traineddata\.gz/.test(u))).toBe(true);
  expect(w.external).toEqual([]);
});

test("плохой снимок, отмена и повтор", async ({ page }) => {
  watch(page);
  await openImport(page);

  // Плохой снимок: только шум — понятная ошибка, повтор и ручной ввод доступны.
  await file(page).setInputFiles({ name: "noise.png", mimeType: "image/png", buffer: await png(page, [], { noise: true }) });
  await btn(page, "Распознать на устройстве").click();
  await expect(page.getByText(/Текст на снимке не найден|Программа на снимке не найдена/)).toBeVisible({ timeout: 120_000 });
  await expect(btn(page, "Повторить распознавание")).toBeVisible();
  await expect(btn(page, "Ввести текст вручную")).toBeEnabled();

  // Отмена во время работы: worker останавливается, можно повторить.
  await file(page).setInputFiles({ name: "program.png", mimeType: "image/png", buffer: await png(page, ["Жим лёжа 2x8 80 кг"]) });
  await btn(page, "Распознать на устройстве").click();
  await btn(page, "Отменить").click();
  await expect(page.getByText("Распознавание отменено. Можно повторить или ввести текст вручную.")).toBeVisible();
  await btn(page, "Повторить распознавание").click();
  await expect(page.getByText("Жим штанги лёжа", { exact: true })).toBeVisible({ timeout: 120_000 });

  // Ручной путь остаётся: назад к фото → ввести вручную.
  await btn(page, "Назад").click();
  await expect(page.getByLabel("Текст программы")).toBeVisible();
});
