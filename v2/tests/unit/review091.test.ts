// Ревью 09.1: дополнительные проверки внешнего ревьюера (воспроизведены на 17843cf5ab37 — все падали).
// Перенесены без ослабления; расширения — в отдельных тестах ниже по файлу.
import { it, expect } from "vitest";
import { Store, type Change } from "../../src/data/store";
import { MemoryDb } from "../../src/data/db";
import { CloudSync } from "../../src/data/sync";
import { applyBackup, makeBackup, readBackup } from "../../src/data/backup";
import { CloudEmu } from "./cloud-emu";

const row = (kg = 80): Change => ({ c: "set", id: "s1",
  d: { sid: "w1", item: "i1", exId: "c-bench", date: "2026-12-10", n: 1, kg, reps: 8 } });
async function client(cloud: CloudEmu) {
  const db = new MemoryDb();
  const store = await Store.open(db);
  const sync = new CloudSync(store, cloud.api());
  await sync.init();
  return { db, store, sync, pull: () => sync.run({ pull: true }) };
}
it("new client gets latest revision in either order", async () => {
  const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
  await a.store.commit([row()]); await a.sync.run(); await b.pull();
  await b.store.commit([row(90)]); await b.sync.run();
  for (let i=0; i<2; i++) {
    const c = await client(cloud); await c.pull(); await c.pull();
    expect(c.store.get("set", "s1")?.kg).toBe(90);
    cloud.map = new Map([...cloud.map].reverse());
  }
});
it("concurrent edits are visible to a fresh client", async () => {
  const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
  await a.store.commit([row()]); await a.sync.run(); await b.pull();
  await a.store.commit([row(85)]); await b.store.commit([row(90)]);
  await a.sync.run(); await b.sync.run();
  const c = await client(cloud); await c.pull();
  expect(c.store.conflicts).toHaveLength(1);
});
it("retry after failed local write in the same instance", async () => {
  const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
  await a.store.commit([row()]); await a.sync.run();
  b.db.failWrites = true; await b.pull(); b.db.failWrites = false; await b.pull();
  expect(b.store.get("set", "s1")?.kg).toBe(80);
});
it("large program cannot block an unrelated set", async () => {
  const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
  const days = Array.from({length:6}, (_,i) => ({
    id:"day"+i, title:"День "+i, weekdays:[i],
    items:Array.from({length:8},(_,j)=>({id:"item_12345678_"+i+"_"+j,
      exId:"c-bench",target:{sets:3,reps:10,kg:80,rest:90}}))
  }));
  await a.store.commit([{c:"program",id:"p1",d:{title:"Сила",source:"manual",days}}]);
  await a.sync.run(); await a.store.commit([row()]); await a.sync.run(); await b.pull();
  expect(b.store.get("set","s1")?.kg).toBe(80);
});
it("merging a backup does not delete a local set", async () => {
  const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
  await a.store.commit([row()]); await b.store.commit([row()]);
  await a.store.commit([{c:"set",id:"s1",d:null}]);
  const file = await makeBackup(a.store,"test");
  const r = await readBackup(file.text,b.store,"test");
  if (!r.ok) throw new Error(r.error);
  await applyBackup(b.store,r.preview,"merge","test");
  expect(b.store.get("set","s1")?.kg).toBe(80);
});

// ───────────── Расширения 09.1 (смысл исходных проверок сохранён, добавлены соседние случаи) ─────────────
import { describe } from "vitest";
import { wipeAccount } from "../../src/data/wipe";
import { GEN_KEY } from "../../src/data/sync";
import { conflictVersions, canon } from "../../src/data/store";

const weight = (kg: number, date = "2026-12-08"): Change => ({ c: "weight", id: "w" + date.replace(/-/g, ""), d: { date, kg } });

