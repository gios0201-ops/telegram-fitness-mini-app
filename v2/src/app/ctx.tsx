// Контекст приложения: хранилище, режим (личный / демо), навигация, запись с честным статусом.
// save() возвращает текст ошибки или undefined; уведомление об успехе показывается только после подтверждённой записи на устройстве.
import { createContext, useContext, useMemo } from "react";
import type { CloudSync, SyncState } from "../data/sync";
import type { CloudApi } from "../shared/telegram/telegram";
import { useStoreVersion, type Change, type Store } from "../data/store";
import type { Collection, Data } from "../data/schema";
import { exInfo, type CustomEx, type ExInfo } from "../domain/workout";

export type Screen =
  | { k: "session"; id: string }
  | { k: "program"; id?: string; source?: "manual" | "guide" }
  | { k: "history"; id: string }
  | { k: "catalog"; pick?: Pick }
  | { k: "exercise"; exId: string; pick?: Pick }
  | { k: "custom-ex"; id?: string; pick?: Pick }
  | { k: "import" }
  | { k: "guide" }
  | { k: "data" }
  | { k: "migrate" }
  | { k: "food"; date?: string }
  | { k: "recipes" }
  | { k: "recipe"; id?: string }
  | { k: "shopping" }
  | { k: "mealplan" }
  | { k: "achievements" }
  | { k: "body" }
  | { k: "anatomy"; muscle?: string }
  | { k: "technique"; anim: string };

/** Куда добавить выбранное упражнение: в день программы (редактор) или в идущее занятие. */
export type Pick = { to: "program"; token: string } | { to: "session"; sessionId: string; replaceItem?: string };

export type Tab = "home" | "workouts" | "nutrition" | "progress" | "profile";

export type Ctx = {
  store: Store;
  demo: boolean;
  mode: "telegram" | "browser" | "demo";
  today: string;
  user: { name?: string; photo?: string };
  sync?: CloudSync;
  /** Метка аккаунта (локальная база и резерв); в демо — "demo". */
  account: string;
  /** Облако Telegram, если аккаунт подтверждён в этом запуске. */
  cloud?: CloudApi;
  syncState?: SyncState;
  /** undo — изменения для «Отменить» в сообщении об успехе (только после подтверждённой записи). */
  save: (changes: Change[], ok?: string, opts?: { undo?: Change[]; undoText?: string }) => Promise<string | undefined>;
  toast: (text: string, error?: boolean, action?: { label: string; run: () => void }) => void;
  go: (s: Screen) => void;
  back: () => void;
  replace: (s: Screen) => void;
  tab: (t: Tab) => void;
  /** Выбор упражнения для редактора программы: редактор регистрирует обработчик по токену. */
  picked: Map<string, (exIds: string[]) => void>;
  exitDemo: () => void;
  setDemoState?: (s: string) => void;
  /** Открыть аккаунт заново (после очистки локальной копии). */
  reopen: () => void;
};

export const AppContext = createContext<Ctx | null>(null);
export function useApp() {
  const c = useContext(AppContext);
  if (!c) throw new Error("AppContext");
  return c;
}

/** Подписка на данные: перерисовка при любом изменении хранилища. */
export function useList<C extends Collection>(c: C): (Data<C> & { id: string; at: number })[] {
  const { store } = useApp();
  const v = useStoreVersion(store);
  return useMemo(() => store.list(c), [store, c, v]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function useExInfo() {
  const custom = useList("exercise") as CustomEx[];
  return useMemo(() => {
    const map = new Map(custom.map((x) => [x.id, x]));
    return (exId: string): ExInfo | undefined => exInfo(exId, map);
  }, [custom]);
}
