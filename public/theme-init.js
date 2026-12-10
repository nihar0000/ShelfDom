/*
 * Applies the saved theme before first paint (SPEC.md §5.2). An external file so
 * the Content-Security-Policy needs no inline script. Choice: localStorage
 * "sd_theme" = light | dark | system (default dark, DEFAULT_THEME_CHOICE in
 * src/shared/constants.ts).
 */
(() => {
  const readChoice = () => {
    try {
      const saved = window.localStorage.getItem("sd_theme");
      return saved === "light" || saved === "dark" || saved === "system" ? saved : "dark";
    } catch (_error) {
      // Storage can be unavailable (private mode, blocked cookies): use the default.
      return "dark";
    }
  };
  const choice = readChoice();
  const prefersDark =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const dark = choice === "dark" || (choice === "system" && prefersDark);
  const root = document.documentElement;
  root.setAttribute("data-theme", dark ? "dark" : "light");
  root.setAttribute("data-theme-choice", choice);
})();