describe("слияние не зависит от порядка", () => {
  it("пакет с правкой и отметкой удаления: побеждает большая ревизия в любом порядке, и после перезапуска тоже", async () => {
    const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
    await a.store.commit([row()]); await a.sync.run(); await b.pull();
    await b.store.commit([{ c: "set", id: "s1", d: null }]); await b.sync.run(); // удаление на B: rev 2
    for (const order of ["прямой", "обратный"]) {
      const c = await client(cloud); await c.pull();
      expect(c.store.get("set", "s1"), order).toBeUndefined();
      expect(c.store.entity("set", "s1")?.del, order).toBe(1);
      // Перезапуск поверх той же базы — состояние то же, повторная загрузка ничего не меняет.
      const again = await Store.open(c.db); const s2 = new CloudSync(again, cloud.api()); await s2.init(); await s2.run({ pull: true });
      expect(again.get("set", "s1")).toBeUndefined();
      cloud.map = new Map([...cloud.map].reverse());
    }
  });
  it("три независимые версии: конфликт хранит все три, предварительная версия не зависит от порядка", async () => {
    const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud), d = await client(cloud);
    await a.store.commit([row()]); await a.sync.run(); await b.pull(); await d.pull();
    await a.store.commit([row(85)]); await b.store.commit([row(90)]); await d.store.commit([row(95)]);
    await a.sync.run(); await b.sync.run(); await d.sync.run();
    const shown: number[] = [];
    for (let i = 0; i < 2; i++) {
      const c = await client(cloud); await c.pull();
      expect(c.store.conflicts).toHaveLength(1);
      expect(conflictVersions(c.store.conflicts[0]).map((v) => (v.d as { kg: number }).kg).sort()).toEqual([85, 90, 95]);
      expect(c.sync.state.status).toBe("conflict");
      shown.push(c.store.get("set", "s1")!.kg!);
      cloud.map = new Map([...cloud.map].reverse());
    }
    expect(shown[0]).toBe(shown[1]);
  });
  it("одинаковые данные с другим порядком полей — не конфликт", async () => {
    expect(canon({ a: 1, b: { y: 2, x: 1 } })).toBe(canon({ b: { x: 1, y: 2 }, a: 1 }));
    const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
    await a.store.commit([row()]); await a.sync.run(); await b.pull();
    const e = a.store.entity("set", "s1")!;
    // Та же ревизия, то же содержимое, другой порядок полей и другое устройство.
    const d = e.d as Record<string, unknown>;
    const reordered = Object.fromEntries(Object.entries(d).reverse());
    await b.store.mergeRemote([{ ...e, dev: "zzzzz", d: reordered as never }]);
    expect(b.store.conflicts).toHaveLength(0);
  });
  it("выбор версии не перетирает новую местную правку, сделанную после сравнения", async () => {
    const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
    await a.store.commit([row()]); await a.sync.run(); await b.pull();
    await a.store.commit([row(85)]); await b.store.commit([row(90)]);
    await a.sync.run(); await b.pull();
    const conflict = b.store.conflicts[0];
    expect(conflict).toBeDefined();
    await b.store.commit([row(100)]); // новая правка после показа конфликта
    await expect(b.store.resolve(conflict, "remote")).rejects.toThrow(/изменилась/);
    expect(b.store.get("set", "s1")?.kg).toBe(100);
    expect(conflictVersions(b.store.conflicts[0]).map((v) => (v.d as { kg: number }).kg)).toContain(100);
    await b.store.resolve(b.store.conflicts[0], conflictVersions(b.store.conflicts[0]).find((v) => (v.d as { kg: number }).kg === 85)!);
    expect(b.store.get("set", "s1")?.kg).toBe(85);
    expect(b.store.conflicts).toHaveLength(0);
  });
});

describe("загрузка после сбоя", () => {
  it("страница без всех строк не помечается полученной и читается снова; статус «частично»", async () => {
    const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
    await a.store.commit([row(), weight(65.2)]); await a.sync.run();
    const wkey = [...cloud.map.keys()].find((k) => k.startsWith("r2_p_weight_"))!;
    const good = cloud.map.get(wkey)!;
    cloud.map.set(wkey, good.replace('"kg":65.2', '"kg":-3'));
    await b.pull();
    expect(b.sync.state.status).toBe("partial");
    expect(b.store.get("set", "s1")?.kg).toBe(80);
    cloud.map.set(wkey, good);
    await b.sync.run(); // без явного pull: повтор запланирован сам
    expect(b.store.list("weight").map((w) => w.kg)).toEqual([65.2]);
    expect(b.sync.state.status).toBe("idle");
  });
  it("запрос загрузки во время идущей отправки не теряется", async () => {
    const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
    await b.store.commit([weight(70, "2026-12-01")]);
    const pushing = b.sync.run(); // идёт отправка без загрузки
    await a.store.commit([row()]); await a.sync.run();
    const pulled = b.sync.run({ pull: true }); // пришёл во время отправки
    await pushing; await pulled;
    expect(b.store.get("set", "s1")?.kg).toBe(80);
  });
});

