import { reveal } from "./reveal";

/** Night is the site's own look; day is the same arcade with the sun up. */
export type Theme = "dark" | "light";

/** Also read by the root layout's head script, before the first paint. */
export const THEME_KEY = "theme";
export const THEME_COLORS: Record<Theme, string> = {
  dark: "#020204",
  light: "#eaf4ff",
};

const listeners = new Set<() => void>();

export const getTheme = (): Theme =>
  document.documentElement.dataset.theme === "light" ? "light" : "dark";

export function subscribeTheme(listener: () => void): () => void {
  // Another tab may switch too.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_KEY) return;
    applyTheme(event.newValue === "light" ? "light" : "dark");
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle("dark", theme === "dark");
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", THEME_COLORS[theme]);
  listeners.forEach((listener) => listener());
}

/** Day to night or back, spreading over the page from the given point. */
export function switchTheme(x: number, y: number): void {
  const next: Theme = getTheme() === "dark" ? "light" : "dark";
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // Storage blocked: the choice lasts until the page is left.
  }
  reveal(next, x, y, () => applyTheme(next));
}
