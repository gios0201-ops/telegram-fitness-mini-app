// 09.1: исправления по независимой проверке — уведомления без перекрытий (геометрически), отмена удаления, состояние
// записи и перезапуск до/после подтверждения, полночь в дневнике без перезагрузки, план и прошлый факт, 320 px.
// Только синтетические данные и эмулятор; задержка/сбой IndexedDB — подмена событий транзакции в браузере теста.
import { expect, test, type Page } from "@playwright/test";
import { btn, checkWatch, quickProfile, tab, totals, watch } from "./helpers";

test.afterEach(async ({ page }) => checkWatch(page));

/** Прямоугольники уведомления и того, что оно не должно закрывать: поля, главные/опасные кнопки, диалог. */
async function overlaps(page: Page) {
  return page.evaluate(() => {
    const t = document.querySelector<HTMLElement>("[data-testid=toast]");
    if (!t) return { toast: false, hits: [] as string[] };
    // Места нет — сообщение скрыто визуально (остаётся для экранного диктора): перекрытия нет по построению.
    if (t.dataset.place === "hidden") return { toast: true, hidden: true, hits: [] as string[] };
    const r = t.getBoundingClientRect();
    const hits = [...document.querySelectorAll<HTMLElement>("input:not([type=hidden]):not([type=checkbox]), textarea, select, .btn--primary, .btn--danger, [role=dialog]")]
      .filter((b) => b.getClientRects().length > 0)
      .filter((b) => {
        const q = b.getBoundingClientRect();
        return q.width > 0 && q.height > 0 && r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top;
      })
      .map((b) => `${b.tagName}.${b.className}:${(b.getAttribute("aria-label") ?? b.textContent ?? "").slice(0, 30)}`);
    return { toast: true, hits };
  });
}

async function startSession(page: Page, program = "Грудь:\nЖим лёжа 2x8 80 кг") {
  await tab(page, "Тренировки").click();
  await btn(page, "Импорт").click();
  await page.getByLabel("Текст программы").fill(program);
  await btn(page, "Распознать").click();
  await btn(page, "Сохранить программу").click();
  await btn(page, "Назад без сохранения").click();
  await btn(page, /^Начать/).first().click();
}

/** Подмена завершения транзакций IndexedDB на запись: задержка уведомления (данные уже записаны) или откат. */
async function idbControl(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __idbDelay?: number; __idbFail?: boolean };
    const desc = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete")!;
    Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
      configurable: true,
      get() {
        return desc.get!.call(this);
      },
      set(fn) {
        const tx = this as IDBTransaction;
        if (tx.mode !== "readwrite" || !fn || ![...tx.objectStoreNames].includes("ent")) return desc.set!.call(this, fn);
        if (w.__idbFail) {
          w.__idbFail = false;
          desc.set!.call(this, fn);
          queueMicrotask(() => tx.abort());
          return;
        }
        const d = w.__idbDelay ?? 0;
        desc.set!.call(this, d ? (e: Event) => setTimeout(() => fn.call(tx, e), d) : fn);
      },
    });
  });
}

test("уведомление не перекрывает поля, CTA и диалог: 390 (подтверждение завершения), 320 с клавиатурой; устаревшее закрывается", async ({ page }) => {
  watch(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await quickProfile(page);
  await startSession(page);
  await page.getByLabel("Вес").fill("80");
  await page.getByLabel("Повторы").fill("8");
  await btn(page, "Записать подход").click();
  await expect(page.getByTestId("toast")).toContainText("Подход записан");
  expect((await overlaps(page)).hits).toEqual([]);
  // Подтверждение завершения открыто, пока уведомление ещё на экране.
  await btn(page, "Завершить").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByTestId("toast")).toBeVisible();
  expect((await overlaps(page)).hits).toEqual([]);
  await btn(page, "Завершить и сохранить").click();
  await expect(page.getByTestId("toast")).toContainText("Занятие завершено");
  expect((await overlaps(page)).hits).toEqual([]);
  await btn(page, "Назад").click();

  // 320 px, поле в фокусе и экран, урезанный клавиатурой.
  await page.setViewportSize({ width: 320, height: 640 });
  await tab(page, "Питание").click();
  await btn(page, "Добавить: Завтрак").click();
  await page.getByLabel("Поиск продукта").fill("овсяные");
  await page.getByRole("button", { name: /^Овсяные хлопья/ }).first().click();
  await page.getByLabel("Порция").fill("50");
  await btn(page, "Добавить в «Завтрак»").click();
  await expect(page.getByTestId("toast")).toBeVisible();
  await page.getByRole("region", { name: "Завтрак" }).getByRole("button", { name: /Овсяные хлопья/ }).click();
  await page.getByRole("dialog").getByLabel("Порция").focus();
  await page.setViewportSize({ width: 320, height: 360 });
  await expect(page.getByTestId("toast")).toBeVisible();
  expect((await overlaps(page)).hits).toEqual([]);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 320, height: 640 });

  // Устаревшее сообщение закрывается при смене экрана (второй переход после показа).
  await page.getByRole("button", { name: "+250 мл" }).click();
  await expect(page.getByTestId("toast")).toContainText("Вода");
  await tab(page, "Прогресс").click();
  await tab(page, "Профиль").click();
  await expect(page.getByTestId("toast")).toHaveCount(0);
});

