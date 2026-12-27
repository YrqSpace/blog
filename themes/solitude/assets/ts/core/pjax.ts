import { Solitude } from "./api";

const rerunPjaxScripts = () => {
  document.querySelectorAll<HTMLScriptElement>("script[data-pjax]").forEach((item) => {
    const replacement = document.createElement("script");
    Array.from(item.attributes).forEach((attribute) => replacement.setAttribute(attribute.name, attribute.value));
    replacement.textContent = item.textContent || "";
    item.replaceWith(replacement);
  });
};

const closePersistentOverlays = () => {
  document.body.style.overflow = "";
  document.getElementById("sidebar-menus")?.classList.remove("open");
  const menuMask = document.getElementById("menu-mask");
  if (menuMask) menuMask.style.display = "none";
  document.getElementById("console")?.classList.remove("show");
  const searchMask = document.getElementById("search-mask");
  const searchDialog = document.querySelector<HTMLElement>("#local-search .search-dialog, #algolia-search .search-dialog");
  if (searchMask) searchMask.style.display = "none";
  if (searchDialog) searchDialog.style.display = "none";
  document.documentElement.classList.remove("search-open");
};

const syncHead = async (incoming: Document) => {
  const nextDescription = incoming.querySelector('meta[name="description"]');
  const currentDescription = document.querySelector('meta[name="description"]');
  if (nextDescription && currentDescription && !currentDescription.isEqualNode(nextDescription)) {
    currentDescription.replaceWith(document.importNode(nextDescription, true));
  }

  const nextCanonical = incoming.querySelector('link[rel="canonical"]');
  const currentCanonical = document.querySelector('link[rel="canonical"]');
  if (nextCanonical && currentCanonical) {
    currentCanonical.replaceWith(document.importNode(nextCanonical, true));
  }

  // Article properties and image metadata can vary in number between pages.
  const metaSelector = 'meta[property^="og:"], meta[property^="article:"]';
  document.head.querySelectorAll(metaSelector).forEach((tag) => tag.remove());
  incoming.head.querySelectorAll(metaSelector).forEach((tag) => document.head.appendChild(document.importNode(tag, true)));

  // Per-page stylesheets. Swup only replaces its body containers, so the
  // data-solitude-style slots in <head> need to be synced here.
  const currentStyles = new Map<string, Element>();
  document.querySelectorAll("[data-solitude-style]").forEach((el) => {
    currentStyles.set(el.getAttribute("data-solitude-style") || "", el);
  });
  for (const incomingStyle of Array.from(incoming.querySelectorAll("[data-solitude-style]"))) {
    const slot = incomingStyle.getAttribute("data-solitude-style") || "";
    const currentStyle = currentStyles.get(slot);
    if (!currentStyle) {
      document.head.appendChild(document.importNode(incomingStyle, true));
      continue;
    }
    if (currentStyle.isEqualNode(incomingStyle) && (!(currentStyle instanceof HTMLLinkElement) || currentStyle.sheet)) {
      continue;
    }
    const nextStyle = document.importNode(incomingStyle, true);
    if (nextStyle instanceof HTMLLinkElement) {
      await new Promise<void>((resolve) => {
        const done = () => resolve();
        nextStyle.addEventListener("load", done, { once: true });
        nextStyle.addEventListener("error", done, { once: true });
        currentStyle.replaceWith(nextStyle);
        window.setTimeout(done, 3000);
      });
    } else {
      currentStyle.replaceWith(nextStyle);
    }
  }

  // The per-page configuration lives in <head>, so it can't be a swup container.
  for (const id of ["site-config", "config-diff"]) {
    const next = incoming.getElementById(id);
    const current = document.getElementById(id);
    if (next && current) current.replaceWith(document.importNode(next, true));
  }
};

const OFFLINE_NOTICE_ID = "solitude-offline-notice";

const hideOfflineNotice = () => {
  document.getElementById(OFFLINE_NOTICE_ID)?.remove();
};

