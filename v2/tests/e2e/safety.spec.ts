// Ревью 09: сохранность данных в браузере на эмуляторе Telegram (tests/emu). Синтетические аккаунты 1001 / 2002 / 3003.
import { expect, test, type Page } from "@playwright/test";
import { btn, checkWatch, cloudKeys, quickProfile, setEmu, tab, telegramEmu, watch } from "./helpers";

test.afterEach(async ({ page }) => checkWatch(page));

async function addWeight(page: Page, kg: string) {
  await tab(page, "Прогресс").click();
  await btn(page, "Записать вес").click();
  await page.getByRole("dialog").getByLabel("Вес").fill(kg);
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText(`${kg} кг`, { exact: true })).toBeVisible();
}
async function openData(page: Page) {
  await tab(page, "Профиль").click();
  await btn(page, /Данные и резерв/).click();
  return page.getByTestId("sync-status");
}
const cloudValues = (page: Page, userId: number) =>
  page.evaluate((u) => Object.entries(localStorage).filter(([k]) => k.startsWith(`emu-cloud:${u}:r2_`) || k.startsWith(`emu-dev:${u}:`)).map(([, v]) => v).join("\n"), userId);

test("аккаунты A → B → неизвестный → A на одном origin: запись A, не успевшая уйти, не попадает к B и не теряется у A", async ({ page }) => {
  watch(page);
  await telegramEmu(page, { userId: 1001, name: "Анна", setDelay: 4000 });
  await quickProfile(page, { name: "Анна" });
  await addWeight(page, "70");
  // Ответ облака A задержан; переключаемся на B до его прихода.
  await setEmu(page, { userId: 2002, name: "Борис" });
  await page.reload();
  await expect(btn(page, "Начать")).toBeVisible();
  await expect(page.getByText("Анна")).toHaveCount(0);
  await quickProfile(page, { name: "Борис" });
  await tab(page, "Прогресс").click();
  await expect(page.getByText("70 кг", { exact: true })).toHaveCount(0);
  await addWeight(page, "90");
  await expect(await openData(page)).toHaveText("Синхронизировано", { timeout: 10_000 });
  expect(await cloudValues(page, 2002)).not.toContain('"kg":70');

  // Неизвестный аккаунт без связи с облаком: профиль не открывается, копии на устройстве не предлагается.
  await setEmu(page, { userId: 3003, name: "Гость", cloudDown: true });
  await page.reload();
  await expect(page.getByText("Не удалось подтвердить аккаунт Telegram")).toBeVisible();
  await expect(btn(page, "Открыть копию на этом устройстве без облака")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Разделы" })).toHaveCount(0);

  // Снова A: запись на месте, очередь отправляется в облако A, данных B нет.
  await setEmu(page, { userId: 1001, name: "Анна" });
  await page.reload();
  await tab(page, "Прогресс").click();
  await expect(page.getByText("70 кг", { exact: true })).toBeVisible();
  await expect(page.getByText("90 кг", { exact: true })).toHaveCount(0);
  await expect(await openData(page)).toHaveText("Синхронизировано", { timeout: 10_000 });
  const a = await cloudValues(page, 1001);
  expect(a).toContain('"kg":70');
  expect(a).not.toContain('"kg":90');
  expect(await cloudValues(page, 2002)).not.toContain('"kg":70');
  // Локальные базы раздельны.
  const dbs = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).filter((n) => n?.startsWith("rost-v2-")));
  expect(dbs).toHaveLength(2);
});