test("удаление подхода и продукта: «Отменить» возвращает запись и итоги; фото — только с подтверждением", async ({ page }) => {
  watch(page);
  await quickProfile(page);
  await startSession(page);
  await page.getByLabel("Вес").fill("80");
  await page.getByLabel("Повторы").fill("8");
  await btn(page, "Записать подход").click();
  await btn(page, /^Повторить 80/).click();
  await expect(totals(page)).toHaveText("2 подхода · 16 повт. · 1 280 кг");
  await page.getByRole("button", { name: /^Исправить подход/ }).last().click();
  const sheet = page.getByRole("dialog", { name: "Исправить подход" });
  await sheet.getByRole("button", { name: "Удалить подход" }).click();
  await sheet.getByRole("button", { name: "Подтвердить удаление" }).click();
  await expect(totals(page)).toHaveText("1 подход · 8 повт. · 640 кг");
  await page.getByTestId("toast").getByRole("button", { name: "Отменить" }).click();
  await expect(totals(page)).toHaveText("2 подхода · 16 повт. · 1 280 кг");
  await page.reload();
  await btn(page, "Продолжить").first().click();
  await expect(totals(page)).toHaveText("2 подхода · 16 повт. · 1 280 кг");

  await btn(page, "На главную").click();
  await tab(page, "Питание").click();
  await btn(page, "Добавить: Завтрак").click();
  await page.getByLabel("Поиск продукта").fill("овсяные");
  await page.getByRole("button", { name: /^Овсяные хлопья/ }).first().click();
  await page.getByLabel("Порция").fill("50");
  await btn(page, "Добавить в «Завтрак»").click();
  const kcal = page.getByTestId("kcal");
  const meal = page.getByRole("region", { name: "Завтрак" });
  await expect(meal.getByRole("button", { name: /Овсяные хлопья/ })).toHaveCount(1);
  await expect(kcal).toContainText("ккал");
  const before = await kcal.innerText();
  await meal.getByRole("button", { name: /Овсяные хлопья/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить запись" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить", exact: true }).click();
  await expect(meal.getByRole("button", { name: /Овсяные хлопья/ })).toHaveCount(0);
  await page.getByTestId("toast").getByRole("button", { name: "Отменить" }).click();
  await expect(meal.getByRole("button", { name: /Овсяные хлопья/ })).toHaveCount(1);
  await expect(kcal).toHaveText(before);

  // Фото: удаление без отмены, поэтому — с явным подтверждением и кнопкой «Оставить».
  await tab(page, "Прогресс").click();
  await btn(page, "Открыть замеры и фото").click();
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    g.fillStyle = "#4a6";
    g.fillRect(0, 0, 64, 64);
    return c.toDataURL("image/png").split(",")[1];
  });
  await page.locator('input[type="file"][accept^="image"]').first().setInputFiles({ name: "synthetic.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await page.getByRole("button", { name: /^Фото / }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить фото" }).click();
  await expect(page.getByRole("dialog")).toContainText("без возможности вернуть");
  await page.getByRole("dialog").getByRole("button", { name: "Оставить" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /^Фото / })).toHaveCount(1);
  await page.getByRole("button", { name: /^Фото / }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить фото" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить без возврата" }).click();
  await expect(page.getByRole("button", { name: /^Фото / })).toHaveCount(0);
  await expect(page.getByTestId("toast").getByRole("button", { name: "Отменить" })).toHaveCount(0);
});

