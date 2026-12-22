// Сквозной путь тренировки на реальных локальных данных (IndexedDB временного профиля браузера), без демо-флагов.
import { expect, test } from "@playwright/test";
import { btn, checkWatch, quickProfile, tab, totals, watch } from "./helpers";

test.afterEach(async ({ page }) => checkWatch(page));

const progress = (page: import("@playwright/test").Page) => page.getByTestId("plan-progress");

test("сценарий А: план 2 + 2 подхода; 1 480 → перезагрузка → 1 680 → 1 640 → 1 480 → история", async ({ page }) => {
  watch(page);
  await quickProfile(page);

  // Своя программа из текста: два упражнения по два подхода.
  await tab(page, "Тренировки").click();
  await btn(page, "Импорт").click();
  await page.getByLabel("Текст программы").fill("Грудь и бицепс:\nЖим лёжа 2x8 80 кг\nСгибание рук с гантелями 2x10 20 кг");
  await btn(page, "Распознать").click();
  await expect(page.getByText("Жим штанги лёжа", { exact: true })).toBeVisible();
  await btn(page, "Сохранить программу").click();
  await expect(page.getByLabel("Название", { exact: true })).toHaveValue("Моя программа");
  await btn(page, "Назад без сохранения").click();
  await btn(page, /Начать: Грудь и бицепс/).click();

  // «Начать» → сразу первое упражнение.
  await expect(page.getByRole("heading", { name: "Жим штанги лёжа" })).toBeVisible();
  await page.getByLabel("Вес").fill("80");
  await page.getByLabel("Повторы").fill("8");
  await btn(page, "Записать подход").click();
  await expect(totals(page)).toHaveText("1 подход · 8 повт. · 640 кг");
  await btn(page, /^Повторить 80/).click();
  await expect(totals(page)).toHaveText("2 подхода · 16 повт. · 1 280 кг");

  // План первого упражнения выполнен — курсор на втором.
  await expect(page.getByRole("heading", { name: "Сгибание рук с гантелями" })).toBeVisible();
  await page.getByLabel("Вес").fill("20");
  await page.getByLabel("Повторы").fill("10");
  await btn(page, "Записать подход").click();
  await expect(totals(page)).toHaveText("3 подхода · 26 повт. · 1 480 кг");
  await expect(progress(page)).toContainText("По плану: 3 из 4 подходов");

  // Закрыли приложение и вернулись.
  await page.reload();
  await btn(page, "Продолжить").first().click();
  await expect(page.getByRole("heading", { name: "Сгибание рук с гантелями" })).toBeVisible();
  await expect(totals(page)).toHaveText("3 подхода · 26 повт. · 1 480 кг");

  await btn(page, /^Повторить 20/).click();
  await expect(totals(page)).toHaveText("4 подхода · 36 повт. · 1 680 кг");
  // План выполнен, но занятие само не завершается.
  await expect(progress(page)).toContainText("По плану: 4 из 4 подходов — всё выполнено");
  await expect(btn(page, "Завершить")).toBeVisible();

  // Исправить последний на 20 × 8.
  await page.getByRole("button", { name: /^Исправить подход/ }).last().click();
  const sheet = page.getByRole("dialog", { name: "Исправить подход" });
  await sheet.getByLabel("Повторы").fill("8");
  await sheet.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(totals(page)).toHaveText("4 подхода · 34 повт. · 1 640 кг");

  // Удалить исправленный.
  await page.getByRole("button", { name: /^Исправить подход/ }).last().click();
  await sheet.getByRole("button", { name: "Удалить подход" }).click();
  await sheet.getByRole("button", { name: "Подтвердить удаление" }).click();
  await expect(totals(page)).toHaveText("3 подхода · 26 повт. · 1 480 кг");

  await btn(page, "Завершить").click();
  await btn(page, "Завершить и сохранить").click();
  await expect(page.getByText("Занятие завершено")).toBeVisible(); // уведомление — только после записи
  await expect(totals(page)).toHaveText("3 подхода · 26 повт. · 1 480 кг");

  // История после повторного открытия.
  await page.reload();
  await tab(page, "Тренировки").click();
  const hist = page.getByRole("list", { name: "История занятий" });
  await expect(hist.getByText("Моя программа")).toBeVisible();
  await hist.getByRole("button").first().click();
  await expect(totals(page)).toHaveText("3 подхода · 26 повт. · 1 480 кг");
  // Просмотр не создаёт записей: подходов по-прежнему три.
  await expect(page.locator("ol.sets:visible li")).toHaveCount(3);
});

