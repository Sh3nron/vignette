// Applies the dashboard's saved colour theme before the page is drawn, so it never flashes the
// wrong one. With nothing saved the dashboard is dark; the switch in the top bar changes that.
try {
  var theme = localStorage.getItem("vignette-theme");
  if (theme === "light" || theme === "dark" || theme === "system") {
    document.documentElement.dataset.theme = theme;
  }
} catch {
  // Storage can be blocked (some private windows): the dashboard simply stays dark.
}