test("запись: «Сохраняем…», двойное нажатие и уход с формы до подтверждения; сбой сохраняет ввод; перезапуск до и после", async ({ page }) => {
  watch(page);
  await idbControl(page);
  await quickProfile(page);
  await startSession(page);
  // Сбой транзакции: ни ложного успеха, ни потери введённого.
  await page.evaluate(() => ((window as unknown as { __idbFail: boolean }).__idbFail = true));
  await page.getByLabel("Вес").fill("82,5");
  await page.getByLabel("Повторы").fill("6");
  await btn(page, "Записать подход").click();
  await expect(page.getByTestId("toast")).toHaveAttribute("role", "alert");
  await expect(page.getByLabel("Вес")).toHaveValue("82,5");
  await expect(page.getByLabel("Повторы")).toHaveValue("6");
  await expect(page.getByRole("list", { name: "Записанные подходы" })).toHaveCount(0);

  // Подтверждение задерживается: виден «Сохраняем…», повтор и «Назад» не срабатывают раньше подтверждения.
  await page.evaluate(() => ((window as unknown as { __idbDelay: number }).__idbDelay = 1500));
  await btn(page, "Записать подход").click();
  await expect(page.getByText("Сохраняем…")).toBeVisible();
  await btn(page, "Записать подход").click({ force: true }).catch(() => undefined);
  await btn(page, "На главную").click({ force: true }).catch(() => undefined);
  await expect(page.getByRole("heading", { name: "Жим штанги лёжа" }).first()).toBeVisible();
  await expect(page.getByTestId("toast")).toContainText("Подход записан", { timeout: 5000 });
  await expect(totals(page)).toHaveText("1 подход · 6 повт. · 495 кг");

  // Перезапуск до подтверждения: запись либо есть ровно одна, либо её нет — без дублей и без ложного успеха.
  await page.getByLabel("Вес").fill("82,5");
  await page.getByLabel("Повторы").fill("6");
  await btn(page, "Записать подход").click();
  await expect(page.getByText("Сохраняем…")).toBeVisible();
  await page.reload();
  await btn(page, "Продолжить").first().click();
  await expect(totals(page)).toHaveText(/^(1 подход · 6 повт\. · 495 кг|2 подхода · 12 повт\. · 990 кг)$/);
  const afterEarly = await totals(page).innerText();
  // Перезапуск после подтверждения: запись на месте.
  await page.evaluate(() => ((window as unknown as { __idbDelay: number }).__idbDelay = 0));
  await page.getByLabel("Вес").fill("82,5");
  await page.getByLabel("Повторы").fill("6");
  await btn(page, "Записать подход").click();
  await expect(page.getByTestId("toast")).toContainText("Подход записан");
  await page.reload();
  await btn(page, "Продолжить").first().click();
  const n = parseInt(afterEarly) + 1;
  await expect(totals(page)).toContainText(`${n} подход`);
});

test("дневник: открытый «сегодня» переходит через полночь без перезагрузки, выбранная дата остаётся; мл в ошибке порции", async ({ page }) => {
  watch(page);
  await page.clock.install({ time: new Date("2026-12-23T23:58:00+03:00") });
  await quickProfile(page);
  await tab(page, "Питание").click();
  await page.getByRole("button", { name: "+250 мл" }).click();
  await expect(page.getByTestId("water")).toHaveText("250 мл");
  await expect(page.locator(".daynav__title")).toHaveText(/^сегодня$/i);
  await page.clock.fastForward("03:00");
  await expect(page.getByTestId("water")).toHaveText("0 мл");
  await expect(page.locator(".daynav__title")).toHaveText(/^сегодня$/i);
  await btn(page, "Предыдущий день").click();
  await expect(page.getByTestId("water")).toHaveText("250 мл");
  // Осознанно выбранная дата не уезжает при следующей полуночи.
  await expect(page.locator(".daynav__title")).toHaveText("вчера");
  await page.clock.fastForward("24:00:00");
  await expect(page.locator(".daynav__title")).toHaveText("23 декабря");
  await expect(page.getByTestId("water")).toHaveText("250 мл");

  // Продукт на 100 мл: ошибка порции говорит «мл», а не «г».
  await btn(page, "Следующий день").click();
  await btn(page, "Следующий день").click();
  await expect(page.locator(".daynav__title")).toHaveText("сегодня");
  await btn(page, "Добавить: Завтрак").click();
  await btn(page, "Ввести вручную").click();
  await page.getByLabel("Название").fill("Кефир синтетический");
  await page.getByRole("radio", { name: /мл/ }).click();
  await page.getByLabel("Белки").fill("3");
  await btn(page, "Сохранить продукт").click();
  await page.getByLabel("Порция").fill("200");
  await btn(page, "Добавить в «Завтрак»").click();
  await page.getByRole("region", { name: "Завтрак" }).getByRole("button", { name: /Кефир/ }).click();
  await page.getByRole("dialog").getByLabel("Порция").fill("0");
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByRole("dialog")).toContainText("мл");
  await expect(page.getByRole("dialog").locator(".field__error, .form-error, [role=alert]").first()).not.toContainText(/\bг\b/);
});

