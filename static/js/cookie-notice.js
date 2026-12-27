(function () {
  var OK_KEY = "cookie-ok";

  function start() {
    if (document.getElementById("cookie-modal")) return;
    if (localStorage.getItem(OK_KEY)) return;

    var modal = document.createElement("div");
    modal.id = "cookie-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-live", "polite");
    modal.setAttribute("aria-label", "Cookie 使用提示");
    modal.innerHTML =
      '<div class="cookie-summary">' +
      "本站使用少量 Cookie 与浏览器本地存储，仅用于主题记忆等站内功能，不用于广告追踪。" +
      "</div>" +
      '<div class="cookie-body">' +
      "<p>您好，感谢您访问本站！为了提供更便捷的体验，如记住您的主题偏好等功能，本站会使用少量 Cookie 及浏览器本地存储。这些数据仅用于站内功能正常运行，不会被用于广告追踪，也不会出售给任何第三方。</p>" +
      "<p>您可以随时在浏览器设置中管理或禁用 Cookies，具体操作方法可参考浏览器的帮助文档。我们尊重您的选择，并承诺保护您的隐私。</p>" +
      "<p><strong>关于第三方服务：</strong></p>" +
      "<p>本站使用 Cloudflare、CDN 服务、以及 Waline 评论系统。这些服务可能会设置必要的技术性 Cookie，以保障验证与评论功能正常。它们的使用受其自身隐私政策的约束。</p>" +
      "<p>如果您同意我们使用 Cookie，即可正常使用本站各项功能。如果您选择禁用 Cookies，部分功能(如评论、主题记忆)可能无法使用，但浏览文章不受影响。</p>" +
      "<p>我们承诺严格遵循隐私政策处理所有 Cookie 信息，确保您的个人信息安全。</p>" +
      "</div>" +
      '<div class="cookie-foot">' +
      '<button type="button" class="btn btn--ghost" id="cookie-more" aria-expanded="false">详情</button>' +
      '<button type="button" class="btn" id="cookie-ok">可以</button>' +
      "</div>";
    document.body.appendChild(modal);

    var more = modal.querySelector("#cookie-more");
    var ok = modal.querySelector("#cookie-ok");
    more.addEventListener("click", function () {
      var open = modal.classList.toggle("is-open");
      more.textContent = open ? "收起" : "详情";
      more.setAttribute("aria-expanded", open ? "true" : "false");
    });
    ok.addEventListener("click", function () {
      localStorage.setItem(OK_KEY, "1");
      modal.classList.add("is-hide");
      setTimeout(function () {
        modal.classList.remove("is-show", "is-hide");
      }, 320);
    });

    setTimeout(function () {
      if (!localStorage.getItem(OK_KEY)) modal.classList.add("is-show");
    }, 500);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
