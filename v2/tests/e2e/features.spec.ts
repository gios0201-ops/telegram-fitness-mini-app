// Этапы 03–08 в браузере: питание, прогресс, достижения, каталог и карта мышц, 3D-техника и её запасной режим.
import { expect, test } from "@playwright/test";
import { btn, checkWatch, quickProfile, tab, totals, watch } from "./helpers";

test.afterEach(async ({ page }) => checkWatch(page));

test("питание: продукт из базы, свой продукт с неизвестным значением, вода, повтор дня", async ({ page }) => {
  watch(page);
  await quickProfile(page);
  await tab(page, "Питание").click();
  await btn(page, "Добавить: Завтрак").click();
  await page.getByLabel("Поиск продукта").fill("овсяные");
  await page.getByRole("button", { name: /^Овсяные хлопья/ }).click();
  await page.getByLabel("Порция").fill("50");
  await btn(page, "Добавить в «Завтрак»").click();
  await expect(page.getByRole("region", { name: "Завтрак" })).toContainText("Овсяные хлопья");
  const kcal = await page.getByTestId("kcal").innerText();
  expect(kcal).toMatch(/^[\d,]+ ккал/);

  // Свой продукт: калорий на этикетке нет — значение неизвестно, итог помечается «не меньше».
  await btn(page, "Добавить: Обед").click();
  await btn(page, "Ввести вручную").click();
  await page.getByLabel("Название").fill("Суп домашний");
  await page.getByLabel("Белки").fill("3");
  await btn(page, "Сохранить продукт").click();
  await page.getByLabel("Порция").fill("300");
  await btn(page, "Добавить в «Обед»").click();
  await expect(page.getByRole("region", { name: "Обед" })).toContainText("ккал —");
  await expect(page.getByTestId("kcal")).toContainText("≥");
  await expect(page.getByText("У части записей значения неизвестны", { exact: false })).toBeVisible();

  await page.getByRole("button", { name: "+250 мл" }).click();
  await expect(page.getByTestId("water")).toHaveText("250 мл");
  await page.getByRole("button", { name: "Отменить последнюю" }).click();
  await expect(page.getByTestId("water")).toHaveText("0 мл");

  // Завтра: повтор вчерашнего дня.
  await btn(page, "Предыдущий день").click();
  await btn(page, "Повторить день").click();
  await expect(page.getByText("Раньше этой даты записей питания нет.")).toBeVisible();
  await page.keyboard.press("Escape");
});

test("рецепт и список покупок из плана", async ({ page }) => {
  watch(page);
  await quickProfile(page);
  await tab(page, "Питание").click();
  await btn(page, "Рецепты").click();
  await btn(page, "Новый рецепт").click();
  await page.getByLabel("Название").fill("Омлет");
  await btn(page, "Добавить ингредиент").click();
  await page.getByLabel("Поиск продукта").fill("яйцо куриное");
  await page.getByRole("button", { name: /^Яйцо куриное целое/ }).click();
  await page.getByLabel("Порция").fill("120");
  await btn(page, "Добавить в рецепт").click();
  await expect(page.getByText("На 100 г:", { exact: false })).toContainText("148 ккал");
  await btn(page, "Сохранить").click();
  await btn(page, "Назад").click();
  await btn(page, "План питания").click();
  await btn(page, "Запланировать: Завтрак").click();
  await page.getByLabel("Поиск продукта").fill("омлет");
  await page.getByRole("button", { name: /^Омлет/ }).click();
  await btn(page, "В план").click();
  await btn(page, "Назад").click();
  await btn(page, "Покупки").click();
  await btn(page, "Добавить из плана на неделю").click();
  await expect(page.getByRole("list", { name: "Список покупок" })).toContainText("Яйцо куриное целое, сырое");
});

