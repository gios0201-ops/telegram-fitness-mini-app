// Резервный файл РОСТ 2.0.
// Формат: {"format":"rost-v2-backup","v":1,…,"sha256":…,"entities":[…]}. Фото в файл НЕ входят (только отметки о них).
// Восстановление: проверка формата, версии и контрольной суммы → предпросмотр → подтверждение →
//   «объединить» (ничего не удаляет, берёт более новые версии) или «заменить» (перед заменой — снимок текущих данных).
// 09.1: отметки удаления из файла при объединении НЕ применяются по умолчанию — это спорные изменения, они показываются
//   в предпросмотре отдельно и выполняются только по явному выбору, после снимка текущих данных. Если записи изменились
//   после предпросмотра, применение отказывает без изменений (сопоставление ревизий внутри той же очереди записи).
import { collectionNames, parseEntity, SCHEMA_VERSION, type Collection, type Entity } from "./schema";
import type { Change, Store } from "./store";

export const BACKUP_FORMAT = "rost-v2-backup";
export const BACKUP_VERSION = 1;

export const collectionTitles: Record<Collection, string> = {
  profile: "Профиль",
  program: "Программы",
  exercise: "Свои упражнения",
  session: "Занятия",
  set: "Подходы",
  food: "Записи питания",
  cfood: "Свои продукты",
  fav: "Избранное",
  recipe: "Рецепты",
  mealplan: "План питания",
  shop: "Список покупок",
  water: "Вода",
  weight: "Вес",
  measure: "Замеры",
  photo: "Фото (только отметки)",
  draft: "Черновики",
};

type BackupFile = { format: string; v: number; schema: number; exportedAt: string; app: string; account: string; counts: Record<string, number>; sha256: string; photosIncluded: false; entities: Entity[] };

async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export async function accountTag(account: string) {
  return (await sha256(`rost-v2-account:${account}`)).slice(0, 16);
}

export async function makeBackup(store: Store, account: string, appVersion = "2.0.0"): Promise<{ text: string; name: string; counts: Record<string, number> }> {
  const entities = store.all((e) => e.c !== "draft").sort((a, b) => (a.c + a.id).localeCompare(b.c + b.id));
  const counts: Record<string, number> = {};
  for (const e of entities) if (!e.del) counts[e.c] = (counts[e.c] ?? 0) + 1;
  const body = JSON.stringify(entities);
  const file: BackupFile = { format: BACKUP_FORMAT, v: BACKUP_VERSION, schema: SCHEMA_VERSION, exportedAt: new Date().toISOString(), app: appVersion, account: await accountTag(account), counts, sha256: await sha256(body), photosIncluded: false, entities };
  const d = new Date();
  const name = `rost-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.json`;
  return { text: JSON.stringify(file), name, counts };
}

/** deleted — спорные удаления: в файле запись удалена позже, а на устройстве она есть. localRevs — ревизии на момент предпросмотра. */
export type Preview = { file: BackupFile; added: number; updated: number; same: number; localNewer: number; deleted: number; byCollection: [string, number][]; otherAccount: boolean; exportedAt: string; localRevs: Map<string, number> };

