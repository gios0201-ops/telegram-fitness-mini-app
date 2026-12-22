// Импорт программы: текст, CSV, XLSX, скриншот. Скриншот: сначала встроенный TextDetector (если есть), иначе или при неудаче —
// локальное распознавание tesseract.js по действию человека. Текст и результат распознавания идут через один разбор.
// Путь: источник → распознавание → предпросмотр с исправлением строк → сохранение только после подтверждения.
// Исходник хранится в черновике (только на устройстве) до успешного сохранения — ошибка не теряет вставленный текст.
import { useEffect, useState } from "react";
import { useApp } from "../../app/ctx";
import { newId, type Change } from "../../data/store";
import type { ProgramDay } from "../../data/schema";
import { parseCsv, parseLine, parseTable, parseText, type Parsed } from "../../domain/importText";
import { readXlsx } from "../../domain/xlsx";
import { targetLabel } from "../../domain/workout";
import { Button, FormError } from "../../shared/ui/kit";
import { Icon } from "../../shared/ui/icons";
import { PhotoOcr } from "../ocr/PhotoOcr";
import type { OcrLine } from "../ocr/ocr";

/** Уверенность распознавания строки ниже порога — значения не угадываются, строку нужно подтвердить или исправить. */
const DOUBT = 75;
const usable = (p: Parsed) => p.days.some((d) => d.lines.some((l) => l.status !== "error"));
/** Пригодный результат снимка: хотя бы одна строка с упражнением каталога или с целью (подходы, время, дистанция). */
const usableOcr = (p: Parsed, conf: Map<string, number>) =>
  p.days.some((d) => d.lines.some((l) => l.status === "ok" || (l.status === "new" && Object.keys(l.target).length > 0 && (conf.get(l.raw.trim()) ?? 0) >= DOUBT)));

type Source = "text" | "csv" | "xlsx" | "image";
type DraftBody = { source: Source; text: string; title: string };

const sample = `День 1 — Верх:
Жим лёжа 4x8 60 кг
Тяга штанги в наклоне 3x10 50 кг
Отжимания 3x15
День 2 — Низ:
Приседания 4x6 80 кг отдых 120 с
Планка 3 подхода 1:00`;

/** Распознавание текста на изображении средствами устройства (Shape Detection API). Сервисов нет — если API нет, так и говорим. */
type TextDetectorCtor = new () => { detect(img: ImageBitmapSource): Promise<{ rawValue: string; boundingBox: DOMRectReadOnly }[]> };
const textDetector = () => (globalThis as unknown as { TextDetector?: TextDetectorCtor }).TextDetector;

