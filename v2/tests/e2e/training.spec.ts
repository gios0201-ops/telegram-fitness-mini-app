// Ревью 09: тренировки — режимы подходов переживают сохранение, таймер отдыха в фоне, двойное касание, повторный опыт,
// календарь: прошлая дата, полночь, переход недели, план без записи не становится выполненным. Время управляется page.clock.
import { expect, test, type Page } from "@playwright/test";
import { btn, checkWatch, quickProfile, tab, totals, watch } from "./helpers";

test.afterEach(async ({ page }) => checkWatch(page));

async function addExercise(page: Page, q: string, name: RegExp) {
  await btn(page, "Добавить упражнение").click();
  await page.getByLabel("Поиск упражнения").fill(q);
  await page.getByRole("button", { name }).first().click();
}
const xp = async (page: Page) => {
  await tab(page, "Профиль").click();
  return (await page.getByText(/Уровень \d+ · \d+ XP/).first().innerText()).trim();
};

test("режимы: дроп-сет, интервалы, круг, RPE/RIR доступны из интерфейса и переживают сохранение и перезагрузку", async ({ page }) => {
  watch(page);
  await quickProfile(page);
  await tab(page, "Тренировки").click();
  await btn(page, "Создать программу").click();
  await page.getByLabel("Название", { exact: true }).fill("Режимы");
  await addExercise(page, "жим штанги лёжа", /^Жим штанги лёжа/);
  await addExercise(page, "отжимания", /^Отжимания/);
  await addExercise(page, "приседания без веса", /^Приседания/);
  const items = page.locator("ol.plist > li");
  await expect(items).toHaveCount(3);
  // Дроп-сет.
  await items.nth(0).locator(".plist__main").click();
  await page.getByRole("dialog").getByRole("checkbox", { name: /Дроп-сет/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Готово" }).click();
  await expect(items.nth(0)).toContainText("дроп-сет");
  // Интервалы.
  await items.nth(1).locator(".plist__main").click();
  await page.getByRole("dialog").getByRole("radio", { name: "Интервалы" }).click();
  await page.getByRole("dialog").getByLabel("Работа").fill("0:30");
  await page.getByRole("dialog").getByLabel("Отдых").fill("15");
  await page.getByRole("dialog").getByLabel("Раунды").fill("4");
  await page.getByRole("dialog").getByRole("button", { name: "Готово" }).click();
  const intervalText = (await items.nth(1).locator(".row__sub").innerText()).trim();
  expect(intervalText).toMatch(/4/);
  // Круг из второго и третьего.
  await items.nth(1).getByRole("button", { name: "В круг" }).click();
  await expect(items.nth(1)).toContainText("Круг 1/2");
  await btn(page, "Сохранить программу").click();
  await expect(page.getByText("Программа создана")).toBeVisible(); // уведомление — только после записи в IndexedDB
  await page.reload();
  await tab(page, "Тренировки").click();
  await btn(page, "Изменить программу Режимы").click();
  await expect(items.nth(0)).toContainText("дроп-сет");
  await expect(items.nth(1)).toContainText("Круг 1/2");
  await expect(items.nth(2)).toContainText("Круг 2/2");
  await expect(items.nth(1).locator(".row__sub")).toHaveText(intervalText);
  // RPE / RIR в занятии.
  await btn(page, "Сохранить программу").click();
  await tab(page, "Тренировки").click();
  await page.getByRole("button", { name: /^Начать: / }).first().click();
  await expect(page.getByRole("heading", { name: "Жим штанги лёжа" })).toBeVisible();
  await page.getByLabel("Вес").fill("60");
  await page.getByLabel("Повторы").fill("10");
  await btn(page, "Добавить RPE / RIR").click();
  await page.getByLabel("RPE").fill("8,5");
  await page.getByLabel("RIR").fill("2");
  await btn(page, "Записать подход").click();
  await expect(page.locator("ol.sets:visible")).toContainText("RPE 8,5, RIR 2");
  await page.reload();
  await btn(page, "Продолжить").first().click();
  await btn(page, "Жим штанги лёжа").or(page.getByRole("heading", { name: "Жим штанги лёжа" })).first().waitFor();
  await expect(page.getByText("RPE 8,5, RIR 2").first()).toBeVisible();
});

test("таймер отдыха идёт в фоне и после перезагрузки; двойное касание не дублирует подход; опыт не начисляется повторно", async ({ page }) => {
  watch(page);
  await page.clock.install({ time: new Date("2026-12-23T10:00:00+03:00") });
  await quickProfile(page);
  await tab(page, "Тренировки").click();
  await btn(page, "Импорт").click();
  await page.getByLabel("Текст программы").fill("Сила:\nЖим лёжа 3x5 100 кг отдых 2 мин");
  await btn(page, "Распознать").click();
  await btn(page, "Сохранить программу").click();
  await btn(page, "Назад без сохранения").click();
  await btn(page, /Начать: Сила/).click();
  await page.getByLabel("Вес").fill("100");
  await page.getByLabel("Повторы").fill("5");
  await btn(page, "Записать подход").dblclick();
  await expect(totals(page)).toHaveText("1 подход · 5 повт. · 500 кг");
  await expect(page.getByText(/Отдых\s*2:00/)).toBeVisible();
  // Свернули на минуту, затем приложение перезапустилось.
  await page.clock.fastForward("01:00");
  await page.reload();
  await btn(page, "Продолжить").first().click();
  await expect(page.getByText(/Отдых\s*(1:00|0:59)/)).toBeVisible();
  await expect(totals(page)).toHaveText("1 подход · 5 повт. · 500 кг");
  await page.clock.fastForward("01:05");
  await expect(page.getByText(/Отдых\s*\d/)).toHaveCount(0);
  await btn(page, /^Повторить 100/).dblclick();
  await expect(totals(page)).toHaveText("2 подхода · 10 повт. · 1 000 кг");
  await btn(page, "Завершить").click();
  await btn(page, "Завершить и сохранить").dblclick();
  await expect(page.getByText("Занятие завершено")).toBeVisible(); // уведомление — только после записи
  await expect(totals(page)).toHaveText("2 подхода · 10 повт. · 1 000 кг");
  await page.reload();
  const before = await xp(page);
  expect(before).toMatch(/[1-9]\d* XP/);
  await page.reload();
  expect(await xp(page)).toBe(before);
  await tab(page, "Тренировки").click();
  await expect(page.getByRole("list", { name: "История занятий" }).getByRole("button")).toHaveCount(1);
});

test("календарь: занятие за прошлый день, план без записи не становится выполненным, полночь и новая неделя", async ({ page }) => {
  watch(page);
  // Среда 23.12.2026, за две минуты до полуночи.
  await page.clock.install({ time: new Date("2026-12-23T23:58:00+03:00") });
  await quickProfile(page);
  await tab(page, "Тренировки").click();
  await btn(page, "Создать программу").click();
  await page.getByLabel("Название", { exact: true }).fill("По вторникам");
  await page.getByRole("group", { name: "Дни недели" }).getByRole("checkbox", { name: "Вт" }).click();
  await addExercise(page, "отжимания", /^Отжимания/);
  await btn(page, "Сохранить программу").click();
  await tab(page, "Главная").click();
  // Вторник 22-го был по плану, записей нет — так и показано, выполненным он не стал.
  await expect(page.getByRole("button", { name: /^Вторник, 22 декабря: по плану, не отмечено/ })).toBeVisible();
  await page.getByRole("button", { name: /^Вторник, 22 декабря/ }).click();
  await expect(page.getByText("Было по плану, записей нет.")).toBeVisible();
  // Запись за понедельник 21-го.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Понедельник, 21 декабря/ }).click();
  await btn(page, "Записать занятие за этот день").click();
  await addExercise(page, "бег", /^Бег/);
  await page.getByLabel("Дистанция").fill("3");
  await page.getByLabel("Время").fill("18:00");
  await btn(page, "Записать подход").click();
  await btn(page, "Завершить").click();
  await btn(page, "Завершить и сохранить").click();
  await expect(page.getByText("Занятие завершено")).toBeVisible(); // уведомление — только после записи
  await expect(totals(page)).toContainText("3 км");
  await page.reload();
  await expect(page.getByRole("button", { name: /^Понедельник, 21 декабря: есть запись/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Среда, 23 декабря: без плана/ })).toHaveAttribute("aria-current", "date");
  // Полночь: «сегодня» переходит на четверг без перезапуска.
  await page.clock.fastForward("03:00");
  await expect(page.getByRole("button", { name: /^Четверг, 24 декабря/ })).toHaveAttribute("aria-current", "date");
  // Новая неделя: понедельник 28-го.
  await page.clock.fastForward(96 * 3600 * 1000);
  await page.reload();
  await expect(page.getByRole("button", { name: /^Понедельник, 28 декабря/ })).toHaveAttribute("aria-current", "date");
  await expect(page.getByRole("button", { name: /^Вторник, 29 декабря: по плану/ })).toBeVisible();
  // Прошлое занятие осталось за 21-м.
  await tab(page, "Тренировки").click();
  await expect(page.getByRole("list", { name: "История занятий" }).getByRole("button")).toHaveCount(1);
});
