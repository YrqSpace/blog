(() => {
  "use strict";

  const DOCK_ID = "nav-music";
  const ITEM_SELECTOR = ".music-playlist-item";
  let state = null;

  const cleanText = (value, fallback) => {
    const text = String(value ?? "").replace(/\s+/g, " ").trim();
    return text || fallback;
  };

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

  const ensurePlayer = (current) => {
    if (state !== current || !current.dock.isConnected) return;
    if (current.aplayer) return;

    window.clearTimeout(current.waitTimer);
    current.waitTimer = 0;
    const aplayer = current.dock.querySelector("meting-js")?.aplayer;
    if (renderTracksFor(current, aplayer)) return;

    current.waitAttempts += 1;
    if (current.waitAttempts === 80) {
      current.empty.textContent = "歌单暂时加载失败，可以刷新页面再试试";
    }
    if (current.waitAttempts < 300) {
      current.waitTimer = window.setTimeout(() => ensurePlayer(current), 200);
    }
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

  const initDock = (dock) => {
    const toggle = dock.querySelector("#music-list-toggle");
    const panel = dock.querySelector("#music-playlist");
    const close = dock.querySelector("#music-playlist-close");
    const items = dock.querySelector("#music-playlist-items");
    const body = dock.querySelector("#music-playlist-body");
    const count = dock.querySelector("#music-playlist-count");
    const empty = dock.querySelector("#music-playlist-empty");
    const meting = dock.querySelector("meting-js");

    if (!toggle || !panel || !close || !items || !body || !count || !empty || !meting) {
      return null;
    }

    const current = {
      dock,
      toggle,
      panel,
      close,
      items,
      body,
      count,
      empty,
      aplayer: null,
      rendered: false,
      activeIndex: -1,
      waitAttempts: 0,
      waitTimer: 0,
    };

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

  const ensureDock = () => {
    const dock = document.getElementById(DOCK_ID);
    if (!dock) return;
    if (state && state.dock === dock) return;

    if (state) window.clearTimeout(state.waitTimer);
    const current = initDock(dock);
    if (!current) return;

    state = current;
    ensurePlayer(current);
  };

  document.addEventListener("pointerdown", (event) => {
    const current = state;
    if (!current || current.panel.hidden) return;
    if (event.target instanceof Node && current.dock.contains(event.target)) return;
    setOpen(current, false);
  }, true);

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
