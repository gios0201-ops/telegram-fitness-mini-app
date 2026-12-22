// Вёрстка на 320 / 390 / 430 в обеих темах: без горизонтальной прокрутки на основных экранах.
// Экран демо используется только как заполненный пример; личные данные здесь не создаются.
import { expect, test, type Page } from "@playwright/test";
import { btn, checkWatch, quickProfile, tab, watch } from "./helpers";

test.afterEach(async ({ page }) => checkWatch(page));

const noHScroll = async (page: Page, where: string) => {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  expect(r.sw, `горизонтальная прокрутка: ${where}`).toBeLessThanOrEqual(r.w);
};

for (const width of [320, 390, 430])
  for (const theme of ["dark", "light"] as const)
    test(`вёрстка ${width} px, ${theme}`, async ({ page }) => {
      watch(page);
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`./?demo&state=active&theme=${theme}`);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      // Manrope из локального файла: кириллическое и латинское начертания действительно загружены.
      const fonts = await page.evaluate(async () => {
        await document.fonts.ready;
        return [...document.fonts].filter((f) => f.family.replace(/"/g, "") === "Manrope" && f.status === "loaded").length;
      });
      expect(fonts, "Manrope загружен").toBeGreaterThanOrEqual(1);
      expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"?Manrope"?, system-ui/);
      await noHScroll(page, "главная");
      for (const t of ["Тренировки", "Питание", "Прогресс", "Профиль"]) {
        await tab(page, t).click();
        await noHScroll(page, t);
      }
      await tab(page, "Тренировки").click();
      await btn(page, "Продолжить").first().click();
      await expect(page.getByRole("button", { name: "Записать подход" })).toBeVisible();
      await noHScroll(page, "занятие");
      const box = await page.getByRole("button", { name: "Записать подход" }).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      // Запись подхода «80 × 8» — в одну строку (ревью 09: кнопка правки сжимала её в столбик).
      const rows = page.locator(".sets__v:visible");
      expect(await rows.count()).toBeGreaterThan(0);
      for (const h of await rows.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(h).toBeLessThan(32);
      await btn(page, "На главную").click();
      await btn(page, "Каталог упражнений").click();
      await noHScroll(page, "каталог");
      await btn(page, "Карта мышц").click();
      await page.getByRole("radio", { name: "3D-фигура" }).click();
      await expect(page.getByTestId("anatomy3d").locator("canvas")).toBeVisible({ timeout: 15_000 });
      await noHScroll(page, "карта мышц 3D");
      await btn(page, "Назад").click();
      await page.getByLabel("Поиск упражнения").fill("присед");
      await page.getByRole("button", { name: /^Приседание со штангой/ }).first().click();
      await btn(page, "Техника в 3D").click();
      await expect(page.getByTestId("stage3d").locator("canvas")).toBeVisible({ timeout: 15_000 });
      await noHScroll(page, "техника 3D");
      await btn(page, "Назад").click();
      await btn(page, "Назад").click();
      await btn(page, "Назад").click();
      await tab(page, "Питание").click();
      await btn(page, "Добавить: Обед").click();
      await noHScroll(page, "добавление еды");
      await btn(page, "Назад").click();
      await tab(page, "Профиль").click();
      await btn(page, /Данные и резерв/).click();
      await noHScroll(page, "данные");
    });

// D3 (09) → O-12 (09.1): уведомление при низком окне (экранная клавиатура) не должно ни перехватывать нажатие,
// ни визуально перекрывать кнопку записи: оно уходит в свободное место или скрывается визуально.
test("уведомление не перекрывает и не перехватывает кнопку записи (320 × 312, имитация клавиатуры)", async ({ page }) => {
  watch(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await quickProfile(page);
  await tab(page, "Тренировки").click();
  await btn(page, "Импорт").click();
  await page.getByLabel("Текст программы").fill("Жим лёжа 3x8 80 кг");
  await btn(page, "Распознать").click();
  await btn(page, "Сохранить программу").click();
  await btn(page, "Назад без сохранения").click();
  await page.getByRole("button", { name: /^Начать: / }).first().click();
  await page.getByLabel("Вес").fill("80");
  await page.getByLabel("Повторы").fill("8");
  await btn(page, "Записать подход").click();
  await expect(page.getByTestId("toast")).toContainText("Подход записан: 80 × 8");
  await page.getByLabel("Вес").fill("82,5");
  await page.getByLabel("Повторы").fill("8");
  await page.setViewportSize({ width: 320, height: 312 });
  const rec = btn(page, "Записать подход");
  await rec.scrollIntoViewIfNeeded();
  await expect(page.getByTestId("toast")).toBeAttached();
  const box = (await rec.boundingBox())!;
  const t = await page.getByTestId("toast").evaluate((el) => ({ place: el.dataset.place, r: el.getBoundingClientRect().toJSON() as DOMRect }));
  const cross = t.place !== "hidden" && t.r.left < box.x + box.width && t.r.right > box.x && t.r.top < box.y + box.height && t.r.bottom > box.y;
  expect(cross, `уведомление (${t.place}) не перекрывает «Записать подход»`).toBe(false);
  const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.textContent ?? "", [box.x + box.width / 2, box.y + box.height / 2]);
  expect(hit).toContain("Записать подход");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByText("Подход записан: 82,5 × 8")).toBeAttached();
});
