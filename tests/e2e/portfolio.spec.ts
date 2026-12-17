import { expect, test } from "@playwright/test";

test("portfolio loads its assets and fits phone and desktop screens", async ({
  page,
}) => {
  await page.goto("./portfolio/");
  await expect(page.getByRole("heading", { name: /Разработка/ })).toBeVisible();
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

test("portfolio explains the approach and offers direct contact without project links", async ({
  page,
}) => {
  await page.goto("./portfolio/");
  await page.getByRole("link", { name: "Как я работаю" }).click();
  await expect(page).toHaveURL(/#approach$/);
  await expect(page.getByRole("listitem")).toHaveCount(3);
  await expect(
    page.getByRole("link", { name: "Обсудить задачу" }),
  ).toHaveAttribute("href", "https://t.me/KEgor_IT");
  await expect(
    page.locator("main a:not([href^='#']):not([href='https://t.me/KEgor_IT'])"),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Наверх" }).click();
  await expect(page).toHaveURL(/#top$/);
});
