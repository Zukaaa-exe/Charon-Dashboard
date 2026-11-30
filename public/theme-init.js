(function () {
  try {
    var raw = localStorage.getItem("charon_theme");
    var pref = raw === "light" || raw === "dark" || raw === "system" ? raw : "system";
    var sysDark = typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches;
    var resolved = pref === "dark" || (pref === "system" && sysDark) ? "dark" : "light";
    var root = document.documentElement;
    root.dataset.themePref = pref;
    root.dataset.theme = resolved;
    root.style.colorScheme = resolved;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", resolved === "dark" ? "#0E1117" : "#FFFFFF");
  } catch (e) {}
})();