test("сценарий Б: импорт 2×8 и 3×10 — 3 из 5, перезагрузка → второе упражнение, 5 из 5 = 1 880 без автозавершения", async ({ page }) => {
  watch(page);
  await quickProfile(page);
  await tab(page, "Тренировки").click();
  await btn(page, "Импорт").click();
  await page.getByLabel("Текст программы").fill("Жим лёжа 2x8 80 кг\nСгибание рук с гантелями 3x10 20 кг");
  await btn(page, "Распознать").click();
  await btn(page, "Сохранить программу").click();
  await btn(page, "Назад без сохранения").click();
  await btn(page, /^Начать/).first().click();

  await page.getByLabel("Вес").fill("80");
  await page.getByLabel("Повторы").fill("8");
  await btn(page, "Записать подход").click();
  await btn(page, /^Повторить 80/).click();
  await expect(page.getByRole("heading", { name: "Сгибание рук с гантелями" })).toBeVisible();
  await page.getByLabel("Вес").fill("20");
  await page.getByLabel("Повторы").fill("10");
  await btn(page, "Записать подход").click();
  await expect(totals(page)).toHaveText("3 подхода · 26 повт. · 1 480 кг");
  await expect(progress(page)).toHaveText("По плану: 3 из 5 подходов");

  await page.reload();
  await btn(page, "Продолжить").first().click();
  await expect(page.getByRole("heading", { name: "Сгибание рук с гантелями" })).toBeVisible();
  await expect(page.locator(".now__set:visible").filter({ hasText: "Подход 2 из 3" })).toBeVisible();
  await expect(progress(page)).toHaveText("По плану: 3 из 5 подходов");

  await btn(page, /^Повторить 20/).click();
  // Четвёртый подход — занятие продолжается, осталось ещё один.
  await expect(page.locator(".now__set:visible").filter({ hasText: "Подход 3 из 3" })).toBeVisible();
  await expect(btn(page, "Завершить")).toBeVisible();
  await expect(progress(page)).toHaveText("По плану: 4 из 5 подходов");
  await btn(page, /^Повторить 20/).click();
  await expect(totals(page)).toHaveText("5 подходов · 46 повт. · 1 880 кг");
  await expect(progress(page)).toContainText("По плану: 5 из 5 подходов — всё выполнено");
  await expect(btn(page, "Завершить")).toBeVisible();
  await page.reload();
  await btn(page, "Продолжить").first().click();
  await expect(totals(page)).toHaveText("5 подходов · 46 повт. · 1 880 кг");
});

test("свободная пробежка без веса и подходов", async ({ page }) => {
  watch(page);
  await quickProfile(page);
  await tab(page, "Тренировки").click();
  await btn(page, "Свободное занятие").click();
  // Экран занятия открыт: заголовок экрана (h1). Строгий getByText ловил кадр 7–9 мс, когда карточка занятия на вкладке уже есть, а переход ещё нет (09.1).
  await expect(page.getByRole("heading", { level: 1, name: "Свободное занятие" })).toBeVisible();
  await btn(page, "Добавить упражнение").click();
  await page.getByRole("searchbox").or(page.getByLabel(/Поиск/)).first().fill("бег");
  await page.getByRole("button", { name: /^Бег/ }).first().click();
  await expect(page.getByLabel("Вес")).toHaveCount(0);
  await page.getByLabel("Дистанция").fill("5,2");
  await page.getByLabel("Время").fill("28:30");
  await btn(page, "Записать подход").click();
  await expect(totals(page)).toContainText("5,2 км");
  await expect(totals(page)).not.toContainText("кг");
  await btn(page, "Завершить").click();
  await btn(page, "Завершить и сохранить").click();
  await expect(page.getByText("Занятие завершено")).toBeVisible(); // уведомление — только после записи
  await page.reload();
  await tab(page, "Тренировки").click();
  await expect(page.getByRole("list", { name: "История занятий" }).getByRole("button")).toHaveCount(1);
});

