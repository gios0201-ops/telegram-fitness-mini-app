import { expect, test } from "@playwright/test";

const portfolio = "https://gios0201-ops.github.io/";

test("old portfolio address redirects to the developer's personal site", async ({
  page,
}) => {
  // Keep the test independent of GitHub Pages availability.
  await page.route(portfolio, (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: "<title>Портфолио</title>",
    }),
  );
  await page.goto("./portfolio/", { waitUntil: "commit" });
  await expect(page).toHaveURL(portfolio);
  await expect(page).toHaveTitle("Портфолио");
});

test("fitness remains available at its original address", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByText("Становись сильнее")).toBeVisible();
});
