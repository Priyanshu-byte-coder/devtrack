"use client";

import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

export type HeatmapTheme = "default" | "colour-blind-friendly" | "theme";

export interface HeatmapThemeConfig {
  accent: string;
  secondary: string;
  missed: string;
  border: string;
  text: string;
  levelOne: string;
  levelTwo: string;
  levelThree: string;
  levelFour: string;
}

const STORAGE_KEY = "heatmap-theme";
const getThemeFromCookie = (): HeatmapTheme | null => {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp("(^| )theme=([^;]+)"));
  return match ? (match[2] as HeatmapTheme) : null;
};

// From dim to bright, so more commits light up more on the dark site.
const themeConfigs: Record<HeatmapTheme, HeatmapThemeConfig> = {
  default: {
    accent: "#2fdc6c",
    secondary: "#2fdc6c",
    missed: "var(--card-muted)",
    border: "var(--border)",
    text: "var(--card-foreground)",
    levelOne: "#12512c",
    levelTwo: "#1f8f4a",
    levelThree: "#2fdc6c",
    levelFour: "#a5ffc6",
  },
  "colour-blind-friendly": {
    accent: "#5aa9f0",
    secondary: "#6db8ff",
    missed: "var(--card-muted)",
    border: "var(--border)",
    text: "var(--card-foreground)",
    levelOne: "#143f72",
    levelTwo: "#2f7fd0",
    levelThree: "#6db8ff",
    levelFour: "#cfe8ff",
  },
  theme: {
    accent: "#b061ff",
    secondary: "#b884ff",
    missed: "var(--card-muted)",
    border: "var(--border)",
    text: "var(--card-foreground)",
    levelOne: "#3f1f6b",
    levelTwo: "#9457ea",
    levelThree: "#b884ff",
    levelFour: "#e6d2ff",
  },
};

export function getHeatmapThemeConfig(theme: HeatmapTheme): HeatmapThemeConfig {
  return themeConfigs[theme] ?? themeConfigs.default;
}

export function getHeatmapCellStyle(
  count: number,
  config: HeatmapThemeConfig
): CSSProperties {
  if (count === 0) {
    return {
      backgroundColor: config.missed,
      borderColor: config.border,
    };
  }

  if (count < 3) {
    return {
      backgroundColor: config.levelOne,
      borderColor: config.border,
    };
  }

  if (count < 6) {
    return {
      backgroundColor: config.levelTwo,
      borderColor: config.border,
    };
  }

  if (count < 10) {
    return {
      backgroundColor: config.levelThree,
      borderColor: config.border,
    };
  }

  return {
    backgroundColor: config.levelFour,
    borderColor: config.border,
  };
}

export function getCalendarCellStyle(
  count: number,
  config: HeatmapThemeConfig
): CSSProperties {
  if (count === 0) {
    return {
      backgroundColor: config.missed,
      borderColor: config.border,
    };
  }

  if (count < 3) {
    return {
      backgroundColor: config.levelOne,
      borderColor: config.border,
    };
  }

  if (count < 6) {
    return {
      backgroundColor: config.levelTwo,
      borderColor: config.border,
    };
  }

  if (count < 10) {
    return {
      backgroundColor: config.levelThree,
      borderColor: config.border,
    };
  }

  return {
    backgroundColor: config.levelFour,
    borderColor: config.border,
  };
}

export function useHeatmapTheme() {
  const [theme, _setTheme] = useState<HeatmapTheme>("default");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    if (typeof window === "undefined") return;

    const saved = window.localStorage.getItem(
      STORAGE_KEY
    ) as HeatmapTheme | null;
    if (saved === "colour-blind-friendly" || saved === "theme") {
      _setTheme(saved);
      return;
    }

    _setTheme(saved ?? "default");
  }, []);

  const setTheme = (t: HeatmapTheme) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(STORAGE_KEY, t);
      } catch (e) {}
      window.dispatchEvent(
        new CustomEvent("heatmap-theme-changed", { detail: t })
      );
    }

    _setTheme(t);
  };

  useEffect(() => {
    if (typeof window === "undefined") return;

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === STORAGE_KEY && typeof ev.newValue === "string") {
        _setTheme(ev.newValue as HeatmapTheme);
      }
    };

    const onCustom = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as HeatmapTheme | undefined;
      if (detail) _setTheme(detail);
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener("heatmap-theme-changed", onCustom as EventListener);

    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(
        "heatmap-theme-changed",
        onCustom as EventListener
      );
    };
  }, []);

  const themeConfig = useMemo(() => {
    const activeTheme = mounted ? theme : "default";
    return getHeatmapThemeConfig(activeTheme);
  }, [theme, mounted]);

  const getHeatmapStyle = useCallback(
    (count: number) => getHeatmapCellStyle(count, themeConfig),
    [themeConfig]
  );

  const getCalendarStyle = useCallback(
    (count: number) => getCalendarCellStyle(count, themeConfig),
    [themeConfig]
  );

  return {
    theme: mounted ? theme : "default",
    setTheme,
    themeConfig,
    getHeatmapStyle,
    getCalendarStyle,
  };
}
