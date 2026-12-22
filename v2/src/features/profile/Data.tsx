// Данные и резерв: статус синхронизации, конфликты, резервный файл (экспорт и восстановление с предпросмотром),
// резерв в памяти Telegram на устройстве, снимок перед заменой. Фото в резерв не входят — это сказано явно.
import { useEffect, useState } from "react";
import { useApp } from "../../app/ctx";
import { applyBackup, downloadText, lastSnapshot, makeBackup, readBackup, collectionTitles, type Preview } from "../../data/backup";
import { deviceState, onDeviceState, readDeviceBackup, writeDeviceBackup } from "../../data/device";
import { conflictVersions, useStoreVersion } from "../../data/store";
import { budgetLimit, syncLabels } from "../../data/sync";
import { describeEntity } from "./describe";
import { wipeAccount } from "../../data/wipe";
import { capabilities, device } from "../../shared/telegram/telegram";
import { fmt } from "../../shared/lib/format";
import { Button, FormError, Sheet } from "../../shared/ui/kit";
import { Icon } from "../../shared/ui/icons";

const time = (ms?: number) => (ms ? new Date(ms).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "—");

export function DataScreen() {
  const app = useApp();
  useStoreVersion(app.store);
  const [dev, setDev] = useState(deviceState());
  useEffect(() => onDeviceState(() => setDev(deviceState())), []);
  const [preview, setPreview] = useState<Preview>();
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [snap, setSnap] = useState<{ at: number; text: string }>();
  useEffect(() => void lastSnapshot(app.store).then(setSnap), [app.store, preview]);

  const s = app.syncState;
  const pending = app.store.pending;
  const status = app.demo ? "Демо: записи только в памяти" : !s ? (app.mode === "browser" ? "Только на этом устройстве (вне Telegram)" : "Облако недоступно в этом запуске") : syncLabels[s.status];

  const exportFile = async () => {
    setErr("");
    const b = await makeBackup(app.store, app.account);
    if (!downloadText(b.text, b.name)) setErr("Браузер не дал сохранить файл.");
    else app.toast(`Файл ${b.name} сохранён`);
  };
  const openText = async (text: string) => {
    setErr("");
    const r = await readBackup(text, app.store, app.account);
    if (!r.ok) return setErr(r.error);
    setPreview(r.preview);
  };
  const onFile = async (f?: File) => {
    if (!f) return;
    if (f.size > 30e6) return setErr("Файл слишком большой для резервной копии РОСТ.");
    await openText(await f.text());
  };
  const fromDevice = async () => {
    setErr("");
    try {
      const d = await readDeviceBackup();
      if (!d) return setErr("Резерва на устройстве пока нет.");
      await openText(d.text);
    } catch (e) {
      setErr(`Резерв на устройстве не прочитан: ${(e as Error).message}`);
    }
  };

  return (
    <div className="page">
      <header className="page__head">
        <Button variant="ghost" icon="chevronLeft" label="Назад" onClick={app.back} />
        <h1>Данные и резерв</h1>
        <span />
      </header>

      <section className="card" aria-label="Синхронизация">
        <p className="label">Где записи</p>
        <p data-testid="sync-status">
          <b>{status}</b>
        </p>
        <p className="muted num">Сохранено на этом устройстве: {app.store.count()} записей.{pending > 0 && !app.demo ? ` Ждут отправки в облако: ${pending}.` : ""}</p>
        {s?.message && <p className="error-text">{s.message}</p>}
        {s && (
          <p className="muted num">
            Облако Telegram: {s.keyCount} из 1024 ключей (наш предел {budgetLimit(s.legacyKeys > 0)}), последняя синхронизация {time(s.lastOk)}.
          </p>
        )}
        {s && s.corruptPages.length > 0 && <p className="error-text">Не полностью получено страниц из облака: {s.corruptPages.length}. Полученные записи сохранены, остальное будет прочитано повторно; местные записи не тронуты.</p>}
        {s?.status === "wiped" && app.sync && <WipedElsewhere />}
        {app.sync && (
          <Button variant="secondary" icon="undo" onClick={() => void app.sync!.run({ pull: true })}>
            Синхронизировать сейчас
          </Button>
        )}
      </section>

      {app.store.conflicts.length > 0 && <Conflicts />}

      <p className="label">Резервный файл</p>
      <p className="muted">Все записи, кроме изображений: файл не содержит фото (только даты и подписи к ним), сами фото остаются только на этом устройстве. При восстановлении имеющиеся здесь фото не удаляются.</p>
      <div className="grid2">
        <Button variant="secondary" icon="import" onClick={() => void exportFile()}>
          Сохранить файл
        </Button>
        <label className="btn btn--secondary file-btn">
          <Icon name="undo" size={20} />
          <span>Восстановить из файла</span>
          <input type="file" accept=".json,application/json" hidden onChange={(e) => void onFile(e.target.files?.[0])} data-testid="restore-input" />
        </label>
      </div>

      {capabilities().deviceStorage && !app.demo && (
        <>
          <p className="label">Резерв в Telegram на этом устройстве</p>
          <p className="muted num">
            {dev.status === "ok" && (dev.at ? `Обновлён ${time(dev.at)}, ${fmt((dev.chars ?? 0) / 1000)} тыс. символов из 2 300. Без изображений.` : "Копия ещё не создана: она появится после первой записи.")}
            {dev.status === "saving" && "Обновляется…"}
            {dev.status === "off" && "Обновляется автоматически после изменений."}
            {(dev.status === "error" || dev.status === "too-large") && <span className="error-text">{dev.message}</span>}
          </p>
          <div className="grid2">
            <Button variant="secondary" onClick={() => void writeDeviceBackup(app.store)}>
              Обновить сейчас
            </Button>
            <Button variant="secondary" onClick={() => void fromDevice()}>
              Восстановить
            </Button>
          </div>
        </>
      )}

      {snap && (
        <>
          <p className="label">Снимок перед последней заменой</p>
          <Button variant="ghost" icon="undo" onClick={() => void openText(snap.text)}>
            Вернуть данные от {time(snap.at)}
          </Button>
        </>
      )}
      <FormError text={err} />

      {preview && (
        <RestoreSheet
          p={preview}
          busy={busy}
          onClose={() => setPreview(undefined)}
          onApply={async (mode, withDeletions) => {
            setBusy(true);
            try {
              const n = await applyBackup(app.store, preview, mode, app.account, { withDeletions });
              if (!app.demo) app.sync?.schedule();
              app.toast(n ? `Восстановлено записей: ${n}` : "Изменений нет — всё уже на месте");
              setPreview(undefined);
            } catch (e) {
              setErr(`Восстановление не выполнено: ${(e as Error).message} Текущие данные не изменены.`);
              setPreview(undefined);
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
    </div>
  );
}

function RestoreSheet({ p, busy, onClose, onApply }: { p: Preview; busy: boolean; onClose: () => void; onApply: (m: "merge" | "replace", withDeletions?: boolean) => void }) {
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [withDeletions, setWithDeletions] = useState(false);
  const [mine, setMine] = useState(!p.otherAccount);
  return (
    <Sheet title="Восстановление" onClose={() => !busy && onClose()}>
      <p className="num">Файл от {new Date(p.exportedAt).toLocaleString("ru-RU")}. Контрольная сумма совпала. Изображений в файле нет — фото на этом устройстве не изменятся.</p>
      {p.otherAccount && (
        <>
          <p className="error-text">Файл создан в другом аккаунте или вне Telegram.</p>
          <label className="check">
            <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Это мои записи — применить
          </label>
        </>
      )}
      <ul className="list" data-testid="restore-preview">
        {p.byCollection.map(([t, n]) => (
          <li key={t} className="row row--static">
            <span className="row__title">{t}</span>
            <span className="num">{n}</span>
          </li>
        ))}
      </ul>
      <p className="muted num">
        Новых: {p.added} · обновится: {p.updated} · без изменений: {p.same} · на устройстве новее (не меняются): {p.localNewer}
      </p>
      {p.deleted > 0 && (
        <div className="note" data-testid="restore-contested">
          <p className="num">
            Спорные изменения: в файле удалено записей, которые есть на этом устройстве: <b>{p.deleted}</b>. По умолчанию они остаются.
          </p>
          <label className="check">
            <input type="checkbox" checked={withDeletions} onChange={(e) => setWithDeletions(e.target.checked)} /> Удалить и их ({p.deleted}) — перед этим РОСТ сохранит снимок текущих данных
          </label>
        </div>
      )}
      <Button wide icon="check" disabled={busy || !mine} onClick={() => onApply("merge", withDeletions)}>
        {withDeletions ? `Объединить и удалить ${p.deleted}` : "Объединить с текущими"}
      </Button>
      {!confirmReplace ? (
        <Button wide variant="ghost" disabled={busy || !mine} onClick={() => setConfirmReplace(true)}>
          Заменить текущие данные…
        </Button>
      ) : (
        <>
          <p className="note">Записи, которых нет в файле, будут удалены (фото на устройстве остаются). Перед заменой РОСТ сохранит снимок текущих данных — его можно вернуть на этом экране.</p>
          <Button wide variant="danger" disabled={busy || !mine} onClick={() => onApply("replace")}>
            Заменить
          </Button>
        </>
      )}
    </Sheet>
  );
}

/** Облачная копия удалена на другом устройстве, а здесь остались записи прежнего поколения: решает человек. */
function WipedElsewhere() {
  const app = useApp();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ask, setAsk] = useState<"keep" | "local">();
  const keepHere = async () => {
    setBusy(true);
    setErr("");
    try {
      const gen = await app.sync!.cloudGeneration();
      await app.sync!.adoptGeneration(gen);
      const n = await app.store.requeueAll();
      app.sync!.schedule(0);
      setAsk(undefined);
      app.toast(`В облако снова отправляются записи этого устройства: ${n}`);
    } catch (e) {
      setErr(`Не выполнено: ${(e as Error).message}. Записи на устройстве не изменены.`);
    } finally {
      setBusy(false);
    }
  };
  // 09.2: очищается только устаревшая копия на этом устройстве. Облако, его поколение r2_gen и новые записи других
  // устройств не трогаются — после очистки аккаунт открывается заново и получает актуальные записи из облака.
  const clearHere = async () => {
    setBusy(true);
    setErr("");
    const r = await wipeAccount({ store: app.store, sync: app.sync, cloud: app.cloud, device: app.mode === "telegram" ? device() : undefined, telegram: app.mode === "telegram", cloudToo: false });
    if (r.ok) return app.reopen();
    setErr(`Не очищено: ${r.message}. Записи на устройстве не изменены.`);
    setBusy(false);
  };
  return (
    <div className="note" data-testid="wiped-elsewhere">
      <p>Что сделать с записями этого устройства ({app.store.count()})? Пока вы не выберете, они хранятся только здесь. Сначала можно сохранить резервный файл ниже.</p>
      {ask === undefined && (
        <>
          <Button wide variant="secondary" disabled={busy} onClick={() => setAsk("keep")}>
            Вернуть записи этого устройства в облако
          </Button>
          <Button wide variant="secondary" disabled={busy} onClick={() => setAsk("local")}>
            Очистить копию только на этом устройстве
          </Button>
        </>
      )}
      {ask === "keep" && (
        <>
          <p>Записи этого устройства снова появятся в облаке и на других устройствах, в том числе удалённые там. Вернуть?</p>
          <Button wide disabled={busy} onClick={() => void keepHere()}>
            Вернуть в облако
          </Button>
          <Button wide variant="ghost" disabled={busy} onClick={() => setAsk(undefined)}>
            Отмена
          </Button>
        </>
      )}
      {ask === "local" && (
        <>
          <p>Записи удалятся только на этом устройстве (вместе с резервом Telegram на нём). Облако и записи, сделанные на других устройствах после удаления, не изменятся — они загрузятся сюда заново.</p>
          <Button wide variant="danger" disabled={busy} onClick={() => void clearHere()}>
            Очистить на этом устройстве
          </Button>
          <Button wide variant="ghost" disabled={busy} onClick={() => setAsk(undefined)}>
            Отмена
          </Button>
        </>
      )}
      <FormError text={err} />
    </div>
  );
}

function Conflicts() {
  const app = useApp();
  const list = app.store.conflicts;
  const [err, setErr] = useState("");
  const pick = async (c: (typeof list)[number], v: ReturnType<typeof conflictVersions>[number]) => {
    setErr("");
    try {
      await app.store.resolve(c, v);
      app.sync?.schedule();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <section className="card" aria-label="Конфликты">
      <p className="label">Нужно выбрать версию: {list.length}</p>
      <p className="muted">Одну и ту же запись изменили на разных устройствах. Ничего не потеряно: выберите, какую версию оставить.</p>
      <ul className="list">
        {list.map((c) => (
          <li key={c.c + c.id} className="conflict">
            <b>{collectionTitles[c.c]}</b>
            {conflictVersions(c).map((v, i) => (
              <button key={i} type="button" className="row" onClick={() => void pick(c, v)}>
                <span className="row__main">
                  <span className="row__title">{i === 0 ? "Сейчас на этом устройстве" : v.dev === app.store.dev ? "Версия этого устройства" : `Версия другого устройства${conflictVersions(c).length > 2 ? ` ${i}` : ""}`}</span>
                  <span className="row__sub num">{describeEntity(v)}</span>
                </span>
              </button>
            ))}
          </li>
        ))}
      </ul>
      <FormError text={err} />
    </section>
  );
}
