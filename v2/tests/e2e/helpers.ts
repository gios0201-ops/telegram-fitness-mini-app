import { expect, type Page } from "@playwright/test";

export const btn = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
export const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { name });

type Watch = { errors: string[]; external: string[] };
const watches = new WeakMap<Page, Watch>();

/** Сбор ошибок JS и внешних запросов: v2 не должен ходить в сеть дальше своего сервера. */
// Свой источник; V2_ORIGIN — для прогона тех же сценариев по собранной версии (vite preview на другом порту).
// 5183 — второй dev-сервер со включённым Open Food Facts (только для его сценариев).
const ORIGINS = process.env.V2_ORIGIN ? [process.env.V2_ORIGIN] : ["http://127.0.0.1:5181", "http://127.0.0.1:5183"];

export function watch(page: Page) {
  const w: Watch = { errors: [], external: [] };
  watches.set(page, w);
  page.on("pageerror", (e) => w.errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && w.errors.push(m.text()));
  page.on("request", (r) => {
    const u = r.url();
    if (!ORIGINS.some((o) => u.startsWith(o)) && !u.startsWith("data:") && !u.startsWith("blob:")) w.external.push(u);
  });
  return w;
}
export function checkWatch(page: Page) {
  const w = watches.get(page);
  if (!w) return;
  expect(w.errors, "ошибки JS").toEqual([]);
  expect(w.external, "внешние запросы").toEqual([]);
}

/** Знакомство: имя → цель → быстрый пропуск → «У меня есть программа» → сохранение. */
export async function quickProfile(page: Page, opts: { theme?: "dark" | "light"; name?: string } = {}) {
  await page.goto(`./?theme=${opts.theme ?? "dark"}`);
  await btn(page, "Начать").click();
  await page.getByLabel("Имя", { exact: true }).fill(opts.name ?? "Марина");
  await btn(page, "Далее").click();
  await expect(heading(page, "Какая у вас главная цель?")).toBeVisible();
  await page.getByRole("radio", { name: "Стать сильнее" }).click();
  await btn(page, "Продолжить настройку").click();
  for (let i = 0; i < 5; i++) await btn(page, "Пропустить").click();
  await expect(heading(page, "Программа тренировок")).toBeVisible();
  await page.getByRole("radio", { name: /У меня есть программа/ }).click();
  await btn(page, "Далее").click();
  await btn(page, "Сохранить и начать").click();
  await expect(page.getByRole("navigation", { name: "Разделы" })).toBeVisible();
}

export const tab = (page: Page, name: string) => page.getByRole("navigation", { name: "Разделы" }).getByRole("button", { name: new RegExp(name) });
export const totals = (page: Page) => page.locator("[data-testid=totals]:visible").first();

export type Emu = { userId?: number; name?: string; cloudDown?: boolean; version?: string; scheme?: "dark" | "light"; device?: boolean; setDelay?: number; failRemoveAfter?: number; pagesDown?: boolean };
/** Эмулятор Telegram (tests/emu/telegram-emu.js). Настройки читаются из sessionStorage, чтобы их можно было менять между перезагрузками. */
export async function telegramEmu(page: Page, cfg: Emu = {}, seed: Record<string, string> = {}) {
  await page.addInitScript(
    ([c, s]) => {
      const saved = sessionStorage.getItem("__emu");
      (window as unknown as { __EMU: unknown }).__EMU = saved ? JSON.parse(saved) : c;
      if (!sessionStorage.getItem("__seeded")) {
        for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
        sessionStorage.setItem("__seeded", "1");
      }
    },
    [cfg, seed] as const,
  );
  await page.addInitScript({ path: new URL("../emu/telegram-emu.js", import.meta.url).pathname });
}
/** Сменить настройки эмулятора для следующей загрузки страницы. */
export const setEmu = (page: Page, cfg: Emu) => page.evaluate((c) => sessionStorage.setItem("__emu", JSON.stringify({ userId: 1001, name: "Ольга", ...c })), cfg);
export const cloudKeys = (page: Page, userId = 1001) => page.evaluate((u) => Object.keys(localStorage).filter((k) => k.startsWith(`emu-cloud:${u}:`)).map((k) => k.slice(`emu-cloud:${u}:`.length)), userId);
