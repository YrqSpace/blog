(() => {
  "use strict";

  const DOCK_ID = "nav-music";
  const ITEM_SELECTOR = ".music-playlist-item";
  const WAIT_INTERVAL = 200;
  const WAIT_MAX_ATTEMPTS = 100; // 20s：等待歌单接口返回并创建 APlayer
  const RESOURCE_TIMEOUT = 15000;
  let state = null;
  let librariesPromise = null;

  const cleanText = (value, fallback) => {
    const text = String(value ?? "").replace(/\s+/g, " ").trim();
    return text || fallback;
  };

  const readSiteConfig = () => {
    try {
      const config = window.Solitude?.config;
      if (config && config.cdn && config.capsule) return config;
    } catch (_) {
      // window.Solitude 还没初始化时直接读模板里的原始配置
    }
    try {
      const template = document.getElementById("site-config");
      return JSON.parse(template?.content?.textContent || template?.textContent || "{}");
    } catch (_) {
      return {};
    }
  };

  /* ------------------------------------------------------------
     按需加载 APlayer / Meting：只有用户第一次点击播放后才调用
     ------------------------------------------------------------ */

  const withTimeout = (promise, message) =>
    new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error(message)), RESOURCE_TIMEOUT);
      promise.then(
        (value) => {
          window.clearTimeout(timer);
          resolve(value);
        },
        (error) => {
          window.clearTimeout(timer);
          reject(error);
        }
      );
    });

  const ensureStylesheet = (href) => {
    if (!href) return Promise.reject(new Error("未配置 APlayer 样式地址"));
    const absolute = new URL(href, document.baseURI).href;
    let link = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).find(
      (item) => item.href === absolute
    );
    if (link && link.sheet) return Promise.resolve(link);
    if (!link) {
      link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = absolute;
      link.dataset.musicLazy = "aplayer-css";
      document.head.appendChild(link);
    }
    return withTimeout(
      new Promise((resolve, reject) => {
        link.addEventListener("load", () => resolve(link), { once: true });
        link.addEventListener("error", () => reject(new Error("APlayer 样式加载失败")), { once: true });
      }),
      "APlayer 样式加载超时"
    );
  };

  const ensureScript = (src, ready, label) => {
    if (ready()) return Promise.resolve();
    if (!src) return Promise.reject(new Error(`未配置 ${label} 地址`));
    const absolute = new URL(src, document.baseURI).href;
    let script = Array.from(document.scripts).find((item) => item.src === absolute);
    const scriptState = script?.dataset.musicLazyState;
    if (script && (scriptState === "error" || scriptState === "timeout")) {
      script.remove();
      script = null;
    }
    if (script && scriptState === "loaded") {
      return ready() ? Promise.resolve() : Promise.reject(new Error(`${label} 未初始化`));
    }
    if (!script) {
      script = document.createElement("script");
      script.src = absolute;
      script.async = true;
      script.dataset.musicLazy = label;
      script.dataset.musicLazyState = "loading";
      document.head.appendChild(script);
    }
    return withTimeout(
      new Promise((resolve, reject) => {
        script.addEventListener(
          "load",
          () => {
            script.dataset.musicLazyState = "loaded";
            resolve();
          },
          { once: true }
        );
        script.addEventListener(
          "error",
          () => {
            script.dataset.musicLazyState = "error";
            reject(new Error(`${label} 加载失败`));
          },
          { once: true }
        );
      }),
      `${label} 加载超时`
    )
      .catch((error) => {
        if (script.dataset.musicLazyState === "loading") {
          script.dataset.musicLazyState = "timeout";
        }
        throw error;
      })
      .then(() => {
        if (!ready()) throw new Error(`${label} 未初始化`);
      });
  };

  const loadLibraries = () => {
    if (librariesPromise) return librariesPromise;
    const site = readSiteConfig();
    const cdn = site.cdn || {};
    librariesPromise = (async () => {
      // 样式先到位，避免 APlayer 挂载时无样式闪烁
      await ensureStylesheet(cdn.aplayer_css);
      await ensureScript(cdn.aplayer_js, () => typeof window.APlayer === "function", "APlayer");
      await ensureScript(
        cdn.meting_js,
        () => Boolean(window.customElements && window.customElements.get("meting-js")),
        "Meting"
      );
      if (site.meting_api) window.meting_api = site.meting_api;
    })().catch((error) => {
      librariesPromise = null;
      throw error;
    });
    return librariesPromise;
  };

  /* ------------------------------------------------------------
     占位胶囊状态：idle / loading / ready / error
     ------------------------------------------------------------ */

  const setPhase = (current, phase) => {
    const previous = current.phase;
    current.phase = phase;
    current.dock.dataset.musicState = phase;
    if (current.hitarea) {
      if (phase === "loading") current.hitarea.setAttribute("aria-busy", "true");
      else current.hitarea.removeAttribute("aria-busy");
    }
    if (current.status && previous !== phase) {
      current.status.textContent =
        phase === "loading" ? "歌单加载中" : phase === "error" ? "音乐加载失败，可以再点一次重试" : "";
    }
  };

  const cleanupPlayer = (current) => {
    const meting = current.meting || current.dock.querySelector("meting-js");
    if (meting) {
      // Meting 2.0.2 的 disconnectedCallback 会在 aplayer 还没创建时直接调用
      // this.aplayer.destroy()，先置 lock 跳过它，再移除元素重试。
      meting.lock = "true";
      const aplayer = meting.aplayer;
      if (aplayer && typeof aplayer.destroy === "function") {
        try {
          aplayer.destroy();
        } catch (error) {
          console.warn("Music player could not be destroyed:", error);
        }
      }
      meting.remove();
    }
    current.meting = null;
    current.aplayer = null;
    current.rendered = false;
    current.activeIndex = -1;
    current.items.replaceChildren();
    current.count.textContent = "";
    current.empty.hidden = false;
    current.empty.textContent = "歌单加载中…";
    setOpen(current, false);
  };

  const fail = (current, error) => {
    window.clearTimeout(current.waitTimer);
    current.waitTimer = 0;
    current.autoPlay = false;
    setPhase(current, "error");
    current.empty.textContent = "歌单暂时加载失败，可以再点一次重试";
    if (error) console.warn("[music] 播放器加载失败:", error);
  };

  const createPlayer = (current) => {
    const site = readSiteConfig();
    const capsule = site.capsule || {};
    const meting = document.createElement("meting-js");
    const set = (name, value) => {
      if (value !== undefined && value !== null && value !== "") meting.setAttribute(name, String(value));
    };
    // 与原模板 <meting-js> 的属性保持一致
    set("id", capsule.id);
    set("server", capsule.server || "netease");
    set("type", capsule.type || "playlist");
    meting.setAttribute("mutex", "true");
    set("volume", capsule.volume ?? 0.8);
    meting.setAttribute("preload", "none");
    meting.setAttribute("theme", "var(--efu-main)");
    meting.setAttribute("data-lrctype", "0");
    meting.setAttribute("order", "random");

    current.meting = meting;
    current.panel.parentNode.insertBefore(meting, current.panel);
  };

  const startLoad = (current) => {
    if (state !== current || !current.dock.isConnected) return;
    if (current.phase === "loading" || current.phase === "ready") return;

    if (current.meting || current.aplayer) cleanupPlayer(current);
    current.autoPlay = true;
    current.waitAttempts = 0;
    current.empty.textContent = "歌单加载中…";
    setPhase(current, "loading");

    loadLibraries()
      .then(() => {
        if (state !== current || !current.dock.isConnected || current.phase !== "loading") return;
        try {
          createPlayer(current);
        } catch (error) {
          fail(current, error);
          return;
        }
        ensurePlayer(current);
      })
      .catch((error) => {
        if (state === current) fail(current, error);
      });
  };

  /* ------------------------------------------------------------
     歌单面板渲染（沿用原有交互）
     ------------------------------------------------------------ */

  const syncActive = (current, force = false, reveal = false) => {
    const aplayer = current.aplayer;
    if (!aplayer || !current.rendered) return;

    const index = Number(aplayer.list?.index ?? -1);
    if (!force && index === current.activeIndex) return;

    const previous = current.activeIndex;
    current.activeIndex = index;
    const buttons = current.items.querySelectorAll(ITEM_SELECTOR);
    let activeButton = null;

    buttons.forEach((button, buttonIndex) => {
      const active = buttonIndex === index;
      button.classList.toggle("is-active", active);
      if (active) {
        button.setAttribute("aria-current", "true");
        activeButton = button;
      } else {
        button.removeAttribute("aria-current");
      }
    });

    if (reveal && activeButton && previous !== index && previous >= 0) {
      activeButton.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  };

  const renderTracks = (current) => {
    const aplayer = current.aplayer;
    const audios = aplayer?.list?.audios;
    if (!Array.isArray(audios) || audios.length === 0) return false;

    const fragment = document.createDocumentFragment();

    audios.forEach((audio, index) => {
      const title = cleanText(audio?.name, "未知歌曲");
      const artist = cleanText(audio?.artist, "未知歌手");

      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = ITEM_SELECTOR.slice(1);
      button.dataset.index = String(index);
      button.title = `${title} - ${artist}`;
      button.setAttribute("aria-label", `播放第 ${index + 1} 首：${title} - ${artist}`);

      const number = document.createElement("span");
      number.className = "music-playlist-number";
      number.setAttribute("aria-hidden", "true");
      number.textContent = String(index + 1).padStart(2, "0");

      const text = document.createElement("span");
      text.className = "music-playlist-text";

      const name = document.createElement("span");
      name.className = "music-playlist-name";
      name.textContent = title;

      const artistElement = document.createElement("span");
      artistElement.className = "music-playlist-artist";
      artistElement.textContent = artist;

      const bars = document.createElement("span");
      bars.className = "music-playlist-bars";
      bars.setAttribute("aria-hidden", "true");
      bars.append(document.createElement("i"), document.createElement("i"), document.createElement("i"));

      text.append(name, artistElement);
      button.append(number, text, bars);
      item.append(button);
      fragment.append(item);
    });

    current.items.replaceChildren(fragment);
    current.count.textContent = `${audios.length} 首`;
    current.empty.hidden = true;
    current.rendered = true;
    current.activeIndex = -1;
    syncActive(current, true);
    return true;
  };

  const setOpen = (current, open) => {
    if (current.panel.hidden === !open) return;

    current.panel.hidden = !open;
    current.toggle.setAttribute("aria-expanded", String(open));
    current.dock.classList.toggle("playlist-open", open);

    if (open) {
      syncActive(current, true);
    }
  };

  const syncPlaybackState = (current) => {
    if (state !== current || !current.dock.isConnected) return;
    const audio = current.aplayer?.audio;
    if (!audio) return;

    const playing = !audio.paused && !audio.ended;
    const api = window.Solitude;
    if (typeof api?.syncMusicState === "function") {
      api.syncMusicState(playing);
      return;
    }

    current.dock.classList.toggle("playing", playing);
    if (playing) current.dock.classList.add("stretch");
  };

  const renderTracksFor = (current, aplayer) => {
    if (!aplayer || !Array.isArray(aplayer.list?.audios) || aplayer.list.audios.length === 0) {
      return false;
    }

    current.aplayer = aplayer;
    if (!renderTracks(current)) {
      current.aplayer = null;
      return false;
    }

    if (!current.panel.hidden) syncActive(current, true);
    return true;
  };

  const onPlayerReady = (current) => {
    window.clearTimeout(current.waitTimer);
    current.waitTimer = 0;
    setPhase(current, "ready");

    const api = window.Solitude;
    try {
      if (typeof api?.musicBind === "function") api.musicBind();
    } catch (error) {
      console.warn("Music capsule could not bind events:", error);
    }

    if (!current.autoPlay) return;
    current.autoPlay = false;
    try {
      // 用户刚刚点击过播放按钮；浏览器允许时会直接出声，不允许时 APlayer
      // 会自行回退到暂停态，播放器保持可见，再点一次即可播放。
      current.aplayer.play();
    } catch (error) {
      console.warn("Music autoplay was rejected:", error);
    }
    window.setTimeout(() => syncPlaybackState(current), 0);
    window.setTimeout(() => syncPlaybackState(current), 200);
    window.setTimeout(() => syncPlaybackState(current), 600);
  };

  const ensurePlayer = (current) => {
    if (state !== current || !current.dock.isConnected) return;
    if (current.aplayer) return;
    if (current.phase !== "loading") return;

    window.clearTimeout(current.waitTimer);
    current.waitTimer = 0;
    const meting = current.meting || current.dock.querySelector("meting-js");
    const aplayer = meting?.aplayer;
    if (renderTracksFor(current, aplayer)) {
      onPlayerReady(current);
      return;
    }

    current.waitAttempts += 1;
    if (current.waitAttempts >= WAIT_MAX_ATTEMPTS) {
      fail(current, new Error("等待歌单超时"));
      return;
    }
    current.waitTimer = window.setTimeout(() => ensurePlayer(current), WAIT_INTERVAL);
  };

  const initDock = (dock) => {
    const hitarea = dock.querySelector(".music-capsule-hitarea");
    const status = dock.querySelector(".music-progress-status");
    const toggle = dock.querySelector("#music-list-toggle");
    const panel = dock.querySelector("#music-playlist");
    const close = dock.querySelector("#music-playlist-close");
    const items = dock.querySelector("#music-playlist-items");
    const body = dock.querySelector("#music-playlist-body");
    const count = dock.querySelector("#music-playlist-count");
    const empty = dock.querySelector("#music-playlist-empty");

    if (!hitarea || !toggle || !panel || !close || !items || !body || !count || !empty) {
      return null;
    }

    const current = {
      dock,
      hitarea,
      status,
      toggle,
      panel,
      close,
      items,
      body,
      count,
      empty,
      phase: "idle",
      meting: null,
      aplayer: null,
      rendered: false,
      activeIndex: -1,
      waitAttempts: 0,
      waitTimer: 0,
      autoPlay: false,
    };

    // 播放器就绪前，整个胶囊都只是“触发加载”的按钮：截住点击，
    // 不让主题的 handleMusicClick / musicToggle 去碰还不存在的 APlayer。
    dock.addEventListener(
      "click",
      (event) => {
        if (current.phase === "ready") return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (current.phase === "idle" || current.phase === "error") startLoad(current);
      },
      true
    );

    toggle.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      setOpen(current, current.panel.hidden);
      ensurePlayer(current);
    });

    close.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      setOpen(current, false);
      toggle.focus({ preventScroll: true });
    });

    items.addEventListener("click", (event) => {
      const button = event.target instanceof Element ? event.target.closest(ITEM_SELECTOR) : null;
      if (!button || !items.contains(button)) return;

      event.preventDefault();
      event.stopPropagation();

      const aplayer = current.aplayer;
      if (!aplayer) return;

      const index = Number(button.dataset.index);
      const total = aplayer.list?.audios?.length ?? 0;
      if (!Number.isInteger(index) || index < 0 || index >= total) return;

      try {
        aplayer.list.switch(index);
        const playback = aplayer.play();
        if (playback && typeof playback.catch === "function") playback.catch(() => {});
      } catch (error) {
        console.warn("Music playlist could not switch tracks:", error);
      }

      syncActive(current, true);
      window.setTimeout(() => syncPlaybackState(current), 0);
      window.setTimeout(() => syncPlaybackState(current), 150);
      window.setTimeout(() => syncPlaybackState(current), 400);
    });

    return current;
  };

  /* ------------------------------------------------------------
     接管主题的音乐入口：控制台唱片、右键菜单、快捷键、脚本调用
     ------------------------------------------------------------ */

  const wrapMusicApi = () => {
    const api = window.Solitude;
    if (!api || typeof api.musicToggle !== "function") return;

    if (!api.musicToggle.__musicLazyWrapped) {
      const originalToggle = api.musicToggle;
      const wrappedToggle = function (...args) {
        const current = state;
        if (current && current.phase !== "ready") {
          if (current.phase === "idle" || current.phase === "error") startLoad(current);
          return;
        }
        return originalToggle.apply(this, args);
      };
      wrappedToggle.__musicLazyWrapped = true;
      api.musicToggle = wrappedToggle;
    }

    ["musicSkipBack", "musicSkipForward"].forEach((name) => {
      const original = api[name];
      if (typeof original !== "function" || original.__musicLazyWrapped) return;
      const wrapped = function (...args) {
        const current = state;
        if (current && current.phase !== "ready") {
          if (current.phase === "idle" || current.phase === "error") startLoad(current);
          return;
        }
        return original.apply(this, args);
      };
      wrapped.__musicLazyWrapped = true;
      api[name] = wrapped;
    });
  };

  const ensureDock = () => {
    wrapMusicApi();
    const dock = document.getElementById(DOCK_ID);
    if (!dock) return;
    if (state && state.dock === dock) return;

    if (state) window.clearTimeout(state.waitTimer);
    const current = initDock(dock);
    if (!current) return;

    state = current;
  };

  document.addEventListener(
    "pointerdown",
    (event) => {
      const current = state;
      if (!current || current.panel.hidden) return;
      if (event.target instanceof Node && current.dock.contains(event.target)) return;
      setOpen(current, false);
    },
    true
  );

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const current = state;
    if (!current || current.panel.hidden) return;

    const focusWasInPanel = document.activeElement instanceof Node && current.panel.contains(document.activeElement);
    setOpen(current, false);
    if (focusWasInPanel) current.toggle.focus({ preventScroll: true });
  });

  window.setInterval(() => {
    ensureDock();
    const current = state;
    if (!current || !current.dock.isConnected) return;
    const audio = current.aplayer?.audio;
    if (audio && (!audio.paused && !audio.ended) !== current.dock.classList.contains("playing")) {
      syncPlaybackState(current);
    }
    if (!current.panel.hidden) syncActive(current, false, true);
  }, 400);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", ensureDock, { once: true });
  } else {
    ensureDock();
  }
})();
