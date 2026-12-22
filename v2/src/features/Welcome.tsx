// Экран 2. Приветствие.
import { useState } from "react";
import { Icon, Logo } from "../shared/ui/icons";
import { Button, Sheet } from "../shared/ui/kit";

export function Welcome({ onStart, onDemo, legacy }: { onStart: () => void; onDemo: () => void; legacy?: () => void }) {
  const [privacy, setPrivacy] = useState(false);
  return (
    <main className="welcome">
      <div className="welcome__brand">
        <Logo size={36} />
        <span className="wordmark wordmark--sm">Рост</span>
      </div>
      <Lanes />
      <div className="welcome__copy">
        <h1>Планируйте занятия и записывайте результаты после каждой тренировки</h1>
        <p>Свой план, свои упражнения, вес и питание — в одном месте и бесплатно.</p>
      </div>
      <div className="welcome__actions">
        <Button wide onClick={onStart}>
          Начать
        </Button>
        {legacy && (
          <Button wide variant="secondary" icon="import" onClick={legacy}>
            Перенести записи из прежней версии
          </Button>
        )}
        <Button wide variant="secondary" onClick={onDemo}>
          Посмотреть демо
        </Button>
        <button type="button" className="link" onClick={() => setPrivacy(true)}>
          <Icon name="lock" size={18} /> Где хранятся записи
        </button>
      </div>
      {privacy && <PrivacySheet onClose={() => setPrivacy(false)} />}
    </main>
  );
}

export function PrivacySheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="Где хранятся записи" onClose={onClose}>
      <ul className="facts">
        <li>
          <Icon name="lock" /> Записи сохраняются на этом устройстве сразу после подтверждения. Своего сервера у РОСТ нет.
        </li>
        <li>
          <Icon name="calendar" /> В Telegram копия синхронизируется через облачное хранилище Telegram — оно привязано к вашему аккаунту и этому боту. В обычном браузере синхронизации нет.
        </li>
        <li>
          <Icon name="shield" /> Фото прогресса остаются только на устройстве и не попадают ни в облако, ни в резервный файл.
        </li>
        <li>
          <Icon name="user" /> Телефон, почта и пароль не нужны. Имя можно не указывать.
        </li>
        <li>
          <Icon name="trash" /> Скачать резервный файл и удалить записи можно в профиле.
        </li>
      </ul>
    </Sheet>
  );
}

/** Фирменная графика: вираж беговой дорожки — те же три линии, что в знаке, с отметками старта. */
function Lanes() {
  return (
    <div className="lanes" aria-hidden="true">
      <svg viewBox="0 0 320 200" className="lanes__svg" preserveAspectRatio="xMidYMid meet">
        <g fill="none" strokeLinecap="round">
          <path d="M-10 182 H120 A86 86 0 0 0 206 96 V-10" className="lanes__line" />
          <path d="M-10 150 H120 A54 54 0 0 0 174 96 V-10" className="lanes__line" />
          <path d="M-10 118 H120 A22 22 0 0 0 142 96 V-10" className="lanes__line" />
        </g>
        <g className="lanes__marks" strokeLinecap="round">
          <path d="M40 182 h28" />
          <path d="M62 150 h28" />
          <path d="M84 118 h28" />
        </g>
      </svg>
    </div>
  );
}