const showOfflineNotice = (target: string) => {
  hideOfflineNotice();
  const notice = document.createElement("div");
  notice.id = OFFLINE_NOTICE_ID;
  notice.setAttribute("role", "alertdialog");
  notice.setAttribute("aria-modal", "true");
  notice.setAttribute("aria-labelledby", `${OFFLINE_NOTICE_ID}-title`);
  notice.innerHTML = [
    '<div class="solitude-offline-card">',
    '  <span class="solitude-offline-icon" aria-hidden="true">!</span>',
    `  <strong id="${OFFLINE_NOTICE_ID}-title">哎呀，本站暂时失联了</strong>`,
    "  <p>这不是你的问题，是本站服务器暂时连不上。</p>",
    '  <p class="solitude-offline-hint">请稍等一会儿，再试一次。</p>',
    '  <button type="button" class="solitude-offline-retry">再试一次</button>',
    "</div>",
  ].join("");
  document.body.appendChild(notice);
  const retry = notice.querySelector<HTMLButtonElement>(".solitude-offline-retry");
  retry?.addEventListener("click", () => {
    hideOfflineNotice();
    if (target) swupNavigate(target);
    else window.location.reload();
  });
  retry?.focus({ preventScroll: true });
};

const swupNavigate = (url: string) => {
  const instance = (Solitude.pjax as any)?.swup;
  if (instance?.navigate) instance.navigate(url);
  else window.location.assign(url);
};

const initPjax = () => {
  const SwupConstructor = (window as any).Swup;
  if (!SwupConstructor || Solitude.pjax) return;

  const swup = new SwupConstructor({
    containers: ["#body-wrap", ".rs_show", ".rs_hide"],
    linkSelector: 'a:not([target="_blank"]):not([data-no-pjax]):not([data-no-swup])',
    cache: true,
    native: false,
    animateHistoryBrowsing: false,
    timeout: 10000,
  });

  // Keep the calls the rest of the theme makes to Solitude.pjax working.
  Solitude.pjax = {
    swup,
    navigate: (url: string) => swup.navigate(url),
    loadUrl: (url: string) => swup.navigate(url),
    refresh: () => {},
  };

  swup.hooks.on("visit:start", (visit: any) => {
    hideOfflineNotice();
    visit.meta.previousHistory = {
      state: window.history.state,
      url: window.location.href,
      index: (swup as any).currentHistoryIndex,
    };
    document.dispatchEvent(new Event("pjax:send", { bubbles: true }));
  });

  swup.hooks.on(
    "content:replace",
    async (visit: any) => {
      if (visit.to?.document) await syncHead(visit.to.document);
    },
    { before: true }
  );

  swup.hooks.on("visit:end", () => {
    // 本地搜索等模块是在 window 上监听 pjax:complete 的，事件必须冒泡。
    document.dispatchEvent(new Event("pjax:complete", { bubbles: true }));
  });

  // 默认行为是直接 window.location 跳过去，站点挂了就会变成浏览器的错误页。
  // 改成留在原页面，弹一个说明“是本站的问题”的提示，并支持原地重试。
  swup.hooks.on(
    "visit:fail",
    (visit: any, args: any) => {
      window.topbar?.hide();
      const historyMeta = visit.meta?.previousHistory;
      if (!visit.history?.popstate && historyMeta) {
        window.history.replaceState(historyMeta.state, "", historyMeta.url);
        (swup as any).currentHistoryIndex = historyMeta.index;
        const LocationCtor = (swup as any).location?.constructor;
        if (LocationCtor) (swup as any).location = new LocationCtor(historyMeta.url);
      }
      const target = (visit.to?.url || "") + (visit.to?.hash || "");
      showOfflineNotice(target);
      console.error("[solitude] navigation failed:", args?.error);
    },
    { replace: true }
  );

  rerunPjaxScripts();
  document.addEventListener("pjax:send", () => {
    closePersistentOverlays();
    document.dispatchEvent(new CustomEvent("solitude:beforeNavigate"));
    Solitude.disposePage?.();
    Object.values((window.globalFn as any)?.pjax || {}).forEach((dispose: any) => dispose?.());
    if (window.globalFn) (window.globalFn as any).pjax = {};
  });
  document.addEventListener("pjax:complete", async () => {
    await Solitude.refresh?.();
    rerunPjaxScripts();
    if (Solitude.config.lazyload.enable) window.lazyLoadInstance?.update?.();
    document.dispatchEvent(new CustomEvent("solitude:afterNavigate", { detail: { page: Solitude.page } }));
  });
};

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initPjax, { once: true });
else initPjax();