export function ImportScreen() {
  const app = useApp();
  const [source, setSource] = useState<Source>("text");
  const [text, setText] = useState("");
  const [title, setTitle] = useState("Моя программа");
  const [parsed, setParsed] = useState<Parsed>();
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<{ file: File; note?: string }>();

  // Восстановление черновика импорта после закрытия приложения.
  useEffect(() => {
    const d = app.store.get("draft", "imp");
    const b = d?.body as DraftBody | undefined;
    if (b && typeof b.text === "string" && b.text) {
      setText(b.text);
      setTitle(typeof b.title === "string" && b.title ? b.title : "Моя программа");
      if (b.source === "text" || b.source === "csv" || b.source === "xlsx" || b.source === "image") setSource(b.source);
    }
  }, [app.store]);

  const keepDraft = async (t: string, s: Source = source) => {
    if (app.demo) return;
    try {
      await app.store.commit([{ c: "draft", id: "imp", d: { kind: "import", body: { source: s, text: t.slice(0, 200_000), title } satisfies DraftBody } }]);
    } catch (e) {
      setErr(`Черновик не сохранён на устройстве: ${(e as Error).message}`);
    }
  };

  const recognize = async (t = text, s = source, ocr?: OcrLine[]) => {
    setErr("");
    if (!t.trim()) return setErr("Вставьте текст программы или выберите файл.");
    await keepDraft(t, s);
    const p = s === "csv" ? parseTable(parseCsv(t)) : parseText(t);
    if (!p.days.length) return setErr("Не нашли ни одного упражнения. Проверьте текст: одна строка — одно упражнение, например «Жим лёжа 4x8 60 кг».");
    if (ocr) {
      const conf = new Map(ocr.map((o) => [o.text.trim(), o.conf]));
      for (const d of p.days)
        for (const l of d.lines) {
          const c = conf.get(l.raw.trim());
          l.orig = l.raw;
          if (c === undefined || c < DOUBT) l.doubt = true;
        }
    }
    setParsed(p);
  };

  /** Результат распознавания снимка (встроенного или локального) → тот же разбор, что и для текста. */
  const fromOcr = async (lines: OcrLine[]): Promise<string | undefined> => {
    const t = lines.map((l) => l.text).join("\n");
    if (!usableOcr(parseText(t), new Map(lines.map((l) => [l.text.trim(), l.conf])))) return "Программа на снимке не найдена: распознанный текст не похож на упражнения. Обрежьте лишнее, поверните снимок или введите текст вручную.";
    setSource("image");
    setText(t);
    setPhoto(undefined);
    await recognize(t, "image", lines);
    return undefined;
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setErr("");
    setBusy(true);
    try {
      if (/\.xlsx$/i.test(f.name)) {
        const rows = await readXlsx(await f.arrayBuffer());
        const csv = rows.map((r) => r.map((c) => (/[";\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(";")).join("\n");
        setSource("csv");
        setText(csv);
        await recognize(csv, "csv");
        setSource("xlsx");
      } else if (/\.(csv|tsv|txt)$/i.test(f.name) || f.type.startsWith("text/")) {
        const t = await f.text();
        const s: Source = /\.(csv|tsv)$/i.test(f.name) ? "csv" : "text";
        setSource(s);
        setText(t);
        await recognize(t, s);
      } else if (f.type.startsWith("image/")) {
        setSource("image");
        const TD = textDetector();
        if (!TD) return setPhoto({ file: f });
        // Быстрый встроенный путь. Ошибка, пустой или непригодный результат — предлагаем локальное распознавание.
        let lines: OcrLine[] = [];
        try {
          const bmp = await createImageBitmap(f);
          const found = await new TD().detect(bmp);
          bmp.close();
          lines = found.sort((a, b) => a.boundingBox.top - b.boundingBox.top || a.boundingBox.left - b.boundingBox.left).map((x) => ({ text: x.rawValue.trim(), conf: 100 }));
        } catch {
          lines = [];
        }
        const t = lines.map((l) => l.text).join("\n");
        if (!t.trim() || !usable(parseText(t))) return setPhoto({ file: f, note: "Встроенное распознавание устройства не нашло программу на снимке. Попробуйте распознавание в приложении." });
        const problem = await fromOcr(lines);
        if (problem) setPhoto({ file: f, note: "Встроенное распознавание устройства не нашло программу на снимке. Попробуйте распознавание в приложении." });
      } else setErr("Поддерживаются текст, CSV, XLSX и изображения.");
    } catch (e) {
      setErr(`Файл не прочитан: ${(e as Error).message} Исходник не изменён.`);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!parsed) return;
    setErr("");
    const bad = parsed.days.flatMap((d) => d.lines).filter((l) => !l.skip && l.status === "error");
    if (bad.length) return setErr(`Исправьте или исключите строки с ошибками: ${bad.length}.`);
    const doubt = parsed.days.flatMap((d) => d.lines).filter((l) => !l.skip && l.doubt);
    if (doubt.length) return setErr(`Проверьте строки, распознанные неуверенно: ${doubt.length}. Исправьте или нажмите «Верно».`);
    const changes: Change[] = [];
    const newEx = new Map<string, string>();
    const days: ProgramDay[] = parsed.days
      .map((d) => ({
        id: newId("d"),
        title: d.title.slice(0, 80),
        weekdays: d.weekdays,
        items: d.lines
          .filter((l) => !l.skip)
          .slice(0, 40)
          .map((l) => {
            let exId = l.exId;
            if (!exId) {
              const key = l.name.toLowerCase();
              exId = newEx.get(key);
              if (!exId) {
                exId = newId("x");
                newEx.set(key, exId);
                changes.push({ c: "exercise", id: exId, d: { name: l.name.slice(0, 80), kind: l.kind, muscles: [], secondary: [], equipment: [], places: [] } });
              }
            }
            return { id: newId("i"), exId, target: l.target };
          }),
      }))
      .filter((d) => d.items.length);
    if (!days.length) return setErr("Нечего сохранять: все строки исключены.");
    const pid = newId("p");
    changes.push({ c: "program", id: pid, d: { title: title.trim().slice(0, 80) || "Моя программа", source: source === "csv" || source === "xlsx" ? source : "text", days: days.slice(0, 14) } });
    const profile = app.store.list("profile")[0];
    if (profile && !profile.activeProgramId) {
      const { id: _i, at: _a, ...rest } = profile;
      void _i, void _a;
      changes.push({ c: "profile", id: "me", d: { ...rest, activeProgramId: pid } });
    }
    if (app.store.get("draft", "imp")) changes.push({ c: "draft", id: "imp", d: null });
    const e = await app.save(changes, "Программа сохранена");
    if (e) return setErr(`Не сохранено: ${e} Исходный текст остался в черновике.`);
    app.replace({ k: "program", id: pid });
  };

  const updateLine = (di: number, li: number, raw: string) =>
    setParsed((p) => p && { days: p.days.map((d, i) => (i !== di ? d : { ...d, lines: d.lines.map((l, j) => (j !== li ? l : { ...parseLine(raw), skip: l.skip, orig: l.orig })) })) });
  const toggleSkip = (di: number, li: number) => setParsed((p) => p && { days: p.days.map((d, i) => (i !== di ? d : { ...d, lines: d.lines.map((l, j) => (j !== li ? l : { ...l, skip: !l.skip })) })) });
  const confirmLine = (di: number, li: number) => setParsed((p) => p && { days: p.days.map((d, i) => (i !== di ? d : { ...d, lines: d.lines.map((l, j) => (j !== li ? l : { ...l, doubt: false })) })) });
  const renameDay = (di: number, t: string) => setParsed((p) => p && { days: p.days.map((d, i) => (i !== di ? d : { ...d, title: t })) });

  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={parsed ? () => setParsed(undefined) : photo ? () => setPhoto(undefined) : app.back} />
        <h1>Импорт программы</h1>
        <span />
      </header>
      {!parsed && photo ? (
        <PhotoOcr file={photo.file} onOther={(f) => setPhoto({ file: f })} note={photo.note} onText={fromOcr} onManual={() => (setPhoto(undefined), setErr("Скопируйте текст со скриншота (на телефоне — долгое нажатие на фото) и вставьте его в поле."))} />
      ) : !parsed ? (
        <>
          <p className="muted">Файлы и текст разбираются на этом устройстве и никуда не отправляются.</p>
          <label className="field">
            <span className="field__label">Текст программы</span>
            <textarea className="textarea" rows={10} value={text} placeholder={sample} onChange={(e) => setText(e.target.value)} onBlur={() => text && void keepDraft(text)} aria-label="Текст программы" />
          </label>
          <div className="grid2">
            <Button icon="check" onClick={() => void recognize(text, source === "csv" ? "csv" : "text")} disabled={busy}>
              Распознать
            </Button>
            <label className="btn btn--secondary file-btn">
              <Icon name="import" size={20} />
              <span>Файл или скриншот</span>
              <input type="file" accept=".txt,.csv,.tsv,.xlsx,image/*,text/plain,text/csv" onChange={(e) => (void onFile(e.target.files?.[0]), (e.target.value = ""))} hidden />
            </label>
          </div>
          {!text && (
            <button type="button" className="link" onClick={() => setText(sample)}>
              Вставить пример формата
            </button>
          )}
          <FormError text={err} />
        </>
      ) : (
        <>
          <label className="field">
            <span className="field__label">Название программы</span>
            <span className="field__box">
              <input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} />
            </span>
          </label>
          {parsed.days.map((d, di) => (
            <section key={di} className="import-day" aria-label={d.title}>
              <input className="import-day__title" value={d.title} maxLength={60} aria-label="Название дня" onChange={(e) => renameDay(di, e.target.value)} />
              <ul className="list">
                {d.lines.map((l, li) => (
                  <li key={li} className={`import-line import-line--${l.skip ? "skip" : l.doubt ? "doubt" : l.status}`}>
                    {l.orig !== undefined && (
                      <p className="import-line__orig">
                        Распознано: <q>{l.orig}</q>
                      </p>
                    )}
                    <input value={l.raw} aria-label={`Строка ${li + 1}`} onChange={(e) => updateLine(di, li, e.target.value)} />
                    <p className="import-line__meta">
                      {l.status === "error" ? (
                        <span className="error-text">{l.message}</span>
                      ) : (
                        <>
                          <b>{l.name}</b> · {targetLabel(l.target, l.kind) || "без цели"}
                          {l.status === "new" && <span className="tag">новое упражнение</span>}
                        </>
                      )}
                    </p>
                    {l.doubt && !l.skip && (
                      <span className="import-line__doubt">
                        Распознано неуверенно — сверьте со снимком.{" "}
                        <button type="button" className="link link--inline" onClick={() => confirmLine(di, li)}>
                          Верно
                        </button>
                      </span>
                    )}
                    <button type="button" className="link link--inline" onClick={() => toggleSkip(di, li)}>
                      {l.skip ? "Вернуть" : "Исключить"}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <FormError text={err} />
          <Button wide icon="check" onClick={() => void save()}>
            Сохранить программу
          </Button>
        </>
      )}
    </div>
  );
}
