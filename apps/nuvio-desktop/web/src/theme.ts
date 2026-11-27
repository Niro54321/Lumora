// Dark / light / system appearance, per computer. Applied before the first paint (imported by
// main.tsx) so the app never flashes the wrong theme. The player always stays dark.

export type ThemeChoice = "dark" | "light" | "system";
const KEY = "lumora.theme";

export function themeChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "dark" || v === "light" || v === "system") return v;
  } catch {
    /* default */
  }
  return "dark";
}

const media = window.matchMedia("(prefers-color-scheme: light)");

export function applyTheme(choice: ThemeChoice = themeChoice()) {
  const light = choice === "light" || (choice === "system" && media.matches);
  document.documentElement.dataset.theme = light ? "light" : "dark";
}

export function setTheme(choice: ThemeChoice) {
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    /* ignore */
  }
  applyTheme(choice);
}

media.addEventListener("change", () => applyTheme());
applyTheme();
