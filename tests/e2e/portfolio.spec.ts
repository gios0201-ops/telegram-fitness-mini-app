import { expect, test } from "@playwright/test";

test("portfolio loads its assets and fits phone and desktop screens", async ({
  page,
}) => {
  await page.goto("./portfolio/");
  await expect(
    page.getByRole("heading", { name: /Веб-сервисы/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Написать в Telegram" }),
  ).toHaveAttribute("href", "https://t.me/KEgor_IT");
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(() =>
      Array.from(document.images).every((image) => image.naturalWidth > 0),
    ),
  ).toBe(true);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
});

test("portfolio switches the invoice example and links to the fitness app", async ({
  page,
}) => {
  await page.goto("./portfolio/");
  const result = page.getByRole("button", { name: "Результат" });
  await result.click();
  await expect(result).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#output")).toContainText('"total": 40000');
  await expect(page.locator("#source")).toBeHidden();
  await page.getByRole("button", { name: "Документ" }).click();
  await expect(page.locator("#source")).toBeVisible();
  await expect(page.locator("#output")).toBeHidden();
  await page.getByRole("link", { name: "Открыть демо" }).click();
  await expect(page.getByText("Становись сильнее")).toBeVisible();
});
