// Резервная копия в Telegram DeviceStorage (Bot API 9.0+, до 5 МБ на пользователя и бота).
// Пишется по доступности и ёмкости: две ячейки (a/b) — индекс переключается только после полной записи новой копии,
// поэтому сбой посередине не портит предыдущую копию. Фото не входят.
import { capabilities, device } from "../shared/telegram/telegram";
import { makeBackup } from "./backup";
import type { Store } from "./store";

const CHUNK = 200_000;
/** Консервативный предел: 5 МБ в UTF-16 ≈ 2,5 млн символов; оставляем запас на служебные ключи. */
export const DEVICE_LIMIT_CHARS = 2_300_000;

export type DeviceState = { status: "off" | "ok" | "saving" | "error" | "too-large"; at?: number; chars?: number; message?: string };
let state: DeviceState = { status: capabilities().deviceStorage ? "ok" : "off" };
const listeners = new Set<() => void>();
const set = (s: DeviceState) => ((state = s), listeners.forEach((l) => l()));
export const deviceState = () => state;
export const onDeviceState = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));

// Резерв привязан к конкретному экземпляру хранилища (аккаунт в этом запуске). Счётчик поколений отменяет всё отложенное:
// после удаления всех записей или смены аккаунта ни старый таймер, ни запоздавшая запись не восстановят прежнюю копию
// и не изменят статус нового аккаунта.
let timer: ReturnType<typeof setTimeout> | undefined;
let bound: { store: Store; account: string } | undefined;
let gen = 0;
let suspended = false;
let inflight: Promise<void> | undefined;
class Cancelled extends Error {}

/** Новый аккаунт (или тот же после удаления): прежние отложенные копии отменяются. */
export function bindDevice(store: Store, account: string) {
  gen++;
  clearTimeout(timer);
  bound = { store, account };
  suspended = false;
  const my = gen;
  set({ status: capabilities().deviceStorage ? "ok" : "off" });
  const api = device();
  if (api)
    void api
      .getItem("r2b_idx")
      .then((v) => {
        const idx = JSON.parse(v ?? "null") as { at?: number; chars?: number } | null;
        if (my === gen && idx?.at && state.status === "ok" && !state.at) set({ status: "ok", at: idx.at, chars: idx.chars });
      })
      .catch(() => undefined);
}
/** Отвязать (демо, удаление, смена аккаунта): всё отложенное и запоздавшее становится недействительным. */
export function unbindDevice() {
  gen++;
  clearTimeout(timer);
  bound = undefined;
  suspended = true;
}
/** Остановить новые копии и дождаться уже начатой. Возвращает функцию возобновления. */
export async function suspendDevice() {
  suspended = true;
  gen++;
  clearTimeout(timer);
  await inflight?.catch(() => undefined);
  const b = bound;
  return () => {
    if (bound === b && b && !b.store.closed) suspended = false;
  };
}
export function scheduleDeviceBackup(store: Store, ms = 8000) {
  if (!capabilities().deviceStorage || suspended || !bound || bound.store !== store || store.closed) return;
  clearTimeout(timer);
  const my = gen;
  timer = setTimeout(() => {
    if (my === gen) void writeDeviceBackup(store);
  }, ms);
}

export async function writeDeviceBackup(store: Store) {
  const api = device();
  if (!api) return set({ status: "off" });
  if (suspended || !bound || bound.store !== store || store.closed) return;
  const my = gen;
  const account = bound.account;
  const live = () => {
    if (my !== gen || store.closed) throw new Cancelled();
  };
  const run = (async () => {
    set({ ...state, status: "saving" });
    try {
      const { text } = await makeBackup(store, account);
      live();
      if (text.length > DEVICE_LIMIT_CHARS) return set({ status: "too-large", chars: text.length, message: "Записей больше, чем вмещает резерв на устройстве. Сохраните резервный файл." });
      const idx = JSON.parse((await api.getItem("r2b_idx")) ?? "null") as { slot: "a" | "b"; n: number } | null;
      const slot = idx?.slot === "a" ? "b" : "a";
      const n = Math.ceil(text.length / CHUNK);
      for (let i = 0; i < n; i++) {
        live();
        await api.setItem(`r2b_${slot}_${i}`, text.slice(i * CHUNK, (i + 1) * CHUNK));
      }
      // Проверка чтением перед переключением индекса.
      let back = "";
      for (let i = 0; i < n; i++) back += (await api.getItem(`r2b_${slot}_${i}`)) ?? "";
      if (back !== text) throw new Error("копия не совпала при проверке");
      live();
      await api.setItem("r2b_idx", JSON.stringify({ slot, n, at: Date.now(), chars: text.length }));
      live();
      set({ status: "ok", at: Date.now(), chars: text.length });
    } catch (e) {
      if (e instanceof Cancelled) return;
      if (my === gen) set({ status: "error", message: `Резерв на устройстве не обновлён: ${(e as Error).message}` });
    }
  })();
  inflight = run;
  await run;
}

/** Ключи резерва на устройстве (для удаления всех записей). */
export const deviceBackupKeys = () => ["r2b_idx", ...Array.from({ length: Math.ceil(DEVICE_LIMIT_CHARS / CHUNK) + 1 }, (_, i) => [`r2b_a_${i}`, `r2b_b_${i}`]).flat()];

export async function readDeviceBackup(): Promise<{ text: string; at: number } | undefined> {
  const api = device();
  if (!api) return undefined;
  const idx = JSON.parse((await api.getItem("r2b_idx")) ?? "null") as { slot: string; n: number; at: number } | null;
  if (!idx) return undefined;
  let text = "";
  for (let i = 0; i < idx.n; i++) text += (await api.getItem(`r2b_${idx.slot}_${i}`)) ?? "";
  return { text, at: idx.at };
}
