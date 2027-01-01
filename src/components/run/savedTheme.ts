import { THEME_KEY, type Theme } from "@/components/theme/theme";

/** What the root layout's head script reads, for when it can't run. */
export function savedTheme(): Theme {
  try {
    return /^(light|daylight|modern-light-blue)$/.test(
      localStorage.getItem(THEME_KEY) ?? ""
    )
      ? "light"
      : "dark";
  } catch {
    return "dark";
  }
}