test("план отдельно от прошлого факта: «По плану» только подставляет, 0 кг сохраняется; отдых не больше заданного; 320 px", async ({ page }) => {
  watch(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.clock.install({ time: new Date("2026-12-23T10:00:00+03:00") });
  await quickProfile(page);
  await startSession(page, "Грудь:\nЖим лёжа 2x8 80 кг\nОтжимания на брусьях 2x10 0 кг");
  // Название занятия не рвётся посреди слова.
  await expect(page.locator(".session__title h1")).toHaveText("Моя программа");
  const broken = await page.evaluate(() => {
    const h = document.querySelector(".session__title h1")!;
    const text = h.firstChild!;
    const words = (text.textContent ?? "").split(" ");
    let at = 0;
    return words.filter((w) => {
      const r = document.createRange();
      r.setStart(text, at);
      r.setEnd(text, at + w.length);
      at += w.length + 1;
      return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1;
    });
  });
  expect(broken).toEqual([]);
  await expect(page.locator(".session__title h1")).toHaveText("Моя программа");
  // В пустых полях нет чисел, похожих на введённые; план подставляется явным действием и не записывается сам.
  await expect(page.getByLabel("Вес")).toHaveValue("");
  await expect(page.getByLabel("Вес")).not.toHaveAttribute("placeholder", /\d/);
  await btn(page, "По плану 80 × 8").click();
  await expect(page.getByLabel("Вес")).toHaveValue("80");
  await expect(page.getByLabel("Повторы")).toHaveValue("8");
  await expect(page.getByRole("list", { name: "Записанные подходы" })).toHaveCount(0);
  await page.getByLabel("Повторы").fill("7");
  // Часы на паузе: дождались секундного тика экрана и записали подход через 0,9 с после него — «сейчас» на экране отстаёт.
  await page.clock.pauseAt(new Date("2026-12-23T10:05:00+03:00"));
  const elapsed = page.locator(".session__title p");
  const t0 = await elapsed.innerText();
  for (let i = 0; i < 12 && (await elapsed.innerText()) === t0; i++) await page.clock.runFor(100);
  expect(await elapsed.innerText()).not.toBe(t0);
  await page.clock.runFor(900);
  await btn(page, "Записать подход").click();
  await expect(totals(page)).toHaveText("1 подход · 7 повт. · 560 кг");
  // Отдых 1:30 (по умолчанию) в первую секунду не показывает 1:31.
  await expect(page.locator(".rest b")).toHaveText("1:30");
  await page.clock.resume();
  // Повтор — только факт этого занятия.
  await expect(btn(page, /^Повторить 80 × 7/)).toBeVisible();
  await expect(btn(page, /^Как в прошлый раз/)).toHaveCount(0);

  // Катaлог: фильтры видны полными подписями на 320 px.
  await btn(page, "На главную").click();
  await tab(page, "Тренировки").click();
  await btn(page, "Каталог упражнений").click();
  for (const name of ["Мышцы", "Инвентарь", "Место"]) {
    const sel = page.getByRole("combobox", { name });
    const fits = await sel.evaluate((s: HTMLSelectElement) => s.scrollWidth <= s.clientWidth + 1);
    expect(fits, name).toBe(true);
    await expect(sel).toHaveAttribute("title", /\S/);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
