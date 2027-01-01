/* 右上角假广告彩蛋：访客停留约 30 秒才出现，点“可以”或“好的”都会上当，两秒后收回。?prank=1 可立即预览。 */
(function () {
  "use strict";

  var STORAGE_KEY = "tink-ad-prank-shown";
  var RETRACT_DELAY = 2000;
  var RETRACT_ANIMATION = 520;

  var force = false;
  try {
    var params = new URLSearchParams(window.location.search);
    force = params.get("prank") === "1" || params.get("adprank") === "1";
  } catch (e) {}

  var SHOW_DELAY = force ? 800 : 30000;

  function alreadyShown() {
    try {
      return sessionStorage.getItem(STORAGE_KEY) === "1";
    } catch (e) {
      return false;
    }
  }

  function markShown() {
    try {
      sessionStorage.setItem(STORAGE_KEY, "1");
    } catch (e) {}
  }

  if (!force && alreadyShown()) return;

  var CAT_SVG =
    '<svg viewBox="0 0 200 116" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">' +
    '<path d="M58 37 C49 28 40 15 38 5 C52 8 68 17 79 27 Z" fill="#F0AD67" stroke="#24313C" stroke-width="3.4" stroke-linejoin="round"/>' +
    '<path d="M52 29 C47 23 43 16 42 11 C48 13 56 17 63 22 Z" fill="#F7BEB0"/>' +
    '<path d="M142 37 C151 28 160 15 162 5 C148 8 132 17 121 27 Z" fill="#F0AD67" stroke="#24313C" stroke-width="3.4" stroke-linejoin="round"/>' +
    '<path d="M148 29 C153 23 157 16 158 11 C152 13 144 17 137 22 Z" fill="#F7BEB0"/>' +
    '<path d="M100 18 C73 18 50 29 45 46 C41 61 57 70 78 72 C90 74 110 74 122 72 C143 70 159 61 155 46 C150 29 127 18 100 18 Z" fill="#F3B673" stroke="#24313C" stroke-width="3.4" stroke-linejoin="round"/>' +
    '<path d="M84 22 C86 29 86 34 83 39 M100 20 L100 35 M116 22 C114 29 114 34 117 39" stroke="#C97738" stroke-width="4.6" stroke-linecap="round" fill="none"/>' +
    '<ellipse cx="84" cy="55" rx="23" ry="15" fill="#FFF4E3"/>' +
    '<ellipse cx="116" cy="55" rx="23" ry="15" fill="#FFF4E3"/>' +
    '<ellipse cx="100" cy="62" rx="18" ry="10" fill="#FFF4E3"/>' +
    '<ellipse cx="57" cy="55" rx="9" ry="5.4" fill="#EF8D82" opacity=".42"/>' +
    '<ellipse cx="143" cy="55" rx="9" ry="5.4" fill="#EF8D82" opacity=".42"/>' +
    '<g class="tk-adprank__eyes-open">' +
    '<ellipse cx="77" cy="42.5" rx="6.6" ry="8.2" fill="#26323C"/>' +
    '<ellipse cx="123" cy="42.5" rx="6.6" ry="8.2" fill="#26323C"/>' +
    '<circle cx="74.8" cy="39.5" r="2.1" fill="#FFF9EE"/>' +
    '<circle cx="120.8" cy="39.5" r="2.1" fill="#FFF9EE"/>' +
    '</g>' +
    '<g class="tk-adprank__eyes-happy">' +
    '<path d="M68 44 Q77 35 86 44 M114 44 Q123 35 132 44" fill="none" stroke="#26323C" stroke-width="4.2" stroke-linecap="round"/>' +
    '</g>' +
    '<path d="M93.5 52 Q100 48.5 106.5 52 Q106 58 100 62 Q94 58 93.5 52 Z" fill="#E78181" stroke="#24313C" stroke-width="2.2" stroke-linejoin="round"/>' +
    '<path d="M100 61 Q100 66.5 92 66.5 M100 61 Q100 66.5 108 66.5" fill="none" stroke="#24313C" stroke-width="2.5" stroke-linecap="round"/>' +
    '<path d="M62 53 L38 48 M62 59 L36 60 M138 53 L162 48 M138 59 L164 60" fill="none" stroke="#24313C" stroke-width="2.2" stroke-linecap="round" opacity=".72"/>' +
    '<path d="M47 74 C47 64 53 58 62 58 L70 59 C77 62 80 70 80 78 L80 87 C80 97 71 102 61 101 C52 100 46 92 46 83 Z" fill="#FFF4E3" stroke="#24313C" stroke-width="3.4" stroke-linejoin="round"/>' +
    '<path d="M153 74 C153 64 147 58 138 58 L130 59 C123 62 120 70 120 78 L120 87 C120 97 129 102 139 101 C148 100 154 92 154 83 Z" fill="#FFF4E3" stroke="#24313C" stroke-width="3.4" stroke-linejoin="round"/>' +
    '<path d="M56 88 L56 96 M64 89 L64 98 M72 89 L72 97 M144 88 L144 96 M136 89 L136 98 M128 89 L128 97" fill="none" stroke="#24313C" stroke-width="2" stroke-linecap="round" opacity=".55"/>' +
    "</svg>";

  function mount() {
    if (document.getElementById("tk-adprank")) return;

    var root = document.createElement("div");
    root.id = "tk-adprank";
    root.className = "tk-adprank";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "false");
    root.setAttribute("aria-live", "polite");
    root.setAttribute("aria-label", "一个不太正经的弹窗");
    root.innerHTML =
      '<div class="tk-adprank__cat" aria-hidden="true">' + CAT_SVG + "</div>" +
      '<div class="tk-adprank__stage">' +
      '  <div class="tk-adprank__ask">' +
      '    <p class="tk-adprank__question">我可以弹一个广告吗</p>' +
      '    <div class="tk-adprank__actions">' +
      '      <button class="tk-adprank__btn" type="button" data-choice="yes">可以</button>' +
      '      <button class="tk-adprank__btn" type="button" data-choice="ok">好的</button>' +
      "    </div>" +
      "  </div>" +
      '  <div class="tk-adprank__punch" role="status">' +
      '    <p class="tk-adprank__punchline">我怎么会让你看广告呢?嘻嘻嘻,<br>报告tink老大,<em>又骗到一个</em></p>' +
      "  </div>" +
      "</div>";
    document.body.appendChild(root);

    var buttons = root.querySelectorAll(".tk-adprank__btn");
    var retractTimer = null;
    var shown = false;

    function dismiss() {
      if (!shown || root.classList.contains("is-hiding")) return;
      if (retractTimer) clearTimeout(retractTimer);
      root.classList.remove("is-show");
      root.classList.add("is-hiding");
      setTimeout(function () {
        if (root.parentNode) root.parentNode.removeChild(root);
      }, RETRACT_ANIMATION);
    }

    function reveal() {
      if (root.classList.contains("is-revealed")) return;
      root.classList.add("is-revealed");
      for (var i = 0; i < buttons.length; i++) buttons[i].disabled = true;
      retractTimer = setTimeout(dismiss, RETRACT_DELAY);
    }

    for (var i = 0; i < buttons.length; i++) {
      buttons[i].addEventListener("click", reveal);
    }

    document.addEventListener("keydown", function onKey(e) {
      if (e.key === "Escape" && root.parentNode && shown) {
        dismiss();
        document.removeEventListener("keydown", onKey);
      }
    });

    setTimeout(function () {
      if (!root.parentNode) return;
      shown = true;
      root.classList.add("is-show");
      if (!force) markShown();
    }, SHOW_DELAY);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
