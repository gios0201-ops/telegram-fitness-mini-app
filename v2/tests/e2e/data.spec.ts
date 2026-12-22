// Данные: облако Telegram (эмулятор), изоляция аккаунтов, недоступное облако, резерв на устройстве,
// резервный файл на чистых данных, перенос fit_v*, демо отдельно от личных данных.
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { Repository, type Store as LegacyStore } from "../../../src/storage";
import { weightSchema } from "../../../src/domain";
import { btn, checkWatch, cloudKeys, quickProfile, setEmu, tab, telegramEmu, watch } from "./helpers";

test.afterEach(async ({ page }) => checkWatch(page));

async function addWeight(page: Page, kg: string) {
  await tab(page, "Прогресс").click();
  await btn(page, "Записать вес").click();
  await page.getByRole("dialog").getByLabel("Вес").fill(kg);
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText(`${kg} кг`, { exact: true })).toBeVisible();
}
async function syncStatus(page: Page) {
  await tab(page, "Профиль").click();
  await btn(page, /Данные и резерв/).click();
  return page.getByTestId("sync-status");
}

test("Telegram: запись уходит в облако только ключами r2_*, ключи прежней версии не тронуты", async ({ page }) => {
  watch(page);
  await telegramEmu(page, {}, { "emu-cloud:1001:fit_v1_profile": '{"sex":"male"}' });
  await quickProfile(page);
  await addWeight(page, "81,5");
  const status = await syncStatus(page);
  await expect(status).toHaveText("Синхронизировано", { timeout: 10_000 });
  const keys = await cloudKeys(page);
  expect(keys.filter((k) => !k.startsWith("r2_"))).toEqual(["fit_v1_profile"]);
  expect(await page.evaluate(() => localStorage.getItem("emu-cloud:1001:fit_v1_profile"))).toBe('{"sex":"male"}');
  expect(keys).toContain("r2_acct");
  expect(keys.some((k) => k.startsWith("r2_p_weight_"))).toBe(true);
  // Системная «Назад» Telegram закрывает экран.
  expect(await page.evaluate(() => (window as unknown as { __tgBackVisible: () => boolean }).__tgBackVisible())).toBe(true);
  await page.evaluate(() => (window as unknown as { __tgBack: () => void }).__tgBack());
  await expect(page.getByRole("heading", { name: "Данные и резерв" })).toHaveCount(0);
});

test("второй аккаунт на том же устройстве не видит чужой профиль; недоступное облако не открывает профиль само", async ({ page }) => {
  watch(page);
  await telegramEmu(page);
  await quickProfile(page, { name: "Ольга" });
  await addWeight(page, "70");

  await setEmu(page, { userId: 2002, name: "Пётр" });
  await page.reload();
  await expect(btn(page, "Начать")).toBeVisible();
  await expect(page.getByText("Ольга")).toHaveCount(0);

  await setEmu(page, { userId: 1001, cloudDown: true });
  await page.reload();
  await expect(page.getByText("Не удалось подтвердить аккаунт Telegram")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Разделы" })).toHaveCount(0);
  // Явный выбор человека: копия на этом устройстве.
  await btn(page, "Открыть копию на этом устройстве без облака").click();
  await tab(page, "Прогресс").click();
  await expect(page.getByText("70 кг", { exact: true })).toBeVisible();

  await setEmu(page, { userId: 1001 });
  await page.reload();
  await tab(page, "Прогресс").click();
  await expect(page.getByText("70 кг", { exact: true })).toBeVisible();
});

test("второе устройство получает записи из облака", async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  watch(a);
  await telegramEmu(a);
  await quickProfile(a);
  await addWeight(a, "77,7");
  await expect(await syncStatus(a)).toHaveText("Синхронизировано", { timeout: 10_000 });
  const cloud = await a.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith("emu-cloud:"))));
  checkWatch(a);

  // Другое устройство: пустая локальная база, то же облако.
  const b = await (await browser.newContext()).newPage();
  watch(b);
  await telegramEmu(b, {}, cloud);
  await b.goto("./");
  await expect(b.getByRole("navigation", { name: "Разделы" })).toBeVisible({ timeout: 10_000 });
  await tab(b, "Прогресс").click();
  await expect(b.getByText("77,7 кг", { exact: true })).toBeVisible();
  checkWatch(b);
});

