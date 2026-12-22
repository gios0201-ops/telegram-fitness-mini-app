// Выбор аккаунта и локальной базы.
// Telegram: аккаунт подтверждается облаком Telegram (ключ r2_acct — случайная метка, CloudStorage изолирован Telegram по пользователю).
//   Локальная база — своя для каждой метки, поэтому другой аккаунт на том же устройстве не видит чужих записей.
//   Облако не ответило → аккаунт не определён: личный профиль НЕ открывается автоматически.
// Браузер (вне Telegram): одна локальная база «browser», без облака.
// Демо: только память, ни одной записи на диск.
import { capabilities, cloud, telegram, type CloudApi } from "../shared/telegram/telegram";
import { IdbDb } from "./db";
import { Store } from "./store";

const TOKEN_RE = /^[a-z0-9]{10,24}$/;
const hintKey = (h: string) => `rost-v2:hint:${h}`;

export type Opened =
  | { kind: "ready"; store: Store; mode: "telegram" | "browser"; cloud?: CloudApi; account: string }
  | { kind: "unconfirmed"; message: string; offline?: string }
  | { kind: "error"; message: string };

export const dbName = (account: string) => `rost-v2-${account}`;

function newToken() {
  const a = crypto.getRandomValues(new Uint32Array(3));
  return [...a].map((x) => x.toString(36)).join("").slice(0, 16).padEnd(12, "0");
}

export async function openAccount(): Promise<Opened> {
  const caps = capabilities();
  if (!caps.telegram) {
    try {
      return { kind: "ready", store: await Store.open(await IdbDb.open(dbName("browser"))), mode: "browser", account: "browser" };
    } catch (e) {
      return { kind: "error", message: (e as Error).message };
    }
  }
  const api = cloud();
  if (!api) return { kind: "error", message: "Эта версия Telegram не поддерживает облачное хранилище (нужна 6.9+). Обновите Telegram — ничего не изменено." };
  const hint = await telegram.userHint();
  let token: string;
  try {
    const got = (await api.getItems(["r2_acct"]))["r2_acct"];
    if (got && TOKEN_RE.test(got)) token = got;
    else if (got) return { kind: "error", message: "Метка аккаунта в облаке повреждена. Записи не изменены — сохраните резервный файл и обратитесь к разработчику." };
    else {
      const keys = await api.getKeys();
      if (keys.some((k) => k.startsWith("r2_") && k !== "r2_acct"))
        return { kind: "error", message: "В облаке есть записи РОСТ 2.0 без метки аккаунта. Ничего не создано и не перезаписано." };
      token = newToken();
      await api.setItem("r2_acct", token);
      if ((await api.getItems(["r2_acct"]))["r2_acct"] !== token) return { kind: "unconfirmed", message: "Telegram не подтвердил создание аккаунта. Повторите." };
    }
  } catch (e) {
    const offline = hint ? localStorage.getItem(hintKey(hint)) ?? undefined : undefined;
    return { kind: "unconfirmed", message: (e as Error).message, offline: offline && TOKEN_RE.test(offline) ? offline : undefined };
  }
  if (hint) localStorage.setItem(hintKey(hint), token);
  try {
    return { kind: "ready", store: await Store.open(await IdbDb.open(dbName(token))), mode: "telegram", cloud: api, account: token };
  } catch (e) {
    return { kind: "error", message: (e as Error).message };
  }
}

/** Явный выбор человека: работать с копией на этом устройстве, пока Telegram недоступен. Облако не используется до перезапуска. */
export async function openOffline(token: string): Promise<Opened> {
  try {
    return { kind: "ready", store: await Store.open(await IdbDb.open(dbName(token))), mode: "telegram", account: token };
  } catch (e) {
    return { kind: "error", message: (e as Error).message };
  }
}
