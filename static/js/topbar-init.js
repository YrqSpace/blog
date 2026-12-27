(function () {
  var topbar = window.topbar;
  if (!topbar) return;

  // 旧站同款：进度条从白色渐变到蓝色
  topbar.config({
    barColors: {
      "0": "rgba(255, 255, 255, 1)",
      "1.0": "rgba(0, 149, 234, 1)"
    }
  });

  var MIN_VISIBLE_MS = 520;
  var shownAt = 0;
  var hideTimer = null;
  var bodyWatcher = null;
  var initialPending = document.readyState !== "complete";
  var pjaxPending = false;

  function show() {
    if (!shownAt) shownAt = performance.now();
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
    topbar.show();
  }

  function hide() {
    if (!shownAt) return;
    var remaining = Math.max(0, MIN_VISIBLE_MS - (performance.now() - shownAt));
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(function () {
      hideTimer = null;
      shownAt = 0;
      topbar.hide();
    }, remaining);
  }

  // 首次进入页面时从解析出 body 就开始显示，整页资源加载完后收起。
  function stopWatchingBody() {
    if (bodyWatcher) {
      clearInterval(bodyWatcher);
      bodyWatcher = null;
    }
  }

  function showInitial() {
    if (!initialPending) {
      stopWatchingBody();
      return;
    }
    if (!document.body) return;
    stopWatchingBody();
    show();
  }

  if (document.body) showInitial();
  else bodyWatcher = setInterval(showInitial, 16);

  window.addEventListener("load", function () {
    var fallbackNeeded = initialPending && !shownAt && !pjaxPending;
    initialPending = false;
    stopWatchingBody();
    if (fallbackNeeded) show();
    if (!pjaxPending) hide();
  }, { once: true });

  document.addEventListener("pjax:send", function () {
    pjaxPending = true;
    show();
  });

  document.addEventListener("pjax:complete", function () {
    pjaxPending = false;
    if (!initialPending) hide();
  });
})();