test("удаление всех записей: сбой сети на середине не теряет записи; облако недоступно — ничего не удаляется; удаление до конца", async ({ page }) => {
  const w = watch(page);
  await telegramEmu(page, {}, { "emu-cloud:1001:fit_v1_profile": '{"sex":"female"}' });
  await quickProfile(page);
  await addWeight(page, "64");
  await expect(await openData(page)).toHaveText("Синхронизировано", { timeout: 10_000 });
  const own = (await cloudKeys(page)).filter((k) => k.startsWith("r2_") && k !== "r2_acct");
  expect(own.length).toBeGreaterThan(2);

  // 1) Облако перестаёт отвечать после первого удаления.
  await setEmu(page, { userId: 1001, failRemoveAfter: 1 });
  await page.reload();
  await tab(page, "Профиль").click();
  await btn(page, "Удалить все мои записи").click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Удаление прервано");
  await page.getByRole("dialog").getByRole("button", { name: "Отмена" }).click();
  // Записи на устройстве целы, а облачная копия этого устройства восстанавливается следующей синхронизацией.
  await setEmu(page, { userId: 1001 });
  await page.reload();
  await tab(page, "Прогресс").click();
  await expect(page.getByText("64 кг", { exact: true })).toBeVisible();
  await expect(await openData(page)).toHaveText("Синхронизировано", { timeout: 10_000 });
  // 09.2: копия восстанавливается в пространстве ключей действующего поколения (r2_g<поколение>_…).
  const ns = `r2_g${await page.evaluate(() => localStorage.getItem("emu-cloud:1001:r2_gen"))}_`;
  await expect.poll(async () => (await cloudKeys(page)).filter((k) => k.startsWith(ns + "p_weight_")).length).toBeGreaterThan(0);
  await expect.poll(async () => (await cloudKeys(page)).filter((k) => k.startsWith(ns + "p_profile_")).length).toBeGreaterThan(0);

  // 2) Облако недоступно: удаление не начинается.
  await setEmu(page, { userId: 1001, cloudDown: true });
  await page.reload();
  await btn(page, "Открыть копию на этом устройстве без облака").click();
  await tab(page, "Профиль").click();
  await btn(page, "Удалить все мои записи").click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("ничего не удалено");
  await page.getByRole("dialog").getByRole("button", { name: "Отмена" }).click();
  await tab(page, "Прогресс").click();
  await expect(page.getByText("64 кг", { exact: true })).toBeVisible();

  // 3) Удаление до конца; повторное открытие — чистый профиль; ключ прежней версии не тронут.
  await setEmu(page, { userId: 1001 });
  await page.reload();
  await tab(page, "Профиль").click();
  await btn(page, "Удалить все мои записи").click();
  await expect(page.getByRole("dialog")).toContainText("на других устройствах");
  await page.getByRole("dialog").getByRole("button", { name: "Удалить", exact: true }).click();
  await expect(btn(page, "Начать")).toBeVisible();
  await page.reload();
  await expect(btn(page, "Начать")).toBeVisible();
  // 09.1: остаётся метка поколения облачной копии r2_gen (сменилась при удалении) — устройства с прежними записями их не вернут.
  expect((await cloudKeys(page)).sort()).toEqual(["fit_v1_profile", "r2_acct", "r2_gen"]);
  expect(await page.evaluate(() => localStorage.getItem("emu-cloud:1001:fit_v1_profile"))).toBe('{"sex":"female"}');
  w.errors.splice(0, w.errors.length, ...w.errors.filter((e) => !/CLOUD_UNAVAILABLE/.test(e)));
});

// Ревью 09.1 (внешняя проверка, без изменений): удаление между записью и 8-секундным таймером резерва на устройстве.
test("wipe before timer",async({page})=>{
watch(page);await telegramEmu(page,{});await quickProfile(page);await addWeight(page,"64");
await page.waitForTimeout(2100);
await tab(page, "Профиль").click();
await btn(page, "Удалить все мои записи").click();
await page.getByRole("dialog").getByRole("button", { name: "Удалить", exact: true }).click();
await expect(btn(page, "Начать")).toBeVisible();
const inspect=()=>page.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.includes("emu-dev:")).map(([k,v])=>[k,v.includes('"kg":64')]))
console.log("IMMEDIATELY",await inspect());
await page.waitForTimeout(9600);expect(await inspect()).toEqual([])
})

