// Адаптер Telegram Mini Apps для РОСТ 2.0.
// - Функции платформы — только через capabilities() (наличие метода + версия), для каждой есть запасное поведение.
// - initDataUnsafe — только оформление (имя, фото). Доступ к данным не строится на ID из URL:
//   облачные данные изолирует сам Telegram (CloudStorage привязан к пользователю и боту).
// - SDK загружается лениво и только если страница открыта из Telegram (в адресе есть tgWebAppData).

type Cb<T> = (error: string | null, value?: T) => void;
type CloudStorageApi = {
  getKeys(cb: Cb<string[]>): void;
  getItems(keys: string[], cb: Cb<Record<string, string>>): void;
  setItem(key: string, value: string, cb: Cb<boolean>): void;
  removeItem(key: string, cb: Cb<boolean>): void;
};
type DeviceStorageApi = {
  getItem(key: string, cb: Cb<string | null>): void;
  setItem(key: string, value: string, cb: Cb<boolean>): void;
  removeItem(key: string, cb: Cb<boolean>): void;
};
type Inset = { top: number; bottom: number; left: number; right: number };
export type WebApp = {
  initData?: string;
  initDataUnsafe?: { user?: { id?: number; first_name?: string; photo_url?: string } };
  version?: string;
  platform?: string;
  colorScheme?: "light" | "dark";
  themeParams?: Record<string, string | undefined>;
  isVersionAtLeast?: (v: string) => boolean;
  ready?: () => void;
  expand?: () => void;
  onEvent?: (e: string, f: () => void) => void;
  offEvent?: (e: string, f: () => void) => void;
  BackButton?: { show(): void; hide(): void; onClick(f: () => void): void; offClick(f: () => void): void };
  HapticFeedback?: { notificationOccurred(t: "success" | "error" | "warning"): void; selectionChanged(): void };
  CloudStorage?: CloudStorageApi;
  DeviceStorage?: DeviceStorageApi;
  safeAreaInset?: Inset;
  contentSafeAreaInset?: Inset;
  showConfirm?: (msg: string, cb: (ok: boolean) => void) => void;
};

const w = () => (globalThis as unknown as { Telegram?: { WebApp?: WebApp } }).Telegram?.WebApp;
const fromTelegramUrl = () => typeof location !== "undefined" && /tgWebAppData=/.test(location.hash + location.search);

/** Подключает SDK Telegram, только если приложение открыто из Telegram. В браузере ничего не загружается. */
export async function loadTelegram(): Promise<WebApp | undefined> {
  if (!w() && fromTelegramUrl()) {
    try {
      await import("@twa-dev/sdk");
    } catch {
      /* SDK недоступен: работаем как в браузере */
    }
  }
  return app();
}

/** WebApp, только если это действительно Telegram (есть initData или известная платформа). */
export function app(): WebApp | undefined {
  const a = w();
  if (!a) return undefined;
  return a.initData || (a.platform && a.platform !== "unknown") ? a : undefined;
}

const ver = (v: string) => {
  try {
    return !!app()?.isVersionAtLeast?.(v);
  } catch {
    return false;
  }
};

export type Capabilities = {
  telegram: boolean;
  cloudStorage: boolean;
  deviceStorage: boolean;
  backButton: boolean;
  haptics: boolean;
  safeArea: boolean;
  confirm: boolean;
};
export function capabilities(): Capabilities {
  const a = app();
  return {
    telegram: !!a,
    cloudStorage: !!a?.CloudStorage && ver("6.9"),
    deviceStorage: !!a?.DeviceStorage && ver("9.0"),
    backButton: !!a?.BackButton && ver("6.1"),
    haptics: !!a?.HapticFeedback && ver("6.1"),
    safeArea: !!a?.safeAreaInset && ver("8.0"),
    confirm: !!a?.showConfirm && ver("6.2"),
  };
}

export class TimeoutError extends Error {
  constructor() {
    super("Telegram не ответил вовремя. Результат записи неизвестен — будет проверен при следующей попытке.");
  }
}
export class PlatformError extends Error {}

function call<T>(run: (cb: Cb<T>) => void, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new TimeoutError()), ms);
    try {
      run((err, val) => {
        clearTimeout(t);
        if (err) reject(new PlatformError(String(err)));
        else resolve(val as T);
      });
    } catch (e) {
      clearTimeout(t);
      reject(new PlatformError((e as Error).message));
    }
  });
}

/** Облачное хранилище с промисами и таймаутом. Таймаут ≠ ошибка: результат проверяется повторным чтением. */
export type CloudApi = {
  getKeys(): Promise<string[]>;
  getItems(keys: string[]): Promise<Record<string, string>>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};