describe("крупные записи", () => {
  const bigProgram = () => ({ c: "program" as const, id: "p1", d: { title: "Сила", source: "manual" as const, days: Array.from({ length: 6 }, (_, i) => ({ id: "day" + i, title: "День " + i, weekdays: [i], items: Array.from({ length: 8 }, (_, j) => ({ id: "item_12345678_" + i + "_" + j, exId: "c-bench", target: { sets: 3, reps: 10, kg: 80, rest: 90 } })) })) } });
  it("программа 6 × 8 приходит на второе устройство целиком; повтор не создаёт дублей; правка удаляет старые части", async () => {
    const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
    await a.store.commit([bigProgram() as Change]); await a.sync.run();
    expect(a.store.pending).toBe(0);
    expect([...cloud.map.keys()].some((k) => k.startsWith("r2_x_"))).toBe(true);
    await b.pull(); await b.pull();
    expect(canon(b.store.get("program", "p1"))).toBe(canon(a.store.get("program", "p1")));
    expect(b.store.list("program")).toHaveLength(1);
    const p = bigProgram(); p.d.days[5].items[7].target.kg = 100;
    await a.store.commit([p as Change]); await a.sync.run(); await b.pull();
    expect(b.store.get("program", "p1")!.days[5].items[7].target.kg).toBe(100);
    const parts = [...cloud.map.keys()].filter((k) => k.startsWith("r2_x_"));
    expect(parts.every((k) => k.includes(`_${a.store.entity("program", "p1")!.rev}_`))).toBe(true);
  });
  it("обрыв посреди частей: указатель не появляется раньше частей, повтор доводит до конца", async () => {
    const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
    await a.store.commit([bigProgram() as Change]);
    cloud.timeoutAfterWrite = 1; // первая часть записана, ответ не пришёл
    await a.sync.run();
    expect(a.sync.state.status).toBe("pending");
    expect([...cloud.map.keys()].some((k) => k.startsWith("r2_p_program_"))).toBe(false);
    await b.pull(); expect(b.store.get("program", "p1")).toBeUndefined();
    await a.sync.run(); await b.pull();
    expect(b.store.get("program", "p1")!.days).toHaveLength(6);
  });
  it("нехватка частей у читателя: запись не применяется, страница будет прочитана снова", async () => {
    const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
    await a.store.commit([bigProgram() as Change, row()]); await a.sync.run();
    const part = [...cloud.map.keys()].find((k) => k.startsWith("r2_x_"))!;
    const v = cloud.map.get(part)!; cloud.map.delete(part);
    await b.pull();
    expect(b.store.get("program", "p1")).toBeUndefined();
    expect(b.store.get("set", "s1")?.kg).toBe(80);
    expect(b.sync.state.status).toBe("partial");
    cloud.map.set(part, v); await b.sync.run();
    expect(b.store.get("program", "p1")!.days).toHaveLength(6);
  });
});

