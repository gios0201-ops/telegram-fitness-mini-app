// Получение штрихкода: камера (только по нажатию, останавливается при закрытии и уходе в фон), фото или ввод цифр.
import { useEffect, useRef, useState } from "react";
import { checkCode, type CodeCheck } from "../../domain/barcode";
import { loadImage, prepare, release } from "../../shared/lib/image";
import { Button, Field, FormError } from "../../shared/ui/kit";
import { Icon } from "../../shared/ui/icons";
import { cameraPossible, decode } from "./scan";

type Ok = Extract<CodeCheck, { ok: true }>;

export function BarcodeFlow({ onCode, onCancel }: { onCode: (c: Ok) => void; onCancel: () => void }) {
  const [digits, setDigits] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);

  const first = (found: CodeCheck[]) => {
    const ok = found.find((f): f is Ok => f.ok);
    if (ok) return onCode(ok);
    const bad = found.find((f) => !f.ok);
    setErr(bad && !bad.ok ? `Код считан, но не прошёл проверку: ${bad.error}` : "Штрихкод не найден на фото. Снимите ближе и ровнее, без бликов, или введите цифры.");
  };

  const fromPhoto = async (f?: File) => {
    if (!f) return;
    setErr("");
    setBusy(true);
    let c: HTMLCanvasElement | undefined;
    try {
      c = prepare(await loadImage(f));
      first((await decode(c)).found);
    } catch (e) {
      setErr(`Фото не обработано: ${(e as Error).message}`);
    } finally {
      release(c);
      setBusy(false);
    }
  };

  const typed = () => {
    const r = checkCode(digits);
    if (!r.ok) return setErr(r.error);
    onCode(r);
  };

  return (
    <section className="scan" aria-label="Штрихкод">
      {camera ? (
        <Camera onFound={first} onStop={() => setCamera(false)} onError={(m) => (setCamera(false), setErr(m))} />
      ) : (
        <div className="grid2">
          {cameraPossible() && (
            <Button variant="secondary" icon="target" onClick={() => (setErr(""), setCamera(true))} disabled={busy}>
              Камера
            </Button>
          )}
          <label className={`btn btn--secondary file-btn${busy ? " is-busy" : ""}`}>
            <Icon name="import" size={20} />
            <span>{busy ? "Ищем код…" : "Фото штрихкода"}</span>
            <input type="file" accept="image/*" hidden disabled={busy} aria-label="Фото штрихкода" onChange={(e) => (void fromPhoto(e.target.files?.[0]), (e.target.value = ""))} />
          </label>
        </div>
      )}
      <form
        className="scan__digits"
        onSubmit={(e) => {
          e.preventDefault();
          typed();
        }}
      >
        <Field label="Цифры под штрихкодом" inputMode="numeric" maxLength={16} value={digits} onChange={(v) => (setDigits(v), setErr(""))} />
        <Button type="submit" variant="secondary">
          Найти по коду
        </Button>
      </form>
      <FormError text={err} />
      <Button variant="ghost" wide onClick={onCancel}>
        Отмена
      </Button>
    </section>
  );
}

/** Видео с камеры и поиск кода в кадре раз в ~350 мс. Поток останавливается при закрытии, находке и уходе в фон. */
function Camera({ onFound, onStop, onError }: { onFound: (f: CodeCheck[]) => void; onStop: () => void; onError: (m: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  // Колбэки через ref: поток камеры живёт ровно столько, сколько компонент на экране.
  const cb = useRef({ onFound, onStop, onError });
  cb.current = { onFound, onStop, onError };
  useEffect(() => {
    const { onStop: stopCb } = cb.current;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let stopped = false;
    let working = false;
    const canvas = document.createElement("canvas");
    const stop = () => {
      stopped = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      release(canvas);
    };
    const hide = () => document.visibilityState === "hidden" && (stop(), stopCb());
    document.addEventListener("visibilitychange", hide);
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false })
      .then(async (s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        const v = video.current!;
        v.srcObject = s;
        await v.play();
        timer = setInterval(async () => {
          if (working || stopped || !v.videoWidth) return;
          working = true;
          try {
            const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
            canvas.width = Math.round(v.videoWidth * k);
            canvas.height = Math.round(v.videoHeight * k);
            canvas.getContext("2d", { willReadFrequently: true })!.drawImage(v, 0, 0, canvas.width, canvas.height);
            const r = await decode(canvas);
            const ok = r.found.filter((f) => f.ok);
            if (ok.length && !stopped) {
              stop();
              cb.current.onFound(ok);
            }
          } catch {
            // Кадр не прочитан — следующий.
          } finally {
            working = false;
          }
        }, 350);
      })
      .catch((e: Error) => cb.current.onError(e.name === "NotAllowedError" ? "Доступ к камере не разрешён. Можно выбрать фото или ввести цифры." : "Камера недоступна. Можно выбрать фото или ввести цифры."));
    return () => (stop(), document.removeEventListener("visibilitychange", hide));
  }, []);
  return (
    <div className="scan__cam">
      <video ref={video} muted playsInline aria-label="Камера: наведите на штрихкод" />
      <Button variant="secondary" wide onClick={onStop}>
        Выключить камеру
      </Button>
    </div>
  );
}
