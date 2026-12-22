// Изолированный эмулятор Telegram WebApp для e2e. Никаких обращений к настоящему Telegram.
// Состояние облака и DeviceStorage хранится в localStorage временного профиля браузера под ключами emu-cloud:/emu-dev:,
// поэтому переживает перезагрузку страницы внутри теста. Настройки — window.__EMU (задаётся тестом до загрузки).
(() => {
  const cfg = Object.assign({ userId: 1001, name: "Ольга", cloudDown: false, version: "9.1", scheme: "dark", device: true }, window.__EMU || {});
  window.__emuCfg = cfg; // живые настройки: тест может «вернуть сеть» без перезагрузки
  const ls = window.localStorage;
  const scope = (p) => ({
    keys: () => Object.keys(ls).filter((k) => k.startsWith(p)).map((k) => k.slice(p.length)),
    get: (k) => ls.getItem(p + k),
    set: (k, v) => ls.setItem(p + k, v),
    del: (k) => ls.removeItem(p + k),
  });
  // Облако изолировано по пользователю, как в Telegram.
  const cloud = scope(`emu-cloud:${cfg.userId}:`);
  const dev = scope(`emu-dev:${cfg.userId}:`);
  const later = (f) => setTimeout(f, 5);
  const down = (cb) => later(() => cb("CLOUD_UNAVAILABLE"));
  const log = (window.__emuLog = []);
  const backHandlers = [];
  window.Telegram = {
    WebApp: {
      initData: `query_id=emu&user=${cfg.userId}`,
      initDataUnsafe: { user: { id: cfg.userId, first_name: cfg.name } },
      version: cfg.version,
      platform: "tdesktop",
      colorScheme: cfg.scheme,
      themeParams: {},
      isVersionAtLeast: (v) => parseFloat(cfg.version) >= parseFloat(v),
      ready() {},
      expand() {},
      onEvent() {},
      offEvent() {},
      safeAreaInset: { top: 0, bottom: 0, left: 0, right: 0 },
      contentSafeAreaInset: { top: 0, bottom: 0, left: 0, right: 0 },
      HapticFeedback: { notificationOccurred() {}, selectionChanged() {}, impactOccurred() {} },
      BackButton: {
        isVisible: false,
        show() {
          this.isVisible = true;
        },
        hide() {
          this.isVisible = false;
        },
        onClick: (f) => backHandlers.push(f),
        offClick: (f) => backHandlers.splice(backHandlers.indexOf(f), 1),
      },
      CloudStorage: {
        getKeys: (cb) => (cfg.cloudDown ? down(cb) : later(() => cb(null, cloud.keys()))),
        // pagesDown: метка аккаунта читается, а страницы записей — нет (первая загрузка на новом устройстве не удалась).
        getItems: (keys, cb) => (cfg.cloudDown || (cfg.pagesDown && keys.some((k) => k !== "r2_acct" && k !== "r2_gen")) ? down(cb) : later(() => cb(null, Object.fromEntries(keys.map((k) => [k, cloud.get(k) ?? ""]))))),
        setItem: (k, v, cb) => {
          if (cfg.cloudDown) return down(cb);
          if (v.length > 4096) return later(() => cb("VALUE_TOO_LONG"));
          if (cloud.get(k) === null && cloud.keys().length >= 1024) return later(() => cb("KEYS_TOO_MUCH"));
          log.push(["set", k]);
          // setDelay: запись и ответ приходят с задержкой (страница может закрыться раньше — тогда запись не состоится).
          if (cfg.setDelay && k !== "r2_acct") return setTimeout(() => (cloud.set(k, v), cb(null, true)), cfg.setDelay);
          cloud.set(k, v);
          later(() => cb(null, true));
        },
        removeItem: (k, cb) => {
          if (cfg.cloudDown) return down(cb);
          // failRemoveAfter: после N успешных удалений облако перестаёт отвечать на удаление (частичный сбой сети).
          if (cfg.failRemoveAfter !== undefined && (window.__emuRemoved = (window.__emuRemoved || 0) + 1) > cfg.failRemoveAfter) return down(cb);
          log.push(["remove", k]);
          cloud.del(k);
          later(() => cb(null, true));
        },
      },
      DeviceStorage: cfg.device
        ? {
            getItem: (k, cb) => later(() => cb(null, dev.get(k))),
            setItem: (k, v, cb) => (dev.set(k, v), later(() => cb(null, true))),
            removeItem: (k, cb) => (dev.del(k), later(() => cb(null, true))),
          }
        : undefined,
    },
  };
  window.__tgBack = () => backHandlers.at(-1)?.();
  window.__tgBackVisible = () => window.Telegram.WebApp.BackButton.isVisible;
})();
