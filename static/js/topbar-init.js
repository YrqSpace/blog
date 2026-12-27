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

  document.addEventListener("pjax:send", function () {
    topbar.show();
  });

  document.addEventListener("pjax:complete", function () {
    topbar.hide();
  });
})();