export function cloudFrom(api: CloudStorageApi, ms = 8000): CloudApi {
  return {
    getKeys: () => call<string[]>((cb) => api.getKeys(cb), ms),
    getItems: async (keys) => {
      const out: Record<string, string> = {};
      for (let i = 0; i < keys.length; i += 50) Object.assign(out, await call<Record<string, string>>((cb) => api.getItems(keys.slice(i, i + 50), cb), ms));
      return out;
    },
    setItem: async (k, v) => {
      if (!(await call<boolean>((cb) => api.setItem(k, v, cb), ms))) throw new PlatformError("Telegram не подтвердил запись.");
    },
    removeItem: async (k) => {
      await call<boolean>((cb) => api.removeItem(k, cb), ms);
    },
  };
}
export function cloud(): CloudApi | undefined {
  const a = app();
  return capabilities().cloudStorage && a?.CloudStorage ? cloudFrom(a.CloudStorage) : undefined;
}

export type DeviceApi = { getItem(k: string): Promise<string | null>; setItem(k: string, v: string): Promise<void>; removeItem(k: string): Promise<void> };
export function device(): DeviceApi | undefined {
  const a = app();
  const d = a?.DeviceStorage;
  if (!capabilities().deviceStorage || !d) return undefined;
  return {
    getItem: (k) => call<string | null>((cb) => d.getItem(k, cb), 8000).then((v) => v ?? null),
    setItem: async (k, v) => {
      if (!(await call<boolean>((cb) => d.setItem(k, v, cb), 8000))) throw new PlatformError("DeviceStorage не подтвердил запись.");
    },
    removeItem: async (k) => {
      await call<boolean>((cb) => d.removeItem(k, cb), 8000);
    },
  };
}

export const telegram = {
  user(): { name?: string; photo?: string } {
    const u = app()?.initDataUnsafe?.user;
    return { name: u?.first_name?.trim() || undefined, photo: u?.photo_url };
  },
  /** Подсказка (не доступ!) для выбора локальной копии при недоступном облаке. Хеш, сам ID не хранится. */
  async userHint(): Promise<string | undefined> {
    const id = app()?.initDataUnsafe?.user?.id;
    if (!id) return undefined;
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`rost-v2:${id}`));
    return [...new Uint8Array(buf).slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
  },
  colorScheme: (): "light" | "dark" | undefined => app()?.colorScheme,
  ready() {
    try {
      app()?.ready?.();
      app()?.expand?.();
    } catch {
      /* необязательно */
    }
  },
  haptic(kind: "success" | "error") {
    if (!capabilities().haptics) return;
    try {
      app()?.HapticFeedback?.notificationOccurred(kind);
    } catch {
      /* вибрация необязательна */
    }
  },
  /**
   * Системная «Назад». Обработчики образуют стек: срабатывает только верхний (лист поверх экрана, экран поверх вкладки).
   * В браузере кнопки нет — есть кнопки на экране и Escape.
   */
  back(handler: () => void) {
    backStack.push(handler);
    syncBack();
    return () => {
      const i = backStack.lastIndexOf(handler);
      if (i >= 0) backStack.splice(i, 1);
      syncBack();
    };
  },
  onTheme(fn: () => void) {
    const a = app();
    a?.onEvent?.("themeChanged", fn);
    return () => a?.offEvent?.("themeChanged", fn);
  },
  /** Безопасные отступы Telegram → CSS-переменные (запасной вариант — env(safe-area-inset-*)). */
  watchSafeArea() {
    const a = app();
    if (!a || !capabilities().safeArea) return () => {};
    const apply = () => {
      const s = a.safeAreaInset, c = a.contentSafeAreaInset;
      const root = document.documentElement.style;
      for (const side of ["top", "bottom", "left", "right"] as const) root.setProperty(`--tg-safe-area-inset-${side}`, `${(s?.[side] ?? 0) + (c?.[side] ?? 0)}px`);
    };
    apply();
    a.onEvent?.("safeAreaChanged", apply);
    a.onEvent?.("contentSafeAreaChanged", apply);
    return () => {
      a.offEvent?.("safeAreaChanged", apply);
      a.offEvent?.("contentSafeAreaChanged", apply);
    };
  },
};

const backStack: (() => void)[] = [];
let backBound: (() => void) | undefined;
function syncBack() {
  const b = capabilities().backButton ? app()?.BackButton : undefined;
  if (!b) return;
  if (!backBound) {
    backBound = () => backStack.at(-1)?.();
    b.onClick(backBound);
  }
  if (backStack.length) b.show();
  else b.hide();
}
