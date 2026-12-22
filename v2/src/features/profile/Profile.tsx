// Профиль: ответы анкеты (правка по шагу), тема, данные и резерв, перенос, достижения, выход из демо, удаление записей.
import { useRef, useState } from "react";
import { useApp, useList } from "../../app/ctx";
import { steps, stepSummary, type StepId } from "../../domain/profile";
import { xpTotal } from "../../domain/gamification";
import { device } from "../../shared/telegram/telegram";
import { syncLabels } from "../../data/sync";
import { wipeAccount } from "../../data/wipe";
import { Icon } from "../../shared/ui/icons";
import { Avatar, Button, Choice, FormError, Sheet } from "../../shared/ui/kit";
import { useGameInputs } from "../progress/Achievements";

type ThemePref = "auto" | "dark" | "light";

export function ProfileTab({ theme, onTheme, onEdit, onWiped }: { theme: ThemePref; onTheme: (t: ThemePref) => void; onEdit: (pos: StepId) => void; onWiped: () => void }) {
  const app = useApp();
  const profile = useList("profile")[0];
  const game = xpTotal(useGameInputs());
  const [wipe, setWipe] = useState(false);
  const name = profile?.name || app.user.name || "Без имени";
  const syncLabel = app.demo ? "Демо — записи не сохраняются" : app.syncState ? syncLabels[app.syncState.status] : app.mode === "browser" ? "Только на этом устройстве" : "Облако недоступно";
  return (
    <div className="page">
      <header className="profile-head">
        <Avatar name={name} photo={app.user.photo} size={56} />
        <div>
          <h1>{name}</h1>
          <button type="button" className="link link--inline num" onClick={() => app.go({ k: "achievements" })}>
            Уровень {game.level} · {game.xp} XP
          </button>
        </div>
      </header>
      {app.demo && (
        <section className="card">
          <p>Это демо с примерами записей. Ваши данные не затронуты.</p>
          <Button wide onClick={app.exitDemo}>
            Выйти из демо
          </Button>
        </section>
      )}

      {profile && (
        <>
          <p className="label">Мои ответы</p>
          <ul className="list">
            {steps.map((s) => (
              <li key={s.id}>
                <button type="button" className="row" onClick={() => onEdit(s.id)} disabled={app.demo}>
                  <span className="row__main">
                    <span className="row__title">{s.title}</span>
                    <span className="row__sub">{stepSummary(profile.answers, s.id) ?? "Не указано"}</span>
                  </span>
                  <Icon name="edit" size={18} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="label">Тема</p>
      <div className="chips" role="radiogroup" aria-label="Тема">
        {(
          [
            ["auto", "Как в Telegram"],
            ["dark", "Тёмная"],
            ["light", "Светлая"],
          ] as const
        ).map(([id, t]) => (
          <Choice key={id} compact selected={theme === id} onToggle={() => onTheme(id)} title={t} />
        ))}
      </div>

      <p className="label">Записи</p>
      <ul className="list">
        <li>
          <button type="button" className="row" onClick={() => app.go({ k: "data" })}>
            <span className="row__main">
              <span className="row__title">Данные и резерв</span>
              <span className="row__sub">{syncLabel}</span>
            </span>
            <Icon name="chevronRight" size={20} />
          </button>
        </li>
        {!app.demo && app.mode === "telegram" && (
          <li>
            <button type="button" className="row" onClick={() => app.go({ k: "migrate" })}>
              <span className="row__main">
                <span className="row__title">Перенос из прежней версии</span>
                <span className="row__sub">{app.syncState?.legacyKeys ? "Найдены записи прежней версии" : "Записи прежней версии только читаются"}</span>
              </span>
              <Icon name="chevronRight" size={20} />
            </button>
          </li>
        )}
        <li>
          <button type="button" className="row" onClick={() => app.go({ k: "achievements" })}>
            <span className="row__main">
              <span className="row__title">Достижения</span>
            </span>
            <Icon name="chevronRight" size={20} />
          </button>
        </li>
      </ul>
      {!app.demo && (
        <Button variant="ghost" icon="trash" onClick={() => setWipe(true)}>
          Удалить все мои записи
        </Button>
      )}
      {wipe && <WipeSheet onClose={() => setWipe(false)} onWiped={onWiped} />}
    </div>
  );
}

/**
 * Удаление: локальная база, страницы r2_* в облаке и резерв r2b_* на устройстве. Ключи прежней версии fit_v* не трогаются.
 * Если облако недоступно — ничего не удаляем: иначе записи вернулись бы из облака при следующем запуске, а человек думал бы, что их нет.
 */
function WipeSheet({ onClose, onWiped }: { onClose: () => void; onWiped: () => void }) {
  const app = useApp();
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  const run = async () => {
    if (started.current) return; // двойное нажатие не запускает второе удаление
    started.current = true;
    setBusy(true);
    setErr("");
    const r = await wipeAccount({ store: app.store, sync: app.sync, cloud: app.cloud, device: app.mode === "telegram" ? device() : undefined, telegram: app.mode === "telegram" });
    if (r.ok) return onWiped();
    if (r.removed > 0)
      setErr(`Удаление прервано: в облаке удалено ключей ${r.removed} из ${r.total} (${r.message}). На этом устройстве всё сохранено и будет заново отправлено в облако. Другие устройства этого аккаунта перестанут отправлять свои записи и спросят, что с ними делать. Повторите удаление позже.`);
    else setErr(`Не удалено: ${r.message}.`);
    started.current = false;
    setBusy(false);
  };
  // Пока удаление идёт, лист не закрывается: закрытие не отменило бы уже начатую операцию.
  const close = () => {
    if (!busy) onClose();
  };
  return (
    <Sheet title="Удалить все записи?" onClose={close}>
      <p>Тренировки, программы, питание, вес, замеры и фото будут удалены на этом устройстве{app.mode === "telegram" ? " и в облаке Telegram" : ""}. Сохраните резервный файл, если записи могут понадобиться.</p>
      {app.mode === "telegram" && <p className="muted">Записи на других устройствах с этим аккаунтом физически останутся, пока их не удалить там. В облако они сами не вернутся: такое устройство остановит отправку и спросит, что делать с его копией. Если отправка с такого устройства запоздает, в облаке может остаться его устаревшая копия: приложение её не читает и не показывает, но физическое удаление таких поздних копий не гарантируется.</p>}
      <p className="muted">Записи прежней версии РОСТ не удаляются.</p>
      <FormError text={err} />
      <Button wide variant="danger" disabled={busy} onClick={() => void run()}>
        {busy ? "Удаляем… не закрывайте приложение" : "Удалить"}
      </Button>
      <Button wide variant="secondary" disabled={busy} onClick={close}>
        Отмена
      </Button>
    </Sheet>
  );
}
