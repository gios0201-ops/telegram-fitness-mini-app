// Фото → подготовка (поворот, обрезка) → локальное распознавание с прогрессом, отменой и повтором.
// Ручной ввод доступен всегда: на слабом устройстве распознавание не начинается само.
import { useEffect, useRef, useState } from "react";
import { loadImage, noCrop, prepare, release, type Crop } from "../../shared/lib/image";
import { Button, FormError } from "../../shared/ui/kit";
import { recognizeLocal, weakDevice, type OcrLine, type OcrProgress } from "./ocr";

const STAGE: Record<OcrProgress["stage"], string> = { load: "Загрузка модуля распознавания", lang: "Загрузка языков (русский, английский)", init: "Подготовка", recognize: "Распознавание текста" };

export function PhotoOcr({ file, note, onText, onManual, onOther }: { file: File; note?: string; onOther: (f: File) => void; onText: (lines: OcrLine[]) => string | undefined | Promise<string | undefined>; onManual: () => void }) {
  const [img, setImg] = useState<HTMLImageElement>();
  const [rotate, setRotate] = useState(0);
  const [crop, setCrop] = useState<Crop>(noCrop);
  const [err, setErr] = useState("");
  const [progress, setProgress] = useState<OcrProgress>();
  const abort = useRef<AbortController>(undefined);
  const preview = useRef<HTMLDivElement>(null);
  const weak = weakDevice();

  useEffect(() => {
    let alive = true;
    setImg(undefined);
    setErr("");
    loadImage(file).then((i) => alive && setImg(i), (e: Error) => alive && setErr(e.message));
    return () => {
      alive = false;
    };
  }, [file]);

  // Предпросмотр — уменьшенная копия; полный размер готовится только для распознавания.
  useEffect(() => {
    if (!img || !preview.current) return;
    const c = prepare(img, rotate, crop, 640);
    c.className = "ocr__canvas";
    c.setAttribute("role", "img");
    c.setAttribute("aria-label", "Предпросмотр снимка");
    preview.current.replaceChildren(c);
    return () => release(c);
  }, [img, rotate, crop]);

  // Уход с экрана — остановить распознавание и освободить worker.
  useEffect(() => () => abort.current?.abort(), []);

  const run = async () => {
    if (!img) return;
    setErr("");
    const ac = new AbortController();
    abort.current = ac;
    setProgress({ stage: "load", value: 0 });
    const canvas = prepare(img, rotate, crop);
    try {
      const lines = await recognizeLocal(canvas, setProgress, ac.signal);
      if (!lines.length) throw new Error("Текст на снимке не найден. Попробуйте обрезать лишнее, повернуть снимок или введите текст вручную.");
      const problem = await onText(lines);
      if (problem) setErr(problem);
    } catch (e) {
      if ((e as DOMException).name === "AbortError") setErr("Распознавание отменено. Можно повторить или ввести текст вручную.");
      else setErr(`Не удалось распознать: ${(e as Error).message}`);
    } finally {
      release(canvas);
      abort.current = undefined;
      setProgress(undefined);
    }
  };

  const edge = (k: keyof Crop, label: string) => (
    <label className="ocr__crop">
      <span>{label}</span>
      <input type="range" min={0} max={40} step={1} value={Math.round(crop[k] * 100)} disabled={!!progress} onChange={(e) => setCrop({ ...crop, [k]: Number(e.target.value) / 100 })} aria-label={`Обрезать ${label.toLowerCase()}`} />
    </label>
  );

  return (
    <section className="ocr" aria-label="Распознавание снимка">
      {note && <p className="note">{note}</p>}
      <div className="ocr__preview" ref={preview} />
      {img && (
        <>
          <div className="grid2">
            <Button variant="secondary" disabled={!!progress} onClick={() => setRotate((r) => r - 90)}>
              Повернуть влево
            </Button>
            <Button variant="secondary" disabled={!!progress} onClick={() => setRotate((r) => r + 90)}>
              Повернуть вправо
            </Button>
          </div>
          <details className="ocr__crops">
            <summary>Обрезать края</summary>
            {edge("top", "Сверху")}
            {edge("bottom", "Снизу")}
            {edge("left", "Слева")}
            {edge("right", "Справа")}
          </details>
        </>
      )}
      {progress ? (
        <div className="ocr__progress" role="status" aria-live="polite">
          <p>
            {STAGE[progress.stage]} · <span className="num">{Math.round(progress.value * 100)}%</span>
          </p>
          <progress max={1} value={progress.value} aria-label={STAGE[progress.stage]} />
          <Button wide variant="secondary" onClick={() => abort.current?.abort()}>
            Отменить
          </Button>
        </div>
      ) : (
        img && (
          <>
            <p className="muted small">Распознавание идёт на этом устройстве, снимок никуда не отправляется. При первом запуске загружается около 6 МБ из приложения, затем данные берутся из памяти устройства.</p>
            {weak && <p className="note">Устройство может не справиться: распознавание займёт много памяти. Надёжнее ввести текст вручную.</p>}
            <Button wide icon="check" onClick={() => void run()}>
              {err ? "Повторить распознавание" : "Распознать на устройстве"}
            </Button>
          </>
        )
      )}
      <FormError text={err} />
      {!progress && (
        <label className="btn btn--ghost file-btn">
          <span>Выбрать другой снимок</span>
          <input type="file" accept="image/*" hidden onChange={(e) => (e.target.files?.[0] && onOther(e.target.files[0]), (e.target.value = ""))} />
        </label>
      )}
      <Button wide variant="ghost" onClick={onManual} disabled={!!progress}>
        Ввести текст вручную
      </Button>
    </section>
  );
}
