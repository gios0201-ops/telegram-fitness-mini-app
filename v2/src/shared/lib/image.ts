// Подготовка фотографии на устройстве: ограничение размера декодирования, поворот, обрезка.
// Изображение никуда не отправляется; результат — canvas для локального распознавания.

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
/** Не больше 40 мегапикселей исходника: больше — риск исчерпать память слабого телефона. */
export const MAX_SOURCE_PIXELS = 40_000_000;
/** Длинная сторона после подготовки: достаточно для текста и штрихкода, умеренно по памяти. */
export const MAX_SIDE = 2000;

export type Crop = { top: number; right: number; bottom: number; left: number }; // доли 0..0.45
export const noCrop: Crop = { top: 0, right: 0, bottom: 0, left: 0 };

export async function loadImage(file: Blob): Promise<HTMLImageElement> {
  if (file.size > MAX_FILE_BYTES) throw new Error(`Файл больше ${MAX_FILE_BYTES / 1024 / 1024} МБ — выберите снимок поменьше.`);
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode().catch(() => {
      throw new Error("Изображение не открылось: формат не поддерживается или файл повреждён.");
    });
    if (img.naturalWidth * img.naturalHeight > MAX_SOURCE_PIXELS) throw new Error("Слишком большое изображение (больше 40 Мп) — сделайте скриншот или уменьшите фото.");
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Поворот (кратно 90°) и обрезка; длинная сторона результата ≤ maxSide. */
export function prepare(img: HTMLImageElement | ImageBitmap, rotate = 0, crop: Crop = noCrop, maxSide = MAX_SIDE): HTMLCanvasElement {
  const w = "naturalWidth" in img ? img.naturalWidth : img.width;
  const h = "naturalHeight" in img ? img.naturalHeight : img.height;
  const sx = Math.round(w * crop.left), sy = Math.round(h * crop.top);
  const sw = Math.max(1, Math.round(w * (1 - crop.left - crop.right))), sh = Math.max(1, Math.round(h * (1 - crop.top - crop.bottom)));
  const k = Math.min(1, maxSide / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * k)), dh = Math.max(1, Math.round(sh * k));
  const r = ((rotate % 360) + 360) % 360;
  const c = document.createElement("canvas");
  c.width = r % 180 ? dh : dw;
  c.height = r % 180 ? dw : dh;
  const g = c.getContext("2d");
  if (!g) throw new Error("Canvas недоступен на этом устройстве.");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.translate(c.width / 2, c.height / 2);
  g.rotate((r * Math.PI) / 180);
  g.drawImage(img, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
  return c;
}

/** Освобождение памяти canvas (Safari держит буфер до обнуления размеров). */
export function release(c?: HTMLCanvasElement | null) {
  if (c) (c.width = 0), (c.height = 0);
}