describe("удаление всех записей и офлайн-устройство (O-8, O-9)", () => {
  it("A и B; B офлайн; удаление на A; B в сети и делает запись — старое не возвращается; чистый C пуст", async () => {
    const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
    await a.store.commit([row()]); await a.sync.run(); await b.pull();
    await b.store.commit([weight(66.7)]); await b.sync.run(); await a.pull();
    // B уходит офлайн (ничего не делает); A удаляет всё.
    const r = await wipeAccount({ store: a.store, sync: a.sync, cloud: cloud.api(), telegram: true });
    expect(r.ok).toBe(true);
    expect([...cloud.map.keys()].sort()).toEqual([GEN_KEY]);
    // B снова в сети и делает новую запись.
    await b.store.commit([weight(67, "2026-12-09")]); await b.sync.run({ pull: true });
    expect(b.sync.state.status).toBe("wiped");
    expect([...cloud.map.keys()].sort()).toEqual([GEN_KEY]); // ничего не отправлено
    expect(b.store.list("weight")).toHaveLength(2); // копия B сохранена у B до явного выбора
    const c = await client(cloud); await c.pull();
    expect(c.store.count()).toBe(0);
    expect(c.sync.state.status).toBe("idle");
    // Явный выбор на B: вернуть его записи — уходят в новом поколении и видны C.
    await b.sync.adoptGeneration(await b.sync.cloudGeneration()); await b.store.requeueAll(); await b.sync.run();
    await c.pull();
    expect(c.store.list("weight").map((w) => w.kg).sort()).toEqual([66.7, 67]);
  });
  it("сбой посреди удаления: устройство остаётся с записями, переходит в новое поколение и возвращает свою копию", async () => {
    const cloud = new CloudEmu(), a = await client(cloud);
    await a.store.commit([row(), weight(65.2)]); await a.sync.run();
    const api = cloud.api();
    let n = 0;
    const flaky = { ...api, removeItem: async (k: string) => { if (++n > 1) throw new Error("CLOUD_UNAVAILABLE"); return api.removeItem(k); } };
    const r = await wipeAccount({ store: a.store, sync: a.sync, cloud: flaky, telegram: true });
    expect(r.ok).toBe(false);
    expect(a.store.get("set", "s1")?.kg).toBe(80);
    await a.store.commit([weight(66, "2026-12-09")]); // запись снова принимается
    await a.sync.run();
    expect(a.sync.state.status).toBe("idle");
    const c = await client(cloud); await c.pull();
    expect(c.store.get("set", "s1")?.kg).toBe(80);
  });
  it("во время удаления записи не принимаются, начатая запись завершается до удаления", async () => {
    const cloud = new CloudEmu(), a = await client(cloud);
    const late = a.store.commit([row()]);
    const wipe = wipeAccount({ store: a.store, sync: a.sync, cloud: cloud.api(), telegram: true });
    await late; // начатая запись дождалась
    await expect(a.store.commit([weight(64)])).rejects.toThrow(/удален/);
    expect((await wipe).ok).toBe(true);
    await expect(a.store.commit([weight(64)])).rejects.toThrow();
    await a.sync.run({ pull: true }); // запоздалый вызов старого экземпляра ничего не пишет
    expect([...cloud.map.keys()].sort()).toEqual([GEN_KEY]);
  });
});

