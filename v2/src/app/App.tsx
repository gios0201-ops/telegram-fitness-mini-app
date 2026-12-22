// Корень РОСТ 2.0: загрузка → аккаунт → маршрут (приветствие / анкета / приложение), демо в памяти,
// стек экранов поверх пяти вкладок, тема, синхронизация, резерв на устройстве.
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { openAccount, openOffline } from "../data/account";
import type { Change, Store } from "../data/store";
import { CloudSync, type SyncState } from "../data/sync";
import { emptyAnswers, type Answers } from "../domain/profile";
import { useToday } from "../shared/lib/dates";
import { loadTelegram, telegram, type CloudApi } from "../shared/telegram/telegram";
import { Icon, type IconName } from "../shared/ui/icons";
import { Button } from "../shared/ui/kit";
import { Onboarding, newDraft, type Draft, type Pos } from "../features/Onboarding";
import { Splash } from "../features/Splash";
import { Welcome } from "../features/Welcome";
import { Home } from "../features/home/Home";
import { CalendarSheet, DaySheet, DemoSheet, WaterSheet, WeightSheet, type HomeSheet } from "../features/home/sheets";
import { Session } from "../features/workout/Session";
import { ProgramEditor } from "../features/workout/ProgramEditor";
import { HistoryDetail, WorkoutsTab } from "../features/workout/Workouts";
import { Catalog } from "../features/exercises/Catalog";
import { CustomExercise, ExerciseDetail } from "../features/exercises/Exercise";
import { ImportScreen } from "../features/workout/Import";
import { Guide } from "../features/workout/Guide";
import { NutritionTab, FoodScreen, Recipes, RecipeEditor, Shopping, MealPlan } from "../features/nutrition/Nutrition";
import { ProgressTab, BodyScreen } from "../features/progress/Progress";
import { Achievements } from "../features/progress/Achievements";
import { ProfileTab } from "../features/profile/Profile";
import { DataScreen } from "../features/profile/Data";
import { Migrate } from "../features/profile/Migrate";
import { Anatomy } from "../features/exercises/Anatomy";
import { AppContext, type Ctx, type Screen, type Tab } from "./ctx";
import { demoStates, demoStore, type DemoState } from "./demo";
import { bindDevice, scheduleDeviceBackup, unbindDevice } from "../data/device";

const Technique = lazy(() => import("../features/three/Technique"));

type Phase =
  | { k: "boot" }
  | { k: "cloud-wait" }
  | { k: "cloud-error"; message: string }
  | { k: "error"; message: string }
  | { k: "unconfirmed"; message: string; offline?: string }
  | { k: "welcome" }
  | { k: "onboarding"; draft: Draft }
  | { k: "edit"; pos: Pos }
  | { k: "app" };

const params = () => new URLSearchParams(location.search);
function setUrl(mut: (p: URLSearchParams) => void) {
  const p = params();
  mut(p);
  const q = p.toString().replace(/=(&|$)/g, "$1");
  history.replaceState(null, "", location.pathname + (q ? "?" + q : "") + location.hash);
}
type ThemePref = "auto" | "dark" | "light";
const urlTheme = (): ThemePref | undefined => {
  const t = params().get("theme");
  return t === "dark" || t === "light" ? t : undefined;
};

