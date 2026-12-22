// Локальное распознавание текста на изображении (tesseract.js 7, Apache-2.0) — запасной путь, когда у браузера нет TextDetector.
// Все файлы (worker, ядро WASM, языковые данные rus+eng) лежат в сборке по адресу <base>vendor/ocr/ — сеть наружу не используется.
// Модуль загружается динамически только при запуске распознавания; worker завершается после каждого прогона и при отмене.
export type OcrLine = { text: string; conf: number };
export type OcrProgress = { stage: "load" | "lang" | "init" | "recognize"; value: number };

const vendor = () => `${import.meta.env.BASE_URL}vendor/ocr/`;

/** Простая эвристика слабого устройства: оперативной памяти ≤ 1 ГБ или нет WebAssembly. */
export function weakDevice() {
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return typeof WebAssembly === "undefined" || (mem !== undefined && mem <= 1);
}

export async function recognizeLocal(image: HTMLCanvasElement, onProgress: (p: OcrProgress) => void, signal: AbortSignal): Promise<OcrLine[]> {
  if (signal.aborted) throw new DOMException("Отменено", "AbortError");
  const { createWorker } = await import("tesseract.js");
  const base = new URL(vendor(), location.href).href;
  const worker = await createWorker(["rus", "eng"], 1, {
    workerPath: `${base}worker.min.js`,
    corePath: `${base}core/`,
    langPath: `${base}lang`,
    workerBlobURL: false,
    gzip: true,
    // Языковые данные кэшируются в IndexedDB этого устройства: повторное распознавание без повторной загрузки.
    cacheMethod: "write",
    logger: (m) => {
      const st = String(m.status);
      const stage: OcrProgress["stage"] = /recogniz/.test(st) ? "recognize" : /traineddata|language/.test(st) ? "lang" : /core/.test(st) ? "load" : "init";
      onProgress({ stage, value: typeof m.progress === "number" ? m.progress : 0 });
    },
  });
  const stop = () => void worker.terminate();
  signal.addEventListener("abort", stop, { once: true });
  try {
    if (signal.aborted) throw new DOMException("Отменено", "AbortError");
    await worker.setParameters({ preserve_interword_spaces: "1" });
    const { data } = await worker.recognize(image, {}, { text: true, blocks: true });
    if (signal.aborted) throw new DOMException("Отменено", "AbortError");
    const lines: OcrLine[] = [];
    for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
      const t = l.text.replace(/\s+/g, " ").trim();
      if (t) lines.push({ text: t, conf: Math.round(l.confidence) });
    }
    return lines;
  } catch (e) {
    if (signal.aborted) throw new DOMException("Отменено", "AbortError");
    throw e;
  } finally {
    signal.removeEventListener("abort", stop);
    await worker.terminate().catch(() => undefined);
  }
}
