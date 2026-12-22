// Карточка итога занятия: рисуется на устройстве (canvas → PNG) только по нажатию. Никуда не отправляется сама:
// человек сам сохраняет картинку или передаёт её через системное меню «Поделиться».
import { useEffect, useState } from "react";
import { setLabel, totals, type SessionRec, type SetRec } from "../../domain/workout";
import { longDate } from "../../shared/lib/dates";
import { fmt, plural, secText } from "../../shared/lib/format";
import { Button, FormError, Sheet } from "../../shared/ui/kit";

function draw(s: SessionRec, sets: SetRec[]) {
  const c = document.createElement("canvas");
  c.width = 1080;
  c.height = 1350;
  const g = c.getContext("2d")!;
  const font = getComputedStyle(document.body).fontFamily || "sans-serif";
  g.fillStyle = "#0f1210";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#c8f53c";
  g.fillRect(80, 120, 120, 12);
  g.font = `700 44px ${font}`;
  g.fillText("РОСТ", 80, 100);
  g.fillStyle = "#ffffff";
  g.font = `800 72px ${font}`;
  g.fillText(s.title.slice(0, 26), 80, 230);
  g.fillStyle = "#a9b0a6";
  g.font = `500 40px ${font}`;
  g.fillText(longDate(s.date), 80, 295);
  const t = totals(sets);
  const big = [
    [`${t.sets}`, plural(t.sets, "подход", "подхода", "подходов")],
    t.tonnage ? [fmt(t.tonnage), "кг тоннаж"] : t.km ? [fmt(t.km), "км"] : t.sec ? [secText(t.sec), "время"] : [`${t.reps}`, "повторов"],
  ];
  big.forEach(([v, l], i) => {
    g.fillStyle = "#ffffff";
    g.font = `800 120px ${font}`;
    g.fillText(v, 80 + i * 480, 480);
    g.fillStyle = "#a9b0a6";
    g.font = `500 38px ${font}`;
    g.fillText(l, 80 + i * 480, 535);
  });
  let y = 660;
  g.font = `600 40px ${font}`;
  for (const it of s.items) {
    const mine = sets.filter((x) => x.item === it.id);
    if (!mine.length || y > 1200) continue;
    g.fillStyle = "#ffffff";
    g.fillText(it.name.slice(0, 34), 80, y);
    g.fillStyle = "#a9b0a6";
    g.font = `500 34px ${font}`;
    g.fillText(mine.map((x) => setLabel(x, it.kind)).join(", ").slice(0, 52), 80, y + 46);
    g.font = `600 40px ${font}`;
    y += 120;
  }
  return c;
}

export function ShareCard({ s, sets, onClose }: { s: SessionRec; sets: SetRec[]; onClose: () => void }) {
  const [file, setFile] = useState<{ url: string; blob: Blob }>();
  const [err, setErr] = useState("");
  useEffect(() => {
    let url = "";
    const c = draw(s, sets);
    c.toBlob((b) => {
      if (!b) return setErr("Картинка не создалась на этом устройстве.");
      url = URL.createObjectURL(b);
      setFile({ url, blob: b });
      c.width = c.height = 0;
    }, "image/png");
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [s, sets]);
  const name = `rost-${s.date}.png`;
  const canShare = !!file && typeof navigator.canShare === "function" && navigator.canShare({ files: [new File([file.blob], name, { type: "image/png" })] });
  return (
    <Sheet title="Карточка итога" onClose={onClose}>
      <p className="muted small">Картинка создана на этом устройстве и никуда не отправлена. Вы решаете, сохранить её или поделиться.</p>
      {file && <img className="share-card" src={file.url} alt={`Итог занятия «${s.title}»`} />}
      <FormError text={err} />
      <div className="sheet__actions">
        {file && (
          <a className="btn btn--primary btn--wide" href={file.url} download={name}>
            Сохранить картинку
          </a>
        )}
        {canShare && (
          <Button wide variant="secondary" onClick={() => void navigator.share({ files: [new File([file!.blob], name, { type: "image/png" })] }).catch(() => undefined)}>
            Поделиться…
          </Button>
        )}
      </div>
    </Sheet>
  );
}