describe("резервный файл: безопасное объединение", () => {
  it("спорное удаление применяется только по явному выбору и после снимка; снимок возвращает запись", async () => {
    const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
    await a.store.commit([row()]); await b.store.commit([row()]);
    await a.store.commit([{ c: "set", id: "s1", d: null }]);
    const file = await makeBackup(a.store, "test");
    const r = await readBackup(file.text, b.store, "test"); if (!r.ok) throw new Error(r.error);
    expect(r.preview.deleted).toBe(1);
    await applyBackup(b.store, r.preview, "merge", "test", { withDeletions: true });
    expect(b.store.get("set", "s1")).toBeUndefined();
    const snap = (await b.db.getMeta<{ text: string }>("snapshot"))!;
    const back = await readBackup(snap.text, b.store, "test"); if (!back.ok) throw new Error(back.error);
    await applyBackup(b.store, back.preview, "replace", "test");
    expect(b.store.get("set", "s1")?.kg).toBe(80);
    expect(b.store.entity("set", "s1")!.rev).toBeGreaterThan(2); // ревизия не понижается
  });
  it("устаревший файл не откатывает новые записи; повторное применение — 0 изменений", async () => {
    const cloud = new CloudEmu(), a = await client(cloud);
    await a.store.commit([row()]);
    const old = await makeBackup(a.store, "test");
    await a.store.commit([row(90)]);
    const r = await readBackup(old.text, a.store, "test"); if (!r.ok) throw new Error(r.error);
    expect(r.preview.localNewer).toBe(1);
    expect(await applyBackup(a.store, r.preview, "merge", "test")).toBe(0);
    expect(a.store.get("set", "s1")?.kg).toBe(90);
  });
  it("данные изменились после предпросмотра — отказ без изменений; сбой записи — данные целы", async () => {
    const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
    await a.store.commit([row(90)]); await a.store.commit([row(95)]); await a.store.commit([row(99)]); // в файле ревизия 3
    await b.store.commit([row()]);
    const file = await makeBackup(a.store, "test");
    const r = await readBackup(file.text, b.store, "test"); if (!r.ok) throw new Error(r.error);
    await b.store.commit([row(81)]);
    await expect(applyBackup(b.store, r.preview, "merge", "test")).rejects.toThrow(/изменились/);
    expect(b.store.get("set", "s1")?.kg).toBe(81);
    const r2 = await readBackup(file.text, b.store, "test"); if (!r2.ok) throw new Error(r2.error);
    b.db.failWrites = true;
    await expect(applyBackup(b.store, r2.preview, "merge", "test")).rejects.toThrow();
    b.db.failWrites = false;
    expect(b.store.get("set", "s1")?.kg).toBe(81);
  });
  it("файл другого аккаунта распознаётся", async () => {
    const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
    await a.store.commit([row()]);
    const r = await readBackup((await makeBackup(a.store, "acc-a")).text, b.store, "acc-b"); if (!r.ok) throw new Error(r.error);
    expect(r.preview.otherAccount).toBe(true);
  });
});
it("a late write from B cannot resurrect pre-wipe data on C", async () => {
  const cloud = new CloudEmu(), a = await client(cloud);
  const api = cloud.api(), store = await Store.open(new MemoryDb());
  let pause = false; let notify!: () => void, release!: () => void;
  const started = new Promise<void>(r => notify = r);
  const gate = new Promise<void>(r => release = r);
  const b = new CloudSync(store, {...api, setItem: async (k, v) => {
    if (pause && k.startsWith("r2_p_")) { notify(); await gate; }
    await api.setItem(k,v);
  }});
  await b.init(); await b.run({pull:true});
  await store.commit([row(80)]); await b.run(); await a.pull();
  expect(a.store.get("set","s1")?.kg).toBe(80);
  pause = true; await store.commit([{...row(90), id:"s2"}]);
  const sending = b.run(); await started;
  const result = await wipeAccount({store:a.store,sync:a.sync,cloud:api,telegram:true});
  release(); await sending;
  expect(result.ok).toBe(true);
  await b.run({pull:true});
  const c = await client(cloud); await c.pull();
  console.log({b:b.state.status,c:c.sync.state.status, result, restored:c.store.get("set","s1")?.kg});
  expect(c.store.get("set","s1")).toBeUndefined();
});
it("failed r2_gen write leaves existing device sync working",async()=>{
  const cloud = new CloudEmu(), a = await client(cloud);
  await a.store.commit([row(80)]); await a.sync.run();
  cloud.failWrites=true;
  const result=await wipeAccount({store:a.store,sync:a.sync,cloud:cloud.api(),telegram:true});
  cloud.failWrites=false;
  expect(result.ok).toBe(false);
  await a.store.commit([row(90)]); await a.sync.run({pull:true});
  const c=await client(cloud); await c.pull();
  console.log({a:a.sync.state.status,result,visible:c.store.get("set","s1")?.kg});
  expect(c.store.get("set","s1")?.kg).toBe(90);
});

