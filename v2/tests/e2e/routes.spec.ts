// Ревью 09: пользовательские маршруты, которых не было в прежних сценариях. Только вымышленные данные, чистые профили браузера.
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { btn, checkWatch, cloudKeys, quickProfile, tab, telegramEmu, totals, watch } from "./helpers";

test.afterEach(async ({ page }) => checkWatch(page));
const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { name });

test("первый вход: без имени, ошибка цели, «Быстрый старт» → главная без программы", async ({ page }) => {
  watch(page);
  await page.goto("./");
  await btn(page, "Начать").click();
  await btn(page, "Далее").click(); // имя не указано
  await btn(page, "Быстрый старт").click();
  await expect(page.getByText("Выберите цель")).toBeVisible();
  await page.getByRole("radio", { name: "Стать сильнее" }).click();
  await btn(page, "Быстрый старт").click();
  await btn(page, "Сохранить и начать").click();
  await expect(page.getByRole("navigation", { name: "Разделы" })).toBeVisible();
  await expect(heading(page, "Запишите занятие")).toBeVisible();
});

test("полная анкета: неверный вес, «Пропустить», «Назад», закрытие на середине и черновик, отмена правки", async ({ page }) => {
  watch(page);
  await page.goto("./");
  await btn(page, "Начать").click();
  await page.getByLabel("Имя", { exact: true }).fill("Вера");
  await btn(page, "Далее").click();
  await page.getByRole("radio", { name: "Стать сильнее" }).click();
  await btn(page, "Продолжить настройку").click();
  await page.getByLabel("Текущий вес").fill("семьдесят");
  await btn(page, "Далее").click();
  await expect(page.getByText("Число, например 70,5")).toBeVisible();
  await page.getByLabel("Текущий вес").fill("70,5");
  await btn(page, "Далее").click();
  // «Назад» возвращает к параметрам с подтверждённым значением.
  await btn(page, "Назад").click();
  await expect(page.getByLabel("Текущий вес")).toHaveValue("70,5");
  // Неверное значение и «Пропустить»: черновой ввод отбрасывается, подтверждённое остаётся.
  await page.getByLabel("Текущий вес").fill("999");
  await btn(page, "Пропустить").click();
  // Закрытие на середине → черновик восстанавливается на том же шаге.
  const stepTitle = await page.locator(".onb h1, .onb h2").first().innerText();
  await page.reload();
  await expect(page.locator(".onb h1, .onb h2").first()).toHaveText(stepTitle);
  for (let i = 0; i < 4; i++) await btn(page, "Пропустить").click();
  await expect(heading(page, "Программа тренировок")).toBeVisible();
  await page.getByRole("radio", { name: /Составлю сам/ }).click();
  await btn(page, "Далее").click();
  const weightRow = page.getByRole("button", { name: /^Параметры: .*70,5 кг.*Изменить$/ });
  await expect(weightRow).toBeVisible();
  // Отмена правки не меняет ответ.
  await weightRow.click();
  await page.getByLabel("Текущий вес").fill("80");
  await btn(page, "Отменить правку").click();
  await expect(page.getByRole("button", { name: /^Параметры: .*70,5 кг/ })).toBeVisible();
  await btn(page, "Сохранить и начать").click();
  await expect(heading(page, "Создайте первое занятие")).toBeVisible();
  await expect(page.getByText("Вера", { exact: false }).first()).toBeVisible();
});

for (const [choice, hero, action] of [
  ["У меня есть программа", "Добавьте свою программу", "Вставить программу"],
  ["Составлю сам", "Создайте первое занятие", "Создать занятие"],
  ["Хочу разобраться", "Как составить программу", "Открыть гайд"],
  ["Без программы", "Запишите занятие", "Записать занятие"],
] as const)
  test(`выбор программы «${choice}» меняет первый шаг на главной`, async ({ page }) => {
    watch(page);
    await page.goto("./");
    await btn(page, "Начать").click();
    await btn(page, "Далее").click();
    await page.getByRole("radio", { name: "Похудеть" }).or(page.getByRole("radio").first()).first().click();
    await btn(page, "Продолжить настройку").click();
    for (let i = 0; i < 5; i++) await btn(page, "Пропустить").click();
    await page.getByRole("radio", { name: new RegExp(choice) }).click();
    await btn(page, "Далее").click();
    await btn(page, "Сохранить и начать").click();
    await expect(heading(page, hero)).toBeVisible();
    await btn(page, action).click();
    await expect(btn(page, action)).toHaveCount(0); // действие действительно открыло свой экран (гайд, импорт, редактор, занятие)
  });

test("демо → изменения → выход → перезапуск: личный профиль не меняется", async ({ page }) => {
  watch(page);
  await quickProfile(page, { name: "Лиза" });
  await page.goto("./?demo&state=active");
  await tab(page, "Прогресс").click();
  await btn(page, "Записать вес").click();
  await page.getByRole("dialog").getByLabel("Вес").fill("55,5");
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить" }).click();
  await page.goto("./");
  await expect(page.getByRole("navigation", { name: "Разделы" })).toBeVisible();
  await tab(page, "Прогресс").click();
  await expect(page.getByText("55,5 кг", { exact: true })).toHaveCount(0);
  await tab(page, "Профиль").click();
  await expect(page.getByText("Лиза").first()).toBeVisible();
});

