import { defineConfig } from "@playwright/test";

// Отдельная конфигурация v2: свой порт 5181, не пересекается с tests/e2e действующей версии и прототипом.
export const BASE = "http://127.0.0.1:5181/telegram-fitness-mini-app/v2/";
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 45_000,
  workers: 3,
  use: { baseURL: BASE, viewport: { width: 390, height: 844 }, timezoneId: "Europe/Moscow", locale: "ru-RU" },
  webServer: [
    { command: "node ../node_modules/vite/bin/vite.js --config vite.config.ts", url: BASE, reuseExistingServer: true },
    // Второй сервер — сборка с включённым Open Food Facts (по умолчанию выключен); ответы OFF в тестах имитируются.
    {
      command: "node ../node_modules/vite/bin/vite.js --config vite.config.ts --port 5183",
      url: "http://127.0.0.1:5183/telegram-fitness-mini-app/v2/",
      reuseExistingServer: false,
      env: { VITE_OFF_ENABLED: "1" },
    },
  ],
  reporter: "list",
});