export function App() {
  const today = useToday();
  const [phase, setPhase] = useState<Phase>({ k: "boot" });
  const [store, setStore] = useState<Store>();
  const [mode, setMode] = useState<Ctx["mode"]>("browser");
  const [demo, setDemo] = useState<DemoState>();
  const [stack, setStack] = useState<Screen[]>([]);
  const [tab, setTab] = useState<Tab>("home");
  const [sheet, setSheet] = useState<HomeSheet>();
  const [toast, setToast] = useState<{ text: string; error?: boolean; n: number; nav: number; action?: { label: string; run: () => void } }>();
  /** Идёт запись на устройство: двойное действие и уход с формы внутри приложения блокируются до подтверждения. */
  const [saving, setSaving] = useState(0);
  const savingRef = useRef(0);
  const navCount = useRef(0);
  const [sync, setSync] = useState<CloudSync>();
  const [syncState, setSyncState] = useState<SyncState>();
  const [theme, setTheme] = useState<ThemePref>("auto");
  const [account, setAccount] = useState("browser");
  const picked = useRef(new Map<string, (ids: string[]) => void>()).current;
  const user = useMemo(() => telegram.user(), [phase.k]); // eslint-disable-line react-hooks/exhaustive-deps
  const cloudRef = useRef<CloudApi | undefined>(undefined);
  /** Текущие экземпляры: запоздалые ответы прежнего хранилища (после удаления или смены аккаунта) игнорируются. */
  const storeRef = useRef<Store | undefined>(undefined);
  const syncRef = useRef<CloudSync | undefined>(undefined);

  const route = useCallback((s: Store) => {
    setStack([]);
    setTab("home");
    setSheet(undefined);
    const profile = s.list("profile")[0];
    if (profile) return setPhase({ k: "app" });
    const draft = s.get("draft", "onb");
    if (draft && isDraft(draft.body)) return setPhase({ k: "onboarding", draft: draft.body });
    setPhase({ k: "welcome" });
  }, []);

  /** Первая загрузка из облака на устройстве без профиля: пока она не удалась, «начать заново» не предлагается. */
  const firstPull = useCallback(
    async (s: Store, cs: CloudSync) => {
      setPhase({ k: "cloud-wait" });
      await cs.run({ pull: true });
      if (storeRef.current !== s) return;
      if (s.list("profile")[0]) return route(s);
      if (cs.lastPullOk) return route(s);
      setPhase({ k: "cloud-error", message: cs.state.message ?? "Облако Telegram не ответило." });
    },
    [route],
  );

  const attach = useCallback(
    async (s: Store, cloud?: CloudApi) => {
      storeRef.current = s;
      setStore(s);
      setTheme(((await s.db.getMeta<ThemePref>("theme")) ?? "auto") as ThemePref);
      if (cloud) {
        const cs = new CloudSync(s, cloud);
        await cs.init();
        cs.on(() => setSyncState(cs.state));
        syncRef.current = cs;
        setSync(cs);
        setSyncState(cs.state);
        if (!s.list("profile")[0]) return firstPull(s, cs);
        // Облако догружается в фоне: экран не ждёт сети.
        void cs.run({ pull: true });
      } else setSyncState(undefined);
      route(s);
    },
    [route, firstPull],
  );

  const boot = useCallback(async () => {
    setPhase({ k: "boot" });
    // Прежний экземпляр аккаунта закрывается до открытия нового: его таймеры и ответы больше ничего не меняют.
    const old = syncRef.current;
    syncRef.current = undefined;
    storeRef.current = undefined;
    unbindDevice();
    setSync(undefined);
    await old?.dispose();
    await loadTelegram();
    telegram.ready();
    telegram.watchSafeArea();
    if (params().get("hold") === "splash") return;
    if (params().has("demo")) {
      const st = params().get("state") as DemoState;
      const state = demoStates.includes(st) ? st : "planned";
      setDemo(state);
      setMode("demo");
      setSync(undefined);
      setStore(await demoStore(state, today));
      setStack([]);
      setTab("home");
      return setPhase({ k: "app" });
    }
    setDemo(undefined);
    const r = await openAccount();
    if (r.kind === "error") return setPhase({ k: "error", message: r.message });
    if (r.kind === "unconfirmed") return setPhase({ k: "unconfirmed", message: r.message, offline: r.offline });
    setMode(r.mode);
    setAccount(r.account);
    bindDevice(r.store, r.account);
    cloudRef.current = r.cloud;
    await attach(r.store, r.cloud);
  }, [attach, today]);
  useEffect(() => void boot(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Возврат из фона: дозагрузка изменений с других устройств и отправка очереди.
  useEffect(() => {
    if (!sync) return;
    const on = () => (document.visibilityState === "visible" ? void sync.run({ pull: true }) : void sync.run());
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, [sync]);

  const showToast = useCallback((text: string, error?: boolean, action?: { label: string; run: () => void }) => setToast({ text, error, n: Date.now(), nav: navCount.current, action }), []);
  const save = useCallback(
    async (changes: Change[], ok?: string, opts: { undo?: Change[]; undoText?: string } = {}): Promise<string | undefined> => {
      if (!store) return "Записи ещё не загружены.";
      savingRef.current++;
      setSaving(savingRef.current);
      try {
        await store.commit(changes);
        telegram.haptic("success");
        // Сообщение об успехе — только после подтверждённой записи в IndexedDB.
        if (ok)
          showToast(
            demo ? `${ok} (демо)` : ok,
            false,
            opts.undo
              ? {
                  label: "Отменить",
                  run: () => {
                    if (!store.writable) return showToast("Отменить уже нельзя: записи недоступны.", true);
                    void save(opts.undo!, opts.undoText ?? "Возвращено");
                  },
                }
              : undefined,
          );
        if (!demo && storeRef.current === store) {
          syncRef.current?.schedule();
          scheduleDeviceBackup(store);
        }
        return undefined;
      } catch (e) {
        telegram.haptic("error");
        const m = (e as Error).message;
        showToast(m, true);
        return m;
      } finally {
        savingRef.current--;
        setSaving(savingRef.current);
      }
    },
    [store, demo, showToast],
  );

  // Пока запись не подтверждена, внутри приложения с формы не уходим (кнопки «Назад» и переходы ждут).
  const whenSaved = useCallback((fn: () => void) => {
    if (savingRef.current === 0) return fn();
    const t = setInterval(() => savingRef.current === 0 && (clearInterval(t), fn()), 30);
  }, []);
  const go = useCallback((s: Screen) => whenSaved(() => (setStack((st) => [...st, s]), window.scrollTo(0, 0))), [whenSaved]);
  const back = useCallback(() => whenSaved(() => setStack((st) => st.slice(0, -1))), [whenSaved]);
  const replace = useCallback((s: Screen) => whenSaved(() => setStack((st) => [...st.slice(0, -1), s])), [whenSaved]);
  // Устаревшее сообщение закрывается при следующей смене экрана (сообщение «сохранено + переход» ещё видно на новом экране).
  useEffect(() => {
    navCount.current++;
    setToast((t) => (t && navCount.current - t.nav > 1 ? undefined : t));
  }, [stack.length, stack[stack.length - 1]?.k, tab, phase.k, sheet?.kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const exitDemo = useCallback(() => {
    setUrl((p) => (p.delete("demo"), p.delete("state")));
    setSheet(undefined);
    void boot();
  }, [boot]);
  const setDemoState = useCallback(
    async (s: string) => {
      setUrl((p) => p.set("state", s));
      setDemo(s as DemoState);
      setStack([]);
      setStore(await demoStore(s as DemoState, today));
    },
    [today],
  );
  // Смена суток в демо: пример перестраивается от новой даты.
  const demoDay = useRef(today);
  useEffect(() => {
    if (demo && demoDay.current !== today) void setDemoState(demo);
    demoDay.current = today;
  }, [today, demo, setDemoState]);

  const resolved = urlTheme() ?? theme;
  useEffect(() => {
    applyTheme(resolved);
    const off = telegram.onTheme(() => applyTheme(resolved));
    if (resolved !== "auto") return off;
    const mq = matchMedia("(prefers-color-scheme: light)");
    const on = () => applyTheme("auto");
    mq.addEventListener("change", on);
    return () => (mq.removeEventListener("change", on), off());
  }, [resolved]);

  // Без профиля приложение не показывается: например, человек открыл перенос с приветствия и вернулся, ничего не перенеся.
  const hasProfile = !!store && store.list("profile").length > 0;
  useEffect(() => {
    if (phase.k === "app" && !demo && store && !hasProfile && stack.length === 0) setPhase({ k: "welcome" });
  }, [phase.k, demo, store, hasProfile, stack.length]);

  // Системная «Назад»: экран стека → предыдущий; вкладка → главная.
  useEffect(() => {
    if (phase.k !== "app") return;
    if (stack.length) return telegram.back(back);
    if (tab !== "home") return telegram.back(() => setTab("home"));
  }, [phase.k, stack.length, tab, back]);

  const ctx: Ctx | undefined = store && {
    store,
    demo: !!demo,
    mode: demo ? "demo" : mode,
    today,
    user,
    sync: demo ? undefined : sync,
    syncState,
    account: demo ? "demo" : account,
    cloud: demo ? undefined : cloudRef.current,
    save,
    toast: showToast,
    go,
    back,
    replace,
    tab: (t) => whenSaved(() => (setStack([]), setTab(t))),
    picked,
    exitDemo,
    setDemoState: (s) => void setDemoState(s),
    reopen: () => void boot(),
  };

  if (phase.k === "boot") return <Splash />;
  if (phase.k === "cloud-wait") return <Splash />;
  if (phase.k === "cloud-error")
    return (
      <Splash
        title="Не удалось загрузить записи из облака"
        error={`${phase.message} Записи в облаке не изменены. Новый профиль не создаётся, пока облако не ответит: так существующие записи не будут перезаписаны.`}
        onRetry={() => {
          const s = storeRef.current, cs = syncRef.current;
          if (s && cs) void firstPull(s, cs);
          else void boot();
        }}
      />
    );
  if (phase.k === "error") return <Splash error={phase.message} onRetry={() => void boot()} />;
  if (phase.k === "unconfirmed")
    return (
      <Splash error={phase.message} onRetry={() => void boot()} title="Не удалось подтвердить аккаунт Telegram" note="Без подтверждения личные записи не открываются автоматически: так чужой профиль не появится на этом устройстве.">
        {phase.offline && (
          <Button
            wide
            variant="secondary"
            onClick={async () => {
              const r = await openOffline(phase.offline!);
              if (r.kind !== "ready") return setPhase({ k: "error", message: r.kind === "error" ? r.message : "" });
              setMode("telegram");
              setAccount(r.account);
              bindDevice(r.store, r.account);
              cloudRef.current = undefined;
              await attach(r.store);
            }}
          >
            Открыть копию на этом устройстве без облака
          </Button>
        )}
      </Splash>
    );
  if (!ctx) return <Splash />;

  const wrap = (node: ReactNode) => <AppContext.Provider value={ctx}>{node}</AppContext.Provider>;

  if (phase.k === "welcome")
    return wrap(
      <Welcome
        onStart={() => setPhase({ k: "onboarding", draft: newDraft(user.name ?? "") })}
        onDemo={() => {
          setUrl((p) => (p.set("demo", ""), p.set("state", "planned")));
          void boot();
        }}
        legacy={syncState && syncState.legacyKeys > 0 ? () => (setPhase({ k: "app" }), go({ k: "migrate" })) : undefined}
      />,
    );

  if (phase.k === "onboarding")
    return wrap(
      <Onboarding
        initial={phase.draft}
        tgName={user.name}
        tgPhoto={user.photo}
        onExit={() => setPhase({ k: "welcome" })}
        onPersist={async (draft) => {
          try {
            await store!.commit([{ c: "draft", id: "onb", d: { kind: "onboarding", body: draft } }]);
            return undefined;
          } catch (e) {
            return `Черновик не сохранён: ${(e as Error).message} Ответы на экране сохранятся, пока приложение открыто.`;
          }
        }}
        onDone={async (name: string, answers: Answers) => {
          const changes: Change[] = [
            { c: "profile", id: "me", d: { name, answers, createdAt: new Date().toISOString() } },
            { c: "draft", id: "onb", d: null },
          ];
          if (answers.weight && !store!.list("weight").some((w) => w.date === today)) changes.push({ c: "weight", id: `wt${today.replace(/-/g, "")}`, d: { date: today, kg: answers.weight } });
          const err = await save(changes, "Профиль сохранён");
          if (err) return `Не сохранено: ${err}`;
          setTab("home");
          setPhase({ k: "app" });
          return undefined;
        }}
      />,
    );

  const profile = store!.list("profile")[0];
  if (phase.k === "edit" && profile)
    return wrap(
      <Onboarding
        initial={{ step: phase.pos, name: profile.name, answers: profile.answers }}
        single={phase.pos}
        tgPhoto={user.photo}
        onExit={() => (setPhase({ k: "app" }), setTab("profile"))}
        onPersist={async () => undefined}
        onDone={async (name, answers) => {
          const { id: _i, at: _a, ...rest } = profile;
          void _i;
          void _a;
          const err = await save([{ c: "profile", id: "me", d: { ...rest, name, answers } }], "Сохранено");
          if (err) return `Не сохранено: ${err}`;
          setPhase({ k: "app" });
          setTab("profile");
          return undefined;
        }}
      />,
    );

  const top = stack.length - 1;
  return wrap(
    <div className="shell">
      {stack.length > 0 && <div className="shell__main">{stack.map((s, i) => <div key={i} hidden={i !== top}>{renderScreen(s)}</div>)}</div>}
      <main className="shell__main" id="main" hidden={stack.length > 0}>
        {tab === "home" && <Home open={setSheet} />}
        {tab === "workouts" && <WorkoutsTab />}
        {tab === "nutrition" && <NutritionTab onEnable={() => (demo ? undefined : setPhase({ k: "edit", pos: "nutrition" }))} />}
        {tab === "progress" && <ProgressTab />}
        {tab === "profile" && (
          <ProfileTab
            theme={resolved}
            onTheme={async (t) => {
              if (urlTheme()) setUrl((p) => p.delete("theme"));
              if (!demo) await store!.db.setMeta("theme", t);
              setTheme(t);
            }}
            onEdit={(pos) => (demo ? undefined : setPhase({ k: "edit", pos }))}
            onWiped={() => void boot()}
          />
        )}
      </main>
      {stack.length === 0 && (
        <nav className="tabbar" aria-label="Разделы">
          {tabs.map((t) => (
            <button key={t.id} type="button" aria-label={t.label} className={tab === t.id ? "is-active" : ""} aria-current={tab === t.id ? "page" : undefined} onClick={() => (setTab(t.id), window.scrollTo(0, 0))}>
              <Icon name={t.icon} size={24} />
              <span className="tabbar__long">{t.label}</span>
              <span className="tabbar__short">{t.short ?? t.label}</span>
            </button>
          ))}
        </nav>
      )}
      {sheet?.kind === "weight" && <WeightSheet onClose={() => setSheet(undefined)} />}
      {sheet?.kind === "water" && <WaterSheet onClose={() => setSheet(undefined)} />}
      {sheet?.kind === "calendar" && <CalendarSheet month={sheet.month} onMonth={(month) => setSheet({ kind: "calendar", month })} onDay={(date) => setSheet({ kind: "day", date, from: sheet })} onClose={() => setSheet(undefined)} />}
      {sheet?.kind === "day" && <DaySheet date={sheet.date} onClose={() => setSheet(undefined)} back={sheet.from ? () => setSheet(sheet.from) : undefined} />}
      {sheet?.kind === "demo" && demo && <DemoSheet state={demo} onState={(s) => (void setDemoState(s), setSheet(undefined))} onClose={() => setSheet(undefined)} />}
      {toast && <ToastView key={toast.n} text={toast.text} error={toast.error} action={toast.action} onDone={() => setToast(undefined)} />}
      {saving > 0 && (
        <div className="saving-shield" role="status" aria-live="polite">
          <span>Сохраняем…</span>
        </div>
      )}
    </div>,
  );
}

function renderScreen(s: Screen): ReactNode {
  switch (s.k) {
    case "session":
      return <Session id={s.id} />;
    case "program":
      return <ProgramEditor id={s.id} source={s.source} />;
    case "history":
      return <HistoryDetail id={s.id} />;
    case "catalog":
      return <Catalog pick={s.pick} />;
    case "exercise":
      return <ExerciseDetail exId={s.exId} pick={s.pick} />;
    case "custom-ex":
      return <CustomExercise id={s.id} pick={s.pick} />;
    case "import":
      return <ImportScreen />;
    case "guide":
      return <Guide />;
    case "data":
      return <DataScreen />;
    case "migrate":
      return <Migrate />;
    case "food":
      return <FoodScreen date={s.date} />;
    case "recipes":
      return <Recipes />;
    case "recipe":
      return <RecipeEditor id={s.id} />;
    case "shopping":
      return <Shopping />;
    case "mealplan":
      return <MealPlan />;
    case "achievements":
      return <Achievements />;
    case "body":
      return <BodyScreen />;
    case "anatomy":
      return <Anatomy muscle={s.muscle} />;
    case "technique":
      return (
        <Suspense fallback={<p className="muted">Загружаем 3D…</p>}>
          <Technique anim={s.anim} />
        </Suspense>
      );
  }
}

/**
 * Сообщение не перекрывает поля, главные кнопки и диалоги (O-12): после отрисовки выбирается место — внизу, вверху
 * или узкая полоса у верхнего края, — где нет пересечения с ними. Пересчитывается при изменении окна (клавиатура).
 */
const BLOCKERS = "input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea, select, .btn, [role=dialog], .tabbar";
type Place = "bottom" | "top" | "edge" | "hidden";
function ToastView({ text, error, action, onDone }: { text: string; error?: boolean; action?: { label: string; run: () => void }; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place>("bottom");
  useEffect(() => {
    const t = setTimeout(onDone, error ? 6000 : action ? 6000 : 3200);
    return () => clearTimeout(t);
  }, [text, error, action, onDone]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const blockers = [...document.querySelectorAll<HTMLElement>(BLOCKERS)].filter((b) => !el.contains(b) && b.getClientRects().length > 0).map((b) => b.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight);
      const free = (r: DOMRect) => !blockers.some((b) => r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top);
      for (const p of ["bottom", "top", "edge"] as Place[]) {
        el.dataset.place = p;
        if (free(el.getBoundingClientRect())) return setPlace(p);
      }
      // Свободного места нет (например, лист во весь экран над клавиатурой): текст остаётся для экранного диктора,
      // визуально сообщение не перекрывает ни поле, ни кнопку, ни диалог.
      el.dataset.place = "hidden";
      setPlace("hidden");
    };
    let raf = 0;
    const later = () => (cancelAnimationFrame(raf), (raf = requestAnimationFrame(fit)));
    fit();
    // Пересчёт после изменения окна (клавиатура) и после изменения экрана под сообщением (открылся лист, появилась кнопка).
    const vv = window.visualViewport;
    vv?.addEventListener("resize", later);
    window.addEventListener("resize", later);
    const mo = new MutationObserver((list) => list.some((m) => !el.contains(m.target)) && later());
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
      vv?.removeEventListener("resize", later);
      window.removeEventListener("resize", later);
    };
  }, [text]);
  return (
    <div ref={ref} data-place={place} data-testid="toast" className={`toast${error ? " toast--error" : ""}${action ? " toast--action" : ""}`} role={error ? "alert" : "status"}>
      <Icon name={error ? "close" : "check"} size={18} />
      <span>{text}</span>
      {action && (
        <button type="button" className="toast__action" onClick={() => (action.run(), onDone())}>
          {action.label}
        </button>
      )}
    </div>
  );
}

const tabs: { id: Tab; label: string; short?: string; icon: IconName }[] = [
  { id: "home", label: "Главная", icon: "home" },
  { id: "workouts", label: "Тренировки", short: "Занятия", icon: "dumbbell" },
  { id: "nutrition", label: "Питание", icon: "food" },
  { id: "progress", label: "Прогресс", icon: "chart" },
  { id: "profile", label: "Профиль", icon: "user" },
];

/** Черновик анкеты хранится как unknown: перед использованием проверяем форму, иначе начинаем заново. */
function isDraft(b: unknown): b is Draft {
  const d = b as Draft;
  return !!d && typeof d === "object" && typeof d.step === "string" && typeof d.name === "string" && !!d.answers && Array.isArray(d.answers.activities) && Array.isArray(d.answers.places) && Array.isArray(d.answers.equipment) && Array.isArray(d.answers.days);
}

function applyTheme(t: ThemePref) {
  const resolved = t === "auto" ? (telegram.colorScheme() ?? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")) : t;
  document.documentElement.dataset.theme = resolved;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", resolved === "light" ? "#f7f5ef" : "#111312");
}

export { emptyAnswers };