test("питание: порция → правка → удаление; вода с отменой; смена дня и полночь", async ({ page }) => {
  watch(page);
  await page.clock.install({ time: new Date("2026-12-23T23:57:00+03:00") });
  await quickProfile(page);
  await tab(page, "Питание").click();
  await btn(page, "Добавить: Завтрак").click();
  await page.getByLabel("Поиск продукта").fill("овсяные");
  await page.getByRole("button", { name: /^Овсяные хлопья/ }).first().click();
  await page.getByLabel("Порция").fill("50");
  await btn(page, "Добавить в «Завтрак»").click();
  const kcal = page.getByTestId("kcal");
  const num = async () => parseFloat((await kcal.innerText()).replace(/[\s\u00a0\u202f]/g, "").replace(",", ".").replace(/^≥/, ""));
  await expect(kcal).toContainText("ккал");
  const k50 = await num();
  expect(k50).toBeGreaterThan(100);
  const meal = page.getByRole("region", { name: "Завтрак" });
  await meal.getByRole("button", { name: /Овсяные хлопья/ }).click();
  await page.getByRole("dialog").getByLabel("Порция").fill("100");
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить" }).click();
  await expect(meal).toContainText("100 г");
  const k100 = await num();
  expect(Math.abs(k100 - 2 * k50)).toBeLessThanOrEqual(1);
  await meal.getByRole("button", { name: /Овсяные хлопья/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить запись" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить", exact: true }).click();
  await expect(meal.getByRole("button", { name: /Овсяные хлопья/ })).toHaveCount(0);
  await expect(kcal).toContainText(/^0 ккал|^—/);

  const water = page.getByTestId("water");
  await page.getByRole("button", { name: "+250 мл" }).click();
  await page.getByRole("button", { name: "+500 мл" }).click();
  await expect(water).toHaveText("750 мл");
  await page.getByRole("button", { name: "Отменить последнюю" }).click();
  await expect(water).toHaveText("250 мл");
  await btn(page, "Предыдущий день").click();
  await expect(water).toHaveText("0 мл");
  await btn(page, "Следующий день").click();
  await expect(water).toHaveText("250 мл");
  // Полночь: после возврата в приложение новый день начинается с нуля, вчерашняя вода на месте.
  await page.clock.fastForward("05:00");
  await page.reload();
  await tab(page, "Питание").click();
  await expect(water).toHaveText("0 мл");
  await btn(page, "Предыдущий день").click();
  await expect(water).toHaveText("250 мл");
});

test("прогресс: синтетическое фото только на устройстве (не в облаке и не в файле); карточка итога сохраняется локально", async ({ page, context }) => {
  watch(page);
  await telegramEmu(page);
  await quickProfile(page);
  await tab(page, "Прогресс").click();
  await btn(page, "Открыть замеры и фото").click();
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 320;
    c.height = 400;
    const g = c.getContext("2d")!;
    g.fillStyle = "#4a6";
    g.fillRect(0, 0, 320, 400);
    g.fillStyle = "#fff";
    g.fillRect(120, 60, 80, 260); // синтетический силуэт, не фото человека
    return c.toDataURL("image/png").split(",")[1];
  });
  await page.locator('input[type="file"][accept^="image"]').first().setInputFiles({ name: "synthetic.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await expect(page.getByRole("button", { name: /^Фото / })).toBeVisible();
  await btn(page, "Назад").click();
  await tab(page, "Профиль").click();
  await btn(page, /Данные и резерв/).click();
  await expect(page.getByTestId("sync-status")).toHaveText("Синхронизировано", { timeout: 10_000 });
  expect((await cloudKeys(page)).filter((k) => /photo/.test(k))).toEqual([]);
  const cloudText = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith("emu-")).map(([, v]) => v).join(""));
  expect(cloudText).not.toContain("image/png");
  const [download] = await Promise.all([page.waitForEvent("download"), btn(page, "Сохранить файл").click()]);
  const file = readFileSync(await download.path(), "utf8");
  // В файле только запись о фото (дата, тип, размер), самих байтов изображения нет.
  expect(file).not.toContain("iVBOR");
  expect(file.length).toBeLessThan(4220);
  expect(JSON.parse(file).photosIncluded).toBe(false);
  expect(Object.keys(JSON.parse(file).entities.find((e: { c: string }) => e.c === "photo").d).sort()).toEqual(["bytes", "date", "type"]);

  // Карточка итога: занятие → история → картинка рисуется на устройстве и скачивается, без отправки наружу.
  await btn(page, "Назад").click();
  await tab(page, "Тренировки").click();
  await btn(page, "Свободное занятие").click();
  await btn(page, "Добавить упражнение").click();
  await page.getByLabel("Поиск упражнения").fill("бег");
  await page.getByRole("button", { name: /^Бег/ }).first().click();
  await page.getByLabel("Дистанция").fill("2");
  await page.getByLabel("Время").fill("12:00");
  await btn(page, "Записать подход").click();
  await btn(page, "Завершить").click();
  await btn(page, "Завершить и сохранить").click();
  await expect(page.getByText("Занятие завершено")).toBeVisible(); // уведомление — только после записи
  await page.reload();
  await tab(page, "Тренировки").click();
  await page.getByRole("list", { name: "История занятий" }).getByRole("button").first().click();
  await expect(totals(page)).toContainText("2 км");
  await btn(page, "Карточка итога").click();
  const [card] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Сохранить картинку" }).click()]);
  expect(card.suggestedFilename()).toMatch(/\.png$/);
  expect(readFileSync(await card.path()).length).toBeGreaterThan(10_000);
  void context;
});
