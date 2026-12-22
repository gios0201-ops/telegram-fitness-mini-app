// Экран 1. Загрузка: знак и короткий статус. При ошибке чтения — объяснение и «Повторить»; профиль поверх не создаётся.
import type { ReactNode } from "react";
import { Logo } from "../shared/ui/icons";
import { Button } from "../shared/ui/kit";

export function Splash({ error, onRetry, title = "Не получилось открыть записи", note = "Мы ничего не меняли и не создавали новый профиль: сохранённое осталось как было.", children }: { error?: string; onRetry?: () => void; title?: string; note?: string; children?: ReactNode }) {
  return (
    <main className="splash" aria-busy={!error}>
      <div className="splash__mark">
        <Logo size={72} />
        <p className="wordmark">Рост</p>
      </div>
      {!error ? (
        <p className="splash__status" role="status">
          Загружаем ваши записи…
        </p>
      ) : (
        <div className="splash__error" role="alert">
          <h1>{title}</h1>
          <p>{error}</p>
          <p className="muted">{note}</p>
          <Button wide onClick={onRetry}>
            Повторить
          </Button>
          {children}
        </div>
      )}
    </main>
  );
}
