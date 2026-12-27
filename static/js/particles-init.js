(function () {
  function init() {
    if (!window.particlesJS) return;
    if (document.getElementById("particles-js")) return;
    var holder = document.createElement("div");
    holder.id = "particles-js";
    holder.setAttribute("aria-hidden", "true");
    document.body.insertBefore(holder, document.body.firstChild);
    window.particlesJS.load("particles-js", "/js/particlesjs-config.json", function () {});
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
