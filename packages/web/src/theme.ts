/**
 * Global light/dark theme. Class-based (`<html class="dark">`) to match the
 * `dark:` Tailwind variants; persisted in localStorage; **dark is the default**.
 * initTheme() must run before React renders so there is no flash of light.
 */

const KEY = "minerv…heme";

export type Theme = "light" | "dark";

export function currentTheme(): Theme {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function apply(theme: Theme): void {
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.documentElement.style.colorScheme = theme;
}

export function initTheme(): void {
  const stored = localStorage.getItem(KEY);
  apply(stored === "light" || stored === "dark" ? stored : "dark");
}

export function setTheme(theme: Theme): void {
  apply(theme);
  localStorage.setItem(KEY, theme);
}
