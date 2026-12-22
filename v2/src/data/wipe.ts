// Удаление всех записей аккаунта (09.1).
// Порядок: закрыть приём новых записей и дождаться начатых → остановить синхронизацию и резерв на устройстве (дождавшись начатых)
// → [Telegram] сменить поколение облачной копии r2_gen (проверка чтением) → удалить страницы r2_* → удалить резерв r2b_*
// → уничтожить локальную базу и окончательно закрыть экземпляры. После этого ни таймер, ни запоздалый ответ не восстановят копию.
// Поколение меняется ДО удаления страниц: устройство, бывшее офлайн, увидит новое поколение и не вернёт удалённое молча,
// даже если удаление прервётся на середине. Ключи fit_v* и r2_acct не трогаются.
// Сбой посередине: на этом устройстве ничего не удалено, его копия заново ставится в очередь в новом поколении.
// 09.2: запись поколения различает три исхода, а не считает любой ответ сменой:
//  • подтверждено чтением наше значение → смена состоялась (в том числе при таймауте после фактической записи);
//  • прочитано прежнее значение → отказ до изменения: облако и синхронизация остаются как были, поколение не меняется;
//  • прочитано чужое значение → удаление на другом устройстве: здесь ничего не удаляется и чужое поколение само не принимается;
//  • прочитать не удалось → результат неизвестен: ничего не удаляется, очередь сохраняется и уходит только после сверки
//    (CloudSync.markPendingGeneration). Поздние копии других устройств остаются в прежнем пространстве ключей: новое
//    поколение их не читает, но физическое стирание таких копий не обещается.
import type { CloudApi, DeviceApi } from "../shared/telegram/telegram";
import { deviceBackupKeys, suspendDevice, unbindDevice } from "./device";
import type { Store } from "./store";
import { GEN_KEY, type CloudSync } from "./sync";
import { TimeoutError } from "../shared/telegram/telegram";

const FOREIGN = "Записи этого аккаунта уже удалены на другом устройстве — здесь ничего не удалено. Выберите в «Данные и резерв», что делать с записями этого устройства";

export type WipeResult = { ok: true } | { ok: false; removed: number; total: number; message: string };

export const newGeneration = () => [...crypto.getRandomValues(new Uint32Array(2))].map((x) => x.toString(36)).join("").slice(0, 12);

export async function wipeAccount(d: { store: Store; sync?: CloudSync; cloud?: CloudApi; device?: DeviceApi; telegram: boolean; cloudToo?: boolean }): Promise<WipeResult> {
  const cloudToo = d.cloudToo ?? true;
  const resumeStore = await d.store.suspendWrites("Идёт удаление всех записей — новые записи не сохраняются.");
  await d.sync?.suspend();
  const resumeDevice = await suspendDevice();
  let removed = 0;
  let total = 0;
  let gen: string | undefined;
  /** Новое поколение подтверждено чтением: облако уже в нём. */
  let moved = false;
  try {
    if (d.telegram && cloudToo) {
      if (!d.cloud) throw new Error("облако Telegram недоступно в этом запуске — удаление отложено, ничего не удалено");
      const cloud = d.cloud;
      // Отсутствующий ключ Telegram возвращает пустой строкой — это поколение «0».
      const read = async () => (await cloud.getItems([GEN_KEY]))[GEN_KEY] || "0";
      // Прежнее поколение — то, в котором работает это устройство (или прочитанное сейчас, если оно ещё не синхронизировалось).
      const current = await read();
      const prev = d.sync?.generation ?? current;
      // Облако уже в чужом поколении (удаление на другом устройстве): новое поколение поверх него не пишется —
      // иначе удалились бы записи, сделанные там после удаления.
      if (current !== prev) throw new Error(FOREIGN);
      gen = newGeneration();
      let writeError: unknown;
      try {
        await cloud.setItem(GEN_KEY, gen);
      } catch (e) {
        writeError = e;
      }
      // Сверка маркера — до любых удалений.
      let seen: string | undefined;
      try {
        seen = await read();
      } catch {
        seen = undefined;
      }
      if (seen === gen) moved = true;
      else if (seen === undefined) {
        await d.sync?.markPendingGeneration(gen, prev);
        throw new Error(
          writeError instanceof TimeoutError || !writeError
            ? "Telegram не ответил, и неизвестно, началось ли удаление. Ничего не удалено; записи останутся в очереди и уйдут после сверки с облаком"
            : "Telegram отказал в записи, а проверить облако не удалось. Ничего не удалено; синхронизация продолжится после сверки с облаком",
        );
      } else if (seen === prev) throw new Error(`Telegram отказал в начале удаления${writeError ? ` (${(writeError as Error).message})` : ""} — ничего не удалено, синхронизация продолжается`);
      else throw new Error(FOREIGN);
      const keys = (await d.cloud.getKeys()).filter((k) => k.startsWith("r2_") && k !== "r2_acct" && k !== GEN_KEY);
      total = keys.length;
      for (const k of keys) {
        await d.cloud.removeItem(k);
        removed++;
      }
      const left = (await d.cloud.getKeys()).filter((k) => k.startsWith("r2_") && k !== "r2_acct" && k !== GEN_KEY);
      if (left.length) throw new Error(`в облаке осталось ключей: ${left.length}. Повторите`);
    }
    if (d.device) {
      for (const k of deviceBackupKeys()) await d.device.removeItem(k);
      if (await d.device.getItem("r2b_idx")) throw new Error("резерв на устройстве не удалился");
    }
    await d.store.db.destroy();
    d.store.close();
    await d.sync?.dispose();
    unbindDevice();
    return { ok: true };
  } catch (e) {
    const message = (e as Error).message;
    if (moved && gen && d.sync) {
      // Облако уже в новом поколении: это устройство переходит в него и заново отправляет свою копию.
      await d.sync.adoptGeneration(gen).catch(() => undefined);
      await d.store.requeueOwn().catch(() => undefined);
    }
    resumeStore();
    d.sync?.resume();
    resumeDevice();
    d.sync?.schedule(0);
    return { ok: false, removed, total, message };
  }
}