test("прогресс: пусто → одна точка → линия; каждая точка — запись", async ({ page }) => {
  watch(page);
  await quickProfile(page);
  await tab(page, "Прогресс").click();
  await expect(page.getByText("Записей веса пока нет", { exact: false })).toBeVisible();
  await btn(page, "Записать вес").click();
  await page.getByRole("dialog").getByLabel("Вес").fill("80");
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId("chart-point")).toHaveCount(1);
  await expect(page.getByText("Одна запись — линия появится со второй.")).toBeVisible();
  await btn(page, "Записать вес").click();
  const d = page.getByRole("dialog");
  const date = await d.locator("input[type=date]").inputValue();
  const prev = new Date(new Date(date).getTime() - 5 * 864e5).toISOString().slice(0, 10);
  await d.locator("input[type=date]").fill(prev);
  await d.getByLabel("Вес").fill("81,2");
  await d.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId("chart-point")).toHaveCount(2);
  await expect(page.locator(".chart__line")).toHaveCount(1);

  await btn(page, "Открыть замеры и фото").click();
  await btn(page, "Новые замеры").click();
  await page.getByRole("dialog").getByLabel("Талия").fill("84");
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByRole("list", { name: "История замеров" })).toContainText("Талия 84");
});

test("достижения: опыт за реальное занятие и пересчёт после удаления", async ({ page }) => {
  watch(page);
  await quickProfile(page);
  await tab(page, "Тренировки").click();
  await btn(page, "Свободное занятие").click();
  await btn(page, "Добавить упражнение").click();
  await page.getByLabel("Поиск упражнения").fill("отжимания");
  await page.getByRole("button", { name: /^Отжимания/ }).first().click();
  await page.getByLabel("Повторы").fill("15");
  await btn(page, "Записать подход").click();
  await expect(totals(page)).toContainText("15 повт.");
  await btn(page, "Завершить").click();
  await btn(page, "Завершить и сохранить").click();
  await btn(page, "Назад").click();
  await tab(page, "Профиль").click();
  await expect(page.getByRole("button", { name: /Уровень 1 · 52 XP/ })).toBeVisible();
  await tab(page, "Тренировки").click();
  await page.getByRole("list", { name: "История занятий" }).getByRole("button").first().click();
  await btn(page, "Удалить занятие").click();
  await btn(page, /Удалить/).last().click();
  await expect(page.getByRole("navigation", { name: "Разделы" })).toBeVisible();
  await tab(page, "Профиль").click();
  await expect(page.getByRole("button", { name: /Уровень 1 · 0 XP/ })).toBeVisible();
});

