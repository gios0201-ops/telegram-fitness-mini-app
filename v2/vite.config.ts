import { defineConfig } from "vitest/config";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { vendorAssets } from "./tools/vendor-assets.ts";

// РОСТ 2.0 — отдельная точка входа со своей сборкой. Не входит в сборку действующей версии (корневой index.html и src/).
// База совпадает с будущим размещением в подкаталоге Pages; переопределяется V2_BASE.
const base = process.env.V2_BASE ?? "/telegram-fitness-mini-app/v2/";
// Open Food Facts выключен по умолчанию (ревью 09). CSP разрешает адрес OFF только в сборке с VITE_OFF_ENABLED=1.
const offOrigin = process.env.VITE_OFF_ENABLED === "1" ? (process.env.VITE_OFF_ORIGIN || "https://world.openfoodfacts.org").replace(/\/$/, "") : "";
// ws://127.0.0.1:* нужен только dev-серверу (HMR); в production-сборку не попадает.
const cspOff: Plugin = { name: "rost-csp", transformIndexHtml: (html, ctx) => html.replace(" %DEV_WS%", ctx.server ? " ws://127.0.0.1:*" : "").replace("%OFF_ORIGIN%", offOrigin) };

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base,
  plugins: [react(), vendorAssets(base), cspOff],
  define: { __V2_VERSION__: JSON.stringify("2.0.0-dev") },
  server: { host: "127.0.0.1", port: 5181, strictPort: true },
  preview: { host: "127.0.0.1", port: 5182, strictPort: true },
  build: { outDir: "dist", emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 700 },
  test: {
    root: fileURLToPath(new URL(".", import.meta.url)),
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
  },
});