test("конструктор: свои упражнения из каталога, суперсет, порядок, «Сохранить и начать» → первое упражнение", async ({ page }) => {
  watch(page);
  await quickProfile(page);
  await tab(page, "Тренировки").click();
  await btn(page, "Создать программу").click();
  await page.getByLabel("Название", { exact: true }).fill("Дом");
  for (const q of ["отжимания", "приседания без веса"]) {
    await btn(page, "Добавить упражнение").click();
    await page.getByLabel("Поиск упражнения").fill(q);
    await page.getByRole("button", { name: new RegExp(`^${q.split(" ")[0]}`, "i") }).first().click();
  }
  const list = page.locator("ol.plist > li");
  await expect(list).toHaveCount(2);
  await btn(page, /^Ниже: Отжимания/).click();
  await expect(list.first()).toContainText(/Присед/);
  await page.getByRole("button", { name: "Суперсет со следующим" }).click();
  await expect(list.first()).toContainText("Суперсет 1/2");
  await btn(page, "Сохранить и начать").click();
  await expect(page.getByRole("heading", { name: /Присед/ })).toBeVisible();
  await expect(page.getByText(/Суперсет/).first()).toBeVisible();
  // Повтор занятия «Продолжить» с главной не создаёт второе занятие.
  await btn(page, "На главную").click();
  await tab(page, "Главная").click();
  await btn(page, "Продолжить").first().click();
  await expect(page.getByRole("heading", { name: /Присед/ })).toBeVisible();
});

test("фильтры по месту и инвентарю → выбор в редакторе; замена во время занятия; плавание в метрах", async ({ page }) => {
  watch(page);
  await quickProfile(page);
  await tab(page, "Тренировки").click();
  await btn(page, "Создать программу").click();
  await page.getByLabel("Название", { exact: true }).fill("Дом с гантелями");
  await btn(page, "Добавить упражнение").click();
  await page.getByLabel("Место").selectOption({ label: "Дом" });
  await page.getByLabel("Инвентарь").selectOption({ label: "Гантели" });
  await page.getByLabel("Мышцы").selectOption({ label: "Бицепс" });
  // Только подходящее: штанга и зал отфильтрованы.
  await expect(page.getByRole("button", { name: /^Сгибание рук со штангой/ })).toHaveCount(0);
  await page.getByRole("button", { name: /^Сгибание рук с гантелями/ }).click();
  await expect(page.locator("ol.plist > li")).toHaveCount(1);
  await expect(page.locator("ol.plist > li").first()).toContainText("Сгибание рук с гантелями");
  await btn(page, "Сохранить и начать").click();
  await expect(page.getByRole("heading", { name: "Сгибание рук с гантелями" })).toBeVisible();

  // Замена до первого подхода: упражнение меняется, план остаётся.
  await btn(page, "Действия с упражнением Сгибание рук с гантелями").click();
  await page.getByRole("button", { name: /Заменить упражнение/ }).click();
  await page.getByLabel("Поиск упражнения").fill("молотки");
  await page.getByRole("button", { name: /^Молотки с гантелями/ }).click();
  await expect(page.getByRole("heading", { name: "Молотки с гантелями" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Сгибание рук с гантелями" })).toHaveCount(0);
  await page.getByLabel("Вес").fill("12,5");
  await page.getByLabel("Повторы").fill("12");
  await btn(page, "Записать подход").click();
  await expect(totals(page)).toHaveText("1 подход · 12 повт. · 150 кг");

  // Плавание: дистанция в метрах, вес и повторы не спрашиваются.
  await btn(page, "Добавить упражнение").click();
  await page.getByLabel("Поиск упражнения").fill("плавание");
  await page.getByRole("button", { name: /^Плавание/ }).click();
  await expect(page.getByRole("heading", { name: "Плавание" })).toBeVisible();
  await expect(page.getByLabel("Вес")).toHaveCount(0);
  await page.getByLabel("Дистанция").fill("1500");
  await page.getByLabel("Время").fill("32:00");
  await btn(page, "Записать подход").click();
  await expect(totals(page)).toHaveText("2 подхода · 12 повт. · 150 кг · 1,5 км · 32:00");
  // План плавания (1 подход) выполнен — курсор вернулся к незавершённому упражнению; открываем плавание из списка.
  await page.getByRole("navigation", { name: "Упражнения занятия" }).getByRole("button", { name: /Плавание/ }).click();
  await expect(page.getByRole("list", { name: "Записанные подходы" })).toContainText("1 500 м · 32:00");
});
