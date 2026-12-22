// Считывание штрихкода на устройстве. Быстрый путь — встроенный BarcodeDetector; иначе zxing-wasm (MIT),
// WASM лежит в сборке (<base>vendor/zxing/), модуль грузится только при первом сканировании.
import { checkCode, type CodeCheck } from "../../domain/barcode";

type BD = new (o?: { formats: string[] }) => { detect(src: ImageBitmapSource): Promise<{ rawValue: string; format?: string }[]> };
const native = () => (globalThis as unknown as { BarcodeDetector?: BD }).BarcodeDetector;
const nativeFormat: Record<string, string> = { ean_13: "EAN-13", ean_8: "EAN-8", upc_a: "UPC-A", upc_e: "UPC-E" };

let zx: Promise<typeof import("zxing-wasm/reader")> | undefined;
function zxing() {
  zx ??= import("zxing-wasm/reader").then((m) => {
    m.prepareZXingModule({
      overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? `${import.meta.env.BASE_URL}vendor/zxing/${path}` : prefix + path) },
    });
    return m;
  });
  return zx;
}

export type ScanResult = { found: CodeCheck[]; engine: "native" | "zxing" };

/** Изображение (ImageData кадра или подготовленный canvas) → проверенные коды. */
export async function decode(img: ImageData | HTMLCanvasElement): Promise<ScanResult> {
  const N = native();
  if (N) {
    try {
      const r = await new N({ formats: Object.keys(nativeFormat) }).detect(img);
      if (r.length) return { found: r.map((x) => checkCode(x.rawValue, nativeFormat[x.format ?? ""])), engine: "native" };
    } catch {
      // Встроенный детектор есть, но не справился — продолжаем запасным путём.
    }
  }
  const m = await zxing();
  const data = img instanceof ImageData ? img : img.getContext("2d")!.getImageData(0, 0, img.width, img.height);
  const r = await m.readBarcodes(data, { formats: ["EAN13", "EAN8", "UPCA", "UPCE"], tryHarder: true, maxNumberOfSymbols: 1 });
  return { found: r.filter((x) => x.isValid).map((x) => checkCode(x.text, x.format)), engine: "zxing" };
}

/** Есть ли камера в принципе (без запроса разрешения). */
export const cameraPossible = () => !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;