// 09.2: поколение в пространстве ключей, исходы записи r2_gen, локальная очистка устаревшей копии.
import { TimeoutError } from "../../src/shared/telegram/telegram";
describe("09.2: поздние записи и исходы смены поколения", () => {
  const lateB = async (cloud: CloudEmu) => {
    const api = cloud.api(), store = await Store.open(new MemoryDb());
    let pause = false; let notify!: () => void, release!: () => void;
    const started = new Promise<void>((r) => (notify = r));
    const gate = new Promise<void>((r) => (release = r));
    const sync = new CloudSync(store, { ...api, setItem: async (k, v) => { if (pause && k.startsWith("r2_p_")) { notify(); await gate; } await api.setItem(k, v); } });
    await sync.init(); await sync.run({ pull: true });
    return { store, sync, api, arm: () => (pause = true), started, release };
  };
  it("запоздалая запись B без повторного запуска B: чистый C ничего не получает и не видит ошибки", async () => {
    const cloud = new CloudEmu(), a = await client(cloud), b = await lateB(cloud);
    await b.store.commit([row(80)]); await b.sync.run(); await a.pull();
    b.arm(); await b.store.commit([{ ...row(90), id: "s2" }]);
    const sending = b.sync.run(); await b.started;
    expect((await wipeAccount({ store: a.store, sync: a.sync, cloud: b.api, telegram: true })).ok).toBe(true);
    b.release(); await sending;
    // Поздняя страница действительно записана — в прежнем пространстве ключей.
    expect([...cloud.map.keys()].some((k) => k.startsWith("r2_p_set_"))).toBe(true);
    expect(b.sync.state.status).toBe("wiped");
    expect(b.store.pending).toBeGreaterThan(0); // очередь B не снята: подтверждения в новом поколении не было
    const c = await client(cloud); await c.pull();
    expect(c.store.get("set", "s1")).toBeUndefined();
    expect(c.store.get("set", "s2")).toBeUndefined();
    expect(c.sync.state.status).toBe("idle");
    expect(c.sync.lastPullOk).toBe(true); // посторонний старый ключ не даёт ложной ошибки первого входа
  });
  it("посторонние старые ключи не мешают новым записям и не возвращают старый профиль", async () => {
    const cloud = new CloudEmu(), a = await client(cloud), b = await lateB(cloud);
    const oldProfile: Change = { c: "profile", id: "me", d: { name: "Старый", createdAt: "2026-12-01", answers: { activities: [], places: [], equipment: [], days: [] } } };
    await b.store.commit([row(80), oldProfile]); await b.sync.run(); await a.pull();
    expect(a.store.list("profile")).toHaveLength(1);
    b.arm(); await b.store.commit([{ ...row(90), id: "s2" }, { ...oldProfile, d: { ...(oldProfile.d as object), name: "Старый 2" } } as Change]);
    const sending = b.sync.run(); await b.started;
    await wipeAccount({ store: a.store, sync: a.sync, cloud: b.api, telegram: true });
    b.release(); await sending;
    const a2 = await client(cloud); await a2.pull(); // A после удаления: новая локальная база
    await a2.store.commit([{ ...row(100), id: "s9" }]); await a2.sync.run();
    expect(a2.sync.state.status).toBe("idle");
    const c = await client(cloud); await c.pull();
    expect(c.store.get("set", "s9")?.kg).toBe(100);
    expect(c.store.get("set", "s1")).toBeUndefined();
    expect(c.store.list("profile")).toHaveLength(0);
    expect(c.sync.state.status).toBe("idle");
  });
  it("смена поколения во время чтения: прочитанное не применяется, статус wiped", async () => {
    const cloud = new CloudEmu(), a = await client(cloud);
    await a.store.commit([row(80)]); await a.sync.run();
    const api = cloud.api(), store = await Store.open(new MemoryDb());
    const c = new CloudSync(store, { ...api, getItems: async (keys) => {
      const r = await api.getItems(keys);
      if (keys.some((k) => k.startsWith("r2_p_"))) cloud.map.set(GEN_KEY, "zzz"); // удаление на другом устройстве в этот момент
      return r;
    } });
    await c.init(); await c.run({ pull: true });
    expect(store.get("set", "s1")).toBeUndefined();
    expect(c.state.status).toBe("wiped");
  });
  it("таймаут после фактической записи r2_gen: маркер сверен, удаление завершено", async () => {
    const cloud = new CloudEmu(), a = await client(cloud);
    await a.store.commit([row(80)]); await a.sync.run();
    cloud.timeoutAfterWrite = 1;
    const r = await wipeAccount({ store: a.store, sync: a.sync, cloud: cloud.api(), telegram: true });
    expect(r.ok).toBe(true);
    const c = await client(cloud); await c.pull();
    expect(c.store.get("set", "s1")).toBeUndefined();
  });
  it("ответа нет и сверить нельзя: ничего не удалено, очередь ждёт сверки; запись не состоялась → синхронизация как прежде", async () => {
    const cloud = new CloudEmu(), a = await client(cloud);
    await a.store.commit([row(80)]); await a.sync.run();
    const api = cloud.api(); let dark = true, genReads = 0;
    const flaky = { ...api,
      setItem: async (k: string, v: string) => { if (dark && k === GEN_KEY) throw new TimeoutError(); return api.setItem(k, v); },
      // Первое чтение маркера (до записи) проходит, сверка после записи — нет.
      getItems: async (k: string[]) => { if (dark && k.includes(GEN_KEY) && genReads++ > 0) throw new TimeoutError(); return api.getItems(k); } };
    const keysBefore = [...cloud.map.keys()].sort();
    const r = await wipeAccount({ store: a.store, sync: a.sync, cloud: flaky, telegram: true });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toMatch(/неизвестно/);
    expect(genReads).toBe(2); // ветка «результат неизвестен» действительно пройдена
    expect([...cloud.map.keys()].sort()).toEqual(keysBefore);
    expect(a.store.get("set", "s1")?.kg).toBe(80);
    dark = false;
    await a.store.commit([row(90)]); await a.sync.run({ pull: true });
    expect(a.sync.state.status).toBe("idle");
    const c = await client(cloud); await c.pull();
    expect(c.store.get("set", "s1")?.kg).toBe(90);
  });
  it("ответа нет, но запись поколения состоялась: после сверки устройство переходит в своё поколение и отправляет копию", async () => {
    const cloud = new CloudEmu(), a = await client(cloud);
    await a.store.commit([row(80)]); await a.sync.run();
    const api = cloud.api(); let dark = true, genReads = 0;
    const flaky = { ...api,
      setItem: async (k: string, v: string) => { await api.setItem(k, v); if (dark && k === GEN_KEY) throw new TimeoutError(); },
      // Первое чтение маркера (до записи) проходит, сверка после записи — нет.
      getItems: async (k: string[]) => { if (dark && k.includes(GEN_KEY) && genReads++ > 0) throw new TimeoutError(); return api.getItems(k); } };
    const r = await wipeAccount({ store: a.store, sync: a.sync, cloud: flaky, telegram: true });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toMatch(/неизвестно/);
    const gen = cloud.map.get(GEN_KEY)!;
    expect(gen).toBeTruthy();
    dark = false;
    await a.sync.run({ pull: true });
    expect(a.sync.generation).toBe(gen);
    expect(a.sync.state.status).toBe("idle");
    const c = await client(cloud); await c.pull();
    expect(c.store.get("set", "s1")?.kg).toBe(80);
  });
  it("в облаке уже чужое поколение: здесь ничего не удаляется и оно не принимается само", async () => {
    const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
    await b.store.commit([row(80)]); await b.sync.run(); await a.pull();
    expect((await wipeAccount({ store: a.store, sync: a.sync, cloud: cloud.api(), telegram: true })).ok).toBe(true);
    const keys = [...cloud.map.keys()].sort();
    const r = await wipeAccount({ store: b.store, sync: b.sync, cloud: cloud.api(), telegram: true });
    expect(r.ok).toBe(false);
    expect([...cloud.map.keys()].sort()).toEqual(keys);
    expect(b.store.get("set", "s1")?.kg).toBe(80);
    expect(b.sync.generation).toBe("0");
    await b.sync.run({ pull: true });
    expect(b.sync.state.status).toBe("wiped");
  });
  it("очистка только локальной копии: облако и r2_gen не меняются, новые записи A доходят до этого устройства", async () => {
    const cloud = new CloudEmu(), a = await client(cloud), b = await client(cloud);
    await b.store.commit([row(80)]); await b.sync.run(); await a.pull();
    await wipeAccount({ store: a.store, sync: a.sync, cloud: cloud.api(), telegram: true });
    const a2 = await client(cloud); await a2.pull();
    await a2.store.commit([{ ...row(100), id: "s9" }]); await a2.sync.run();
    await b.sync.run({ pull: true });
    expect(b.sync.state.status).toBe("wiped");
    const snapshot = new Map(cloud.map);
    const r = await wipeAccount({ store: b.store, sync: b.sync, cloud: cloud.api(), telegram: true, cloudToo: false });
    expect(r.ok).toBe(true);
    expect(cloud.map).toEqual(snapshot);
    const b2 = await client(cloud); await b2.pull(); // B открывается заново
    expect(b2.store.get("set", "s9")?.kg).toBe(100);
    expect(b2.store.get("set", "s1")).toBeUndefined();
    expect(b2.sync.state.status).toBe("idle");
  });
});
it("09.2: облако отдаёт \"\" за отсутствующий r2_gen (как Telegram) — это поколение «0», не смена поколения", async () => {
  const cloud = new CloudEmu();
  const api = cloud.api();
  const tg = { ...api, getItems: async (k: string[]) => ({ ...Object.fromEntries(k.map((x) => [x, ""])), ...(await api.getItems(k)) }) };
  const s1 = await Store.open(new MemoryDb()), a = new CloudSync(s1, tg); await a.init();
  await s1.commit([row(80)]); await a.run({ pull: true });
  expect(a.state.status).toBe("idle");
  const s2 = await Store.open(new MemoryDb()), c = new CloudSync(s2, tg); await c.init(); await c.run({ pull: true });
  expect(s2.get("set", "s1")?.kg).toBe(80);
  expect(c.state.status).toBe("idle");
});