test("каталог: фильтр по мышце, карта мышц, 3D грузится только на своём экране", async ({ page }) => {
  watch(page);
  const scripts: string[] = [];
  page.on("request", (r) => r.resourceType() === "script" && scripts.push(r.url()));
  // three.js: в dev — модули node_modules/three, в production-сборке — чанк assets/stage-*.js.
  const isThree = (u: string) => /three|\/assets\/stage-[\w-]+\.js/.test(u);
  await quickProfile(page);
  expect(scripts.some(isThree), "three.js не грузится на главной").toBe(false);
  await tab(page, "Тренировки").click();
  await btn(page, "Каталог упражнений").click();
  await page.getByLabel("Мышцы").selectOption({ label: "Бицепс" });
  await expect(page.getByRole("button", { name: /^Сгибание рук с гантелями/ })).toBeVisible();
  await btn(page, "Карта мышц").click();
  await page.getByRole("button", { name: "Икры" }).last().click();
  await expect(page.getByText(/Икры: \d+/)).toBeVisible();
  expect(scripts.some(isThree), "2D-карта не тянет 3D").toBe(false);
  // 3D-режим карты: нажатие на фигуру выбирает мышцу и ведёт к тому же списку упражнений.
  await page.getByRole("radio", { name: "3D-фигура" }).click();
  const fig = page.getByTestId("anatomy3d");
  await expect(fig.locator("canvas")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Готовим фигуру")).toBeHidden({ timeout: 20_000 });
  const box = (await fig.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.45);
  await expect(page.getByText(/^Пресс: \d+/)).toBeVisible();
  await expect(page.locator(".legend3d")).toContainText("выбрано: Пресс");
  await page.getByRole("radio", { name: "Сзади" }).click();
  await page.getByRole("radio", { name: "Ноги" }).click();
  await page.getByRole("button", { name: "Икры" }).last().click();
  await expect(page.getByText(/Икры: \d+/)).toBeVisible();
  await expect(fig).toHaveAttribute("data-running", "0"); // статичная фигура не рисует кадры без причины
  await btn(page, "Назад").click();
  await page.getByLabel("Мышцы").selectOption({ label: "Грудь" });
  await page.getByRole("button", { name: /^Жим штанги лёжа/ }).click();
  await btn(page, "Техника в 3D").click();
  await expect(page.getByTestId("stage3d").locator("canvas")).toBeVisible({ timeout: 15_000 });
  expect(scripts.some(isThree)).toBe(true);
  await expect(page.getByText("Готовим фигуру")).toBeHidden({ timeout: 20_000 });
  await expect(page.locator(".legend3d")).toContainText("основная нагрузка: Грудь");
  const stage = page.getByTestId("stage3d");
  await expect(stage).toHaveAttribute("data-running", "1");
  // В фоне цикл отрисовки останавливается и возобновляется при возврате.
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(stage).toHaveAttribute("data-running", "0");
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(stage).toHaveAttribute("data-running", "1");
  await btn(page, "Пауза").click();
  await expect(btn(page, "Продолжить")).toBeVisible();
  await expect(stage).toHaveAttribute("data-running", "0"); // на паузе кадры только по движению камеры
  // Фигура на сцене: доля светлых серых пикселей тела. D4 (09): в режиме «Манекен» сцена была пустой —
  // кости манекена жили внутри сетки фигуры, и её скрытие прятало манекен вместе с ней.
  const bodyPx = async () => {
    await page.waitForTimeout(300);
    const png = (await stage.screenshot()).toString("base64");
    return page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = new OffscreenCanvas(img.width, img.height);
      const g = c.getContext("2d")!;
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, img.width, img.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (Math.min(d[i], d[i + 1], d[i + 2]) > 150 && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) < 40) n++;
      return n / (d.length / 4);
    }, png);
  };
  expect(await bodyPx(), "фигура видна").toBeGreaterThan(0.01);
  await page.getByRole("radio", { name: "Манекен" }).click();
  await expect(page.locator(".legend3d")).toHaveCount(0);
  expect(await bodyPx(), "манекен виден").toBeGreaterThan(0.01);
  await page.getByRole("radio", { name: "Фигура" }).click();
  await btn(page, "Сбросить ракурс").click();
  await btn(page, "Продолжить").click();
  await page.getByRole("radio", { name: "Приседание со штангой" }).click();
  await page.getByRole("radio", { name: "1,5×" }).click();
  await page.getByRole("radio", { name: "Спереди" }).click();
  await expect(page.getByText("Таз назад и вниз", { exact: false })).toBeVisible();
});

test("без WebGL выбор и описание техники доступны", async ({ page }) => {
  watch(page);
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (/webgl/.test(type)) return null;
      return (orig as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof orig;
  });
  await quickProfile(page);
  await tab(page, "Тренировки").click();
  await btn(page, "Каталог упражнений").click();
  await page.getByLabel("Поиск упражнения").fill("подтягивания");
  await page.getByRole("button", { name: /^Подтягивания/ }).first().click();
  await btn(page, "Техника в 3D").click();
  await expect(page.getByText("3D недоступно на этом устройстве")).toBeVisible();
  await expect(page.getByText("Тянитесь грудью к перекладине", { exact: false })).toBeVisible();
  await btn(page, "Карта мышц").click();
  await expect(page.getByRole("heading", { name: "Карта мышц" })).toBeVisible();
  await page.getByRole("radio", { name: "3D-фигура" }).click();
  await expect(page.getByText("3D недоступно на этом устройстве — выбор мышц работает на 2D-карте.")).toBeVisible();
  await page.getByRole("button", { name: "Икры" }).last().click();
  await expect(page.getByText(/Икры: \d+/)).toBeVisible();
});