// 09.1: удаление во время незавершённых операций — идущая отправка в облако (ответ задержан на 3 с) и только что сделанная запись.
// Двойное нажатие запускает одно удаление; пока оно идёт, лист не закрывается (Escape), «Отмена» недоступна.
test("удаление во время идущей отправки и свежей записи: ни облако, ни резерв на устройстве не возвращают старое", async ({ page }) => {
  watch(page);
  await telegramEmu(page, { userId: 1001, setDelay: 3000 });
  await quickProfile(page);
  await addWeight(page, "64");
  await tab(page, "Профиль").click();
  await btn(page, "Удалить все мои записи").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Удалить", exact: true }).dblclick();
  await expect(dialog.getByRole("button", { name: /Удаляем/ })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Отмена" })).toBeDisabled();
  await expect(btn(page, "Начать")).toBeVisible({ timeout: 15_000 });
  const leftovers = () =>
    page.evaluate(() => Object.entries(localStorage).filter(([k]) => (k.startsWith("emu-dev:1001:") || k.startsWith("emu-cloud:1001:r2_")) && !/r2_(acct|gen)$/.test(k)).map(([k, v]) => [k, v.includes('"kg":64')]));
  expect(await leftovers()).toEqual([]);
  await page.waitForTimeout(10_000); // дольше таймеров резерва (8 с) и отправки
  expect(await leftovers()).toEqual([]);
  await page.reload();
  await expect(btn(page, "Начать")).toBeVisible();
  expect(await leftovers()).toEqual([]);
});

// 09.1: новое устройство, облако с профилем не отдало страницы — приветствие и «Начать» не показываются, профиль не перезаписывается.
test("первая загрузка на новом устройстве не удалась: не предлагается создать профиль заново; после повтора — свой профиль", async ({ page }) => {
  const w = watch(page);
  await telegramEmu(page, { userId: 1001 });
  await quickProfile(page, { name: "Анна" });
  await addWeight(page, "70");
  await expect.poll(async () => (await cloudKeys(page)).some((k) => k.startsWith("r2_p_weight_"))).toBe(true);
  // «Новое устройство»: локальных баз нет, облако то же; страницы записей пока не читаются.
  await page.evaluate(async () => {
    for (const d of await indexedDB.databases()) if (d.name) await new Promise((r) => { const q = indexedDB.deleteDatabase(d.name!); q.onsuccess = q.onerror = q.onblocked = () => r(null); });
  });
  await setEmu(page, { userId: 1001, pagesDown: true });
  await page.reload();
  await expect(page.getByText("Не удалось загрузить записи из облака")).toBeVisible();
  await expect(btn(page, "Начать")).toHaveCount(0);
  // Сеть вернулась без перезапуска приложения.
  await setEmu(page, { userId: 1001 });
  await page.evaluate(() => ((window as unknown as { __emuCfg: { pagesDown?: boolean } }).__emuCfg.pagesDown = false));
  await btn(page, /Повторить/).click();
  await expect(page.getByRole("navigation", { name: "Разделы" })).toBeVisible();
  await tab(page, "Профиль").click();
  await expect(page.getByRole("heading", { name: "Анна" })).toBeVisible();
  w.errors.splice(0, w.errors.length, ...w.errors.filter((e) => !/CLOUD_UNAVAILABLE/.test(e)));
});

// 09.2: «Записи удалены на другом устройстве» → очистка только локальной копии. Облако и r2_gen не меняются,
// записи нового поколения (сделанные на другом устройстве после удаления) загружаются сюда.
test("удалено на другом устройстве: очистка только этой копии не трогает облако, новые записи приходят", async ({ page }) => {
  watch(page);
  await telegramEmu(page);
  await quickProfile(page, { name: "Ольга" });
  await addWeight(page, "64");
  await expect(await openData(page)).toHaveText("Синхронизировано", { timeout: 10_000 });
  // Другое устройство: удаление всего (новое поколение g2) и новые записи в его пространстве ключей.
  await page.evaluate(() => {
    const P = "emu-cloud:1001:";
    for (const k of Object.keys(localStorage)) if (k.startsWith(P + "r2_") && k !== P + "r2_acct") localStorage.removeItem(k);
    localStorage.setItem(P + "r2_gen", "g2");
    const at = Date.now();
    localStorage.setItem(P + "r2_gg2_p_profile_0_zzzzz_0", JSON.stringify({ v: 1, e: [["me", 1, at, 0, { name: "Нина", createdAt: "2026-12-22T10:00:00.000Z", answers: { activities: [], places: [], equipment: [], days: [] } }]] }));
    localStorage.setItem(P + "r2_gg2_p_weight_2612_zzzzz_0", JSON.stringify({ v: 1, e: [["wz1", 1, at, 0, { date: "2026-12-21", kg: 70 }]] }));
  });
  await btn(page, "Синхронизировать сейчас").click();
  await expect(page.getByTestId("sync-status")).toHaveText("Записи удалены на другом устройстве");
  const cloudBefore = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith("emu-cloud:1001:r2_"))));
  const box = page.getByTestId("wiped-elsewhere");
  await box.getByRole("button", { name: "Очистить копию только на этом устройстве" }).click();
  await expect(box).toContainText("Облако и записи, сделанные на других устройствах после удаления, не изменятся");
  await box.getByRole("button", { name: "Очистить на этом устройстве" }).click();
  // Аккаунт открыт заново из облака: профиль и вес нового поколения, старого веса нет.
  await expect(page.getByRole("navigation", { name: "Разделы" })).toBeVisible({ timeout: 10_000 });
  await tab(page, "Профиль").click();
  await expect(page.getByRole("heading", { name: "Нина" })).toBeVisible();
  await tab(page, "Прогресс").click();
  await expect(page.getByText("70 кг", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("64 кг", { exact: true })).toHaveCount(0);
  const cloudAfter = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith("emu-cloud:1001:r2_"))));
  for (const [k, v] of Object.entries(cloudBefore)) expect(cloudAfter[k], k).toBe(v);
  expect(cloudAfter["emu-cloud:1001:r2_gen"]).toBe("g2");
});
