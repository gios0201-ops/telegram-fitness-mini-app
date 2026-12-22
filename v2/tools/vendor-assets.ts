// Локальная раздача тяжёлых ресурсов (OCR, сканер штрихкодов, шрифт) без CDN.
// dev: файлы отдаются прямо из node_modules по адресу <base>vendor/…; build: копируются в dist/vendor/ как есть.
// Ничего не копируется в репозиторий: источник — зафиксированные версии пакетов из v2/package-lock.json.
import { createReadStream, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const nm = fileURLToPath(new URL("../node_modules/", import.meta.url));

/** Путь в сборке → файл в node_modules. */
export const VENDOR: Record<string, string> = {
  "ocr/worker.min.js": "tesseract.js/dist/worker.min.js",
  "ocr/core/tesseract-core-lstm.wasm.js": "tesseract.js-core/tesseract-core-lstm.wasm.js",
  "ocr/core/tesseract-core-simd-lstm.wasm.js": "tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  "ocr/core/tesseract-core-relaxedsimd-lstm.wasm.js": "tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js",
  "ocr/lang/rus.traineddata.gz": "@tesseract.js-data/rus/4.0.0_best_int/rus.traineddata.gz",
  "ocr/lang/eng.traineddata.gz": "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
  "ocr/LICENSE-tesseract.js.txt": "tesseract.js/LICENSE.md",
  "ocr/LICENSE-tesseract.js-core.txt": "tesseract.js-core/LICENSE",
  "zxing/zxing_reader.wasm": "zxing-wasm/dist/reader/zxing_reader.wasm",
  "zxing/LICENSE.txt": "zxing-wasm/LICENSE",
  // Сам шрифт собирает Vite из fonts.css (хэшированные файлы в assets/); здесь — текст его лицензии.
  "font/LICENSE-Manrope-OFL.txt": "@fontsource-variable/manrope/LICENSE",
};

const types: Record<string, string> = { js: "text/javascript", wasm: "application/wasm", gz: "application/octet-stream", txt: "text/plain; charset=utf-8" };

export function vendorAssets(base: string): Plugin {
  return {
    name: "rost-vendor-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? "").split("?")[0];
        const prefix = `${base}vendor/`;
        if (!url.startsWith(prefix)) return next();
        const src = VENDOR[url.slice(prefix.length)];
        if (!src) return next();
        const file = nm + src;
        res.setHeader("Content-Type", types[file.split(".").pop() ?? ""] ?? "application/octet-stream");
        res.setHeader("Content-Length", String(statSync(file).size));
        createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const [to, from] of Object.entries(VENDOR)) this.emitFile({ type: "asset", fileName: `vendor/${to}`, source: readFileSync(nm + from) });
    },
  };
}
