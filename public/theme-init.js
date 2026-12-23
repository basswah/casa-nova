(function () {
  try {
    var theme = localStorage.getItem("theme") || "dark";
    document.documentElement.dataset.theme = theme;
    var lang = localStorage.getItem("i18nextLng") || "en";
    document.documentElement.dir = lang.startsWith("ar") ? "rtl" : "ltr";
    document.documentElement.lang = lang;
  } catch {
    // Storage can be unavailable in private browsing contexts.
  }
})();
