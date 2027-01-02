(function () {
  var SUBSCRIBE_URL = "https://github.com/YrqSpace/YrqSpace.github.io/issues/1";
  var SHOWN_KEY = "welcome-shown";

  function alreadyShown() {
    try { return sessionStorage.getItem(SHOWN_KEY) === "1"; } catch (e) { return false; }
  }

  function markShown() {
    try { sessionStorage.setItem(SHOWN_KEY, "1"); } catch (e) {}
  }

  function showPlace(el) {
    if (!el) return;
    var CACHE_KEY = "welcome-place";
    try {
      var cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
      if (cached && cached.ts && Date.now() - cached.ts < 24 * 3600 * 1000 && cached.place) {
        el.textContent = cached.place;
        return;
      }
    } catch (e) {}

    function clean(s) { return (s || "").replace(/[市省]$/, "").trim(); }
    function save(place) {
      el.textContent = place;
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ place: place, ts: Date.now() })); } catch (e) {}
    }
    function norm(p) {
      if (p.code === "HK") return "中国香港";
      if (p.code === "MO") return "中国澳门";
      if (p.code === "TW") return "中国台湾";
      if (p.code === "CN") return clean(p.region) || clean(p.city) || "中国";
      return p.name || "远方";
    }

    var provinceMap = {
      "Beijing": "北京", "Shanghai": "上海", "Tianjin": "天津", "Chongqing": "重庆",
      "Jiangxi": "江西", "Guangdong": "广东", "Zhejiang": "浙江", "Jiangsu": "江苏",
      "Fujian": "福建", "Sichuan": "四川", "Shandong": "山东", "Henan": "河南",
      "Hubei": "湖北", "Hunan": "湖南", "Hebei": "河北", "Shaanxi": "陕西",
      "Anhui": "安徽", "Liaoning": "辽宁", "Guangxi": "广西", "Yunnan": "云南",
      "Guizhou": "贵州", "Shanxi": "山西", "Jilin": "吉林", "Heilongjiang": "黑龙江",
      "Hainan": "海南", "Gansu": "甘肃", "Qinghai": "青海", "Ningxia": "宁夏",
      "Xinjiang": "新疆", "Tibet": "西藏", "Inner Mongolia": "内蒙古"
    };
    var apis = [
      function () {
        return fetch("https://ipinfo.io/json")
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (!d.ip || !d.country) throw 0;
            var code = (d.country_code || d.country || "").toUpperCase();
            if (code === "HK") return norm({ code: "HK" });
            if (code === "MO") return norm({ code: "MO" });
            if (code === "TW") return norm({ code: "TW" });
            return norm({
              code: code,
              name: d.country_name || d.country,
              region: provinceMap[d.region] || d.region || "",
              city: provinceMap[d.city] || d.city || ""
            });
          });
      },
      function () {
        return fetch("https://get.geojs.io/v1/ip/geo.json")
          .then(function (r) { return r.json(); })
          .then(function (d) {
            if (!d.country_code) throw 0;
            var code = d.country_code.toUpperCase();
            if (code === "HK") return norm({ code: "HK" });
            if (code === "MO") return norm({ code: "MO" });
            if (code === "TW") return norm({ code: "TW" });
            return norm({
              code: code,
              name: d.country,
              region: provinceMap[d.region] || d.region || "",
              city: provinceMap[d.city] || d.city || ""
            });
          });
      }
    ];

    var i = 0;
    function next() {
      if (i >= apis.length) return;
      apis[i++]().then(save).catch(next);
    }
    next();
  }

  function showWelcome() {
    if (alreadyShown()) return;
    if (document.getElementById("welcome-toast")) return;

    var toast = document.createElement("div");
    toast.id = "welcome-toast";
    toast.className = "welcome-toast";
    toast.setAttribute("role", "dialog");
    toast.setAttribute("aria-live", "polite");
    toast.setAttribute("aria-label", "欢迎通知");
    toast.innerHTML =
      '<button class="welcome-toast__close" type="button" aria-label="关闭">&times;</button>' +
      '<span class="welcome-toast__wave" aria-hidden="true">👋</span>' +
      '<div class="welcome-toast__body">' +
      '<p class="welcome-toast__greet">泥嚎！来自 <b id="welcome-place">远方</b> 的朋友，欢迎来到我的 blog</p>' +
      '<a class="welcome-toast__link" href="' + SUBSCRIBE_URL + '" target="_blank" rel="noopener">👉 觉得文章有意思？点这里去 GitHub 订阅</a>' +
      '</div>';
    document.body.appendChild(toast);

    showPlace(toast.querySelector("#welcome-place"));

    var closeBtn = toast.querySelector(".welcome-toast__close");
    if (closeBtn) {
      closeBtn.addEventListener("click", function () { toast.classList.remove("is-show"); });
    }

    setTimeout(function () {
      toast.classList.add("is-show");
      markShown();
    }, 600);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", showWelcome);
  else showWelcome();
})();
