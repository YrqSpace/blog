---
title: 搜索
comment: false
---

<p class="search-page-hint">按 Ctrl + K 或点右上角的放大镜，随时搜索本站文章。</p>

<script data-pjax>
(function () {
  function getTerm() {
    try {
      var p = new URLSearchParams(window.location.search);
      return p.get("keyword") || p.get("q") || "";
    } catch (e) { return ""; }
  }

  function open() {
    var path = location.pathname.replace(/\/+$/, "");
    if (!path.endsWith("/search")) return;
    if (!window.Solitude || typeof window.Solitude.openSearch !== "function") {
      return false;
    }

    window.Solitude.openSearch();

    var term = getTerm();
    if (!term) return true;

    var input = document.getElementById("search-input");
    if (input && input.value !== term) {
      input.value = term;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      try { input.focus(); } catch (e) {}
    }
    return true;
  }

  var tries = 0;
  (function wait() {
    if (open()) return;
    if (tries++ < 50) setTimeout(wait, 100);
  })();
})();
</script>