test("резервный файл: сохранить → восстановить на чистых данных с предпросмотром", async ({ browser }) => {
  const a = await (await browser.newContext({ acceptDownloads: true })).newPage();
  watch(a);
  await quickProfile(a);
  await addWeight(a, "80");
  await tab(a, "Профиль").click();
  await btn(a, /Данные и резерв/).click();
  const [download] = await Promise.all([a.waitForEvent("download"), btn(a, "Сохранить файл").click()]);
  const file = await download.path();
  const text = readFileSync(file, "utf8");
  expect(JSON.parse(text)).toMatchObject({ format: "rost-v2-backup", photosIncluded: false });
  checkWatch(a);

  const b = await (await browser.newContext()).newPage();
  watch(b);
  await quickProfile(b, { name: "Чистый" });
  await tab(b, "Профиль").click();
  await btn(b, /Данные и резерв/).click();
  await b.getByTestId("restore-input").setInputFiles(file);
  const dialog = b.getByRole("dialog", { name: "Восстановление" });
  await expect(dialog.getByText("Контрольная сумма совпала", { exact: false })).toBeVisible();
  await expect(dialog.getByTestId("restore-preview")).toContainText("Вес");
  // Повреждённый файл не применяется.
  await dialog.getByRole("button", { name: "Объединить с текущими" }).click();
  await expect(b.getByText(/Восстановлено записей: \d+/)).toBeVisible();
  await b.getByRole("button", { name: "Назад" }).click();
  await tab(b, "Прогресс").click();
  await expect(b.getByText("80 кг", { exact: true })).toBeVisible();

  await tab(b, "Профиль").click();
  await btn(b, /Данные и резерв/).click();
  await b.getByTestId("restore-input").setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from(text.replace('"kg":80', '"kg":90')) });
  await expect(b.getByText(/Контрольная сумма не совпадает/)).toBeVisible();
  checkWatch(b);
});

test("резерв в DeviceStorage восстанавливается на чистой локальной базе", async ({ page }) => {
  watch(page);
  await telegramEmu(page);
  await quickProfile(page);
  await addWeight(page, "79");
  await tab(page, "Профиль").click();
  await btn(page, /Данные и резерв/).click();
  await btn(page, "Обновить сейчас").click();
  await expect(page.getByText(/Обновлён/)).toBeVisible();
  await btn(page, "Восстановить").click();
  await expect(page.getByRole("dialog", { name: "Восстановление" }).getByText("Контрольная сумма совпала", { exact: false })).toBeVisible();
});

test("перенос из прежней версии: только чтение, сверка, без дублей", async ({ page }) => {
  watch(page);
  // Фикстура создаётся кодом действующей версии.
  const map = new Map<string, string>();
  const legacy: LegacyStore = { keys: async () => [...map.keys()], get: async (k) => Object.fromEntries(k.map((x) => [x, map.get(x) ?? ""])), set: async (k, v) => void map.set(k, v), remove: async (k) => void map.delete(k) };
  const repo = new Repository(legacy);
  for (const [kg, reps] of [
    [60, 10],
    [60, 10],
  ]) {
    const id = crypto.randomUUID();
    const value = { id, exerciseId: "bench", name: "Жим лёжа", muscle: "chest", date: "2026-11-02", day: "Push", workoutId: "2026-11-02_Push", kg, reps, note: "", createdAt: "2026-11-02T18:00:00.000Z" } as const;
    await repo.appendEvent("2026-11-02", { id: crypto.randomUUID(), target: id, parents: [], value });
  }
  await repo.save("fit_v1_weight_2026-11-02", { date: "2026-11-02", kg: 82 }, weightSchema);
  const seed = Object.fromEntries([...map].map(([k, v]) => [`emu-cloud:1001:${k}`, v]));
  await telegramEmu(page, {}, seed);
  await page.goto("./");
  await btn(page, "Перенести записи из прежней версии").click();
  await btn(page, "Найти записи").click();
  await expect(page.getByText("2 · 1 200 кг")).toBeVisible();
  await btn(page, "Перенести").click();
  await expect(page.getByText(/Перенесено и сверено: 1 занятий, 2 подходов/)).toBeVisible();
  for (const [k, v] of map) expect(await page.evaluate((key) => localStorage.getItem(key), `emu-cloud:1001:${k}`)).toBe(v);
  await btn(page, "На главную").click();
  await tab(page, "Тренировки").click();
  await expect(page.getByRole("list", { name: "История занятий" }).getByRole("button")).toHaveCount(1);
});

test("демо отдельно от личных данных", async ({ page }) => {
  watch(page);
  await quickProfile(page, { name: "Личный" });
  await page.goto("./?demo&state=active");
  await expect(page.getByText("Тренировка идёт").first()).toBeVisible();
  await tab(page, "Профиль").click();
  await btn(page, "Выйти из демо").click();
  await tab(page, "Профиль").click();
  await expect(page.getByRole("heading", { name: "Личный" })).toBeVisible();
  await tab(page, "Тренировки").click();
  await expect(page.getByText("Завершённых занятий пока нет.")).toBeVisible();
});
