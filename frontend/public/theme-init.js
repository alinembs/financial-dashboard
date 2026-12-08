(function () {
  try {
    var t = localStorage.getItem("app_theme");
    if (t === "light" || t === "dark") {
      document.documentElement.setAttribute("data-theme", t);
      var m = document.querySelector('meta[name="theme-color"]');
      if (m) m.setAttribute("content", t === "light" ? "#F4F1EA" : "#0D0D0D");
    }
  } catch (_) {}
})();
