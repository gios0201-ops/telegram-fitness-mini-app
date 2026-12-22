// Эмулятор Telegram CloudStorage для тестов: лимиты Bot API (1024 ключа, значение ≤ 4096, ключ ≤ 128 [A-Za-z0-9_-]),
// сбои по запросу: таймаут после фактической записи, отказ записи.
import { PlatformError, TimeoutError, type CloudApi } from "../../src/shared/telegram/telegram";

export class CloudEmu {
  map = new Map<string, string>();
  writes: string[] = [];
  reads = 0;
  /** Следующие N записей выполняются, но ответ не приходит (таймаут). */
  timeoutAfterWrite = 0;
  failWrites = false;

  api(): CloudApi {
    return {
      getKeys: async () => [...this.map.keys()],
      getItems: async (keys) => {
        this.reads++;
        return Object.fromEntries(keys.filter((k) => this.map.has(k)).map((k) => [k, this.map.get(k)!]));
      },
      setItem: async (k, v) => {
        if (this.failWrites) throw new PlatformError("STORAGE_FAILED");
        if (!/^[A-Za-z0-9_-]{1,128}$/.test(k)) throw new PlatformError("KEY_INVALID");
        if (v.length > 4096) throw new PlatformError("VALUE_TOO_LONG");
        if (!this.map.has(k) && this.map.size >= 1024) throw new PlatformError("KEYS_TOO_MUCH");
        this.map.set(k, v);
        this.writes.push(k);
        if (this.timeoutAfterWrite > 0) {
          this.timeoutAfterWrite--;
          throw new TimeoutError();
        }
      },
      removeItem: async (k) => {
        this.map.delete(k);
      },
    };
  }
}
