// Applies the saved colour theme before the page paints, so dark mode never flashes light. A same-origin file rather than
// an inline script, as the Content-Security-Policy allows only those. src/shared/theme.ts applies later changes.
(function () {
  var media = window.matchMedia("(prefers-color-scheme: dark)");
  function apply() {
    var choice;
    try {
      choice = localStorage.getItem("klokkylen-theme");
    } catch {
      choice = null;
    }
    var dark = choice === "dark" || (choice !== "light" && media.matches);
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#0b1720" : "#1d567a");
  }
  apply();
  media.addEventListener("change", apply);
  window.addEventListener("storage", function (event) {
    if (event.key === "klokkylen-theme") apply();
  });
  window.addEventListener("klokkylen-theme", apply);
})();