/** Проверка файла и предпросмотр. Ничего не записывает. */
export async function readBackup(text: string, store: Store, account: string): Promise<{ ok: true; preview: Preview } | { ok: false; error: string }> {
  let file: BackupFile;
  try {
    file = JSON.parse(text);
  } catch {
    return { ok: false, error: "Это не файл резервной копии РОСТ: не удалось прочитать JSON." };
  }
  if (!file || file.format !== BACKUP_FORMAT) return { ok: false, error: "Это не файл резервной копии РОСТ 2.0." };
  if (typeof file.v !== "number" || file.v > BACKUP_VERSION || (file.schema ?? 1) > SCHEMA_VERSION) return { ok: false, error: "Файл создан более новой версией РОСТ. Обновите приложение — ничего не изменено." };
  if (!Array.isArray(file.entities)) return { ok: false, error: "Файл повреждён: нет записей." };
  if ((await sha256(JSON.stringify(file.entities))) !== file.sha256) return { ok: false, error: "Контрольная сумма не совпадает: файл изменён или повреждён. Ничего не изменено." };
  const entities: Entity[] = [];
  try {
    for (const e of file.entities) entities.push(parseEntity(e));
  } catch (e) {
    return { ok: false, error: `Файл содержит повреждённую запись: ${(e as Error).message}` };
  }
  let added = 0, updated = 0, same = 0, localNewer = 0, deleted = 0;
  const by = new Map<string, number>();
  const localRevs = new Map<string, number>();
  for (const e of entities) {
    localRevs.set(`${e.c}/${e.id}`, store.entity(e.c, e.id)?.rev ?? 0);
    if (!e.del) by.set(e.c, (by.get(e.c) ?? 0) + 1);
    const cur = store.entity(e.c, e.id);
    if (!cur) e.del ? same++ : added++;
    else if (JSON.stringify(cur.d) === JSON.stringify(e.d) && !!cur.del === !!e.del) same++;
    else if (e.rev > cur.rev || (e.rev === cur.rev && e.at > cur.at)) e.del ? (cur.del ? same++ : deleted++) : updated++;
    else localNewer++;
  }
  return {
    ok: true,
    preview: {
      file: { ...file, entities },
      added,
      updated,
      same,
      localNewer,
      deleted,
      byCollection: collectionNames.filter((c) => by.has(c)).map((c) => [collectionTitles[c], by.get(c)!]),
      otherAccount: file.account !== (await accountTag(account)),
      exportedAt: file.exportedAt,
      localRevs,
    },
  };
}

/**
 * Применение. merge — добавляет недостающее и обновляет более старое, локальные записи не удаляет;
 *   withDeletions — явный выбор человека применить и спорные удаления из файла (перед этим — снимок).
 * replace — сначала сохраняет снимок текущих данных (meta "snapshot"), затем приводит данные к файлу.
 * Ревизии только растут (каждая запись — новая ревизия поверх текущей), поэтому восстановленное не «старше» облака.
 */
export async function applyBackup(store: Store, p: Preview, mode: "merge" | "replace", account: string, opts: { withDeletions?: boolean } = {}) {
  const changes: Change[] = [];
  const inFile = new Set(p.file.entities.map((e) => `${e.c}/${e.id}`));
  const deleting = mode === "replace" || !!opts.withDeletions;
  const expectRevs = new Map(p.localRevs);
  if (deleting) {
    const snap = await makeBackup(store, account);
    await store.db.setMeta("snapshot", { at: Date.now(), text: snap.text });
  }
  if (mode === "replace") {
    for (const e of store.all((x) => !x.del && x.c !== "photo" && x.c !== "draft"))
      if (!inFile.has(`${e.c}/${e.id}`)) {
        changes.push({ c: e.c, id: e.id, d: null } as Change);
        expectRevs.set(`${e.c}/${e.id}`, e.rev);
      }
  }
  for (const e of p.file.entities) {
    if (e.c === "draft") continue;
    const cur = store.entity(e.c, e.id);
    const newer = !cur || e.rev > cur.rev || (e.rev === cur.rev && e.at > cur.at);
    if (mode === "merge" && !newer) continue;
    if (e.del) {
      if (cur && !cur.del && deleting) changes.push({ c: e.c, id: e.id, d: null } as Change);
    } else changes.push({ c: e.c, id: e.id, d: e.d } as Change);
  }
  return store.commit(changes, { expectRevs });
}

export async function lastSnapshot(store: Store) {
  return store.db.getMeta<{ at: number; text: string }>("snapshot");
}

/** Отдаёт файл пользователю: скачивание (браузер, Telegram Desktop). Возвращает false, если браузер не дал скачать. */
export function downloadText(text: string, name: string) {
  try {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return true;
  } catch {
    return false;
  }
}
