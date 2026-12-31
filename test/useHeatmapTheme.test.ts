import { describe, it, expect } from "vitest";

import {
  getHeatmapThemeConfig,
  getHeatmapCellStyle,
  getCalendarCellStyle,
  HeatmapTheme,
} from "../src/hooks/useHeatmapTheme";

describe("useHeatmapTheme - getHeatmapThemeConfig", () => {
  it('returns default config for "default" theme', () => {
    const config = getHeatmapThemeConfig("default");
    expect(config.accent).toBe("#2fdc6c");
    expect(config.levelOne).toBe("light-dark(#b4f2c8, #12512c)");
  });

  it("returns colour-blind-friendly config for that theme", () => {
    const config = getHeatmapThemeConfig("colour-blind-friendly");
    expect(config.accent).toBe("#5aa9f0");
    expect(config.levelOne).toBe("light-dark(#aad4ff, #143f72)");
  });

  it('returns theme config for "theme" palette', () => {
    const config = getHeatmapThemeConfig("theme");
    expect(config.accent).toBe("#b061ff");
    expect(config.missed).toBe("var(--card-muted)");
    expect(config.border).toBe("var(--border)");
    expect(config.levelOne).toBe("light-dark(#dfc6ff, #3f1f6b)");
    expect(config.levelTwo).toBe("light-dark(#c99bff, #9457ea)");
    expect(config.levelThree).toBe("light-dark(#b06bff, #b884ff)");
    expect(config.levelFour).toBe("light-dark(#9550f0, #e6d2ff)");
  });

  it("uses var(--card-muted) and var(--border) across all palettes", () => {
    const themes: HeatmapTheme[] = [
      "default",
      "colour-blind-friendly",
      "theme",
    ];
    themes.forEach((t) => {
      const config = getHeatmapThemeConfig(t);
      expect(config.missed).toBe("var(--card-muted)");
      expect(config.border).toBe("var(--border)");
    });
  });

  it("falls back to default for unknown theme", () => {
    const config = getHeatmapThemeConfig("unknown" as HeatmapTheme);
    expect(config).toEqual(getHeatmapThemeConfig("default"));
  });
});

describe("useHeatmapTheme - getHeatmapCellStyle", () => {
  it("returns missed style for count === 0", () => {
    const config = getHeatmapThemeConfig("default");
    const style = getHeatmapCellStyle(0, config);
    expect(style.backgroundColor).toBe("var(--card-muted)");
    expect(style.borderColor).toBe("var(--border)");
  });

  it("returns levelOne style for 1 <= count < 3", () => {
    const config = getHeatmapThemeConfig("default");
    const style = getHeatmapCellStyle(1, config);
    expect(style.backgroundColor).toBe("light-dark(#b4f2c8, #12512c)");
    const style2 = getHeatmapCellStyle(2, config);
    expect(style2.backgroundColor).toBe("light-dark(#b4f2c8, #12512c)");
  });

  it("returns levelTwo style for 3 <= count < 6", () => {
    const config = getHeatmapThemeConfig("default");
    const style = getHeatmapCellStyle(3, config);
    expect(style.backgroundColor).toBe("light-dark(#72e298, #1f8f4a)");
    const style2 = getHeatmapCellStyle(5, config);
    expect(style2.backgroundColor).toBe("light-dark(#72e298, #1f8f4a)");
  });

  it("returns levelThree style for 6 <= count < 10", () => {
    const config = getHeatmapThemeConfig("default");
    const style = getHeatmapCellStyle(6, config);
    expect(style.backgroundColor).toBe("light-dark(#2fc765, #2fdc6c)");
    const style2 = getHeatmapCellStyle(9, config);
    expect(style2.backgroundColor).toBe("light-dark(#2fc765, #2fdc6c)");
  });

  it("returns levelFour style for count >= 10", () => {
    const config = getHeatmapThemeConfig("default");
    const style = getHeatmapCellStyle(10, config);
    expect(style.backgroundColor).toBe("light-dark(#159a48, #a5ffc6)");
    const style2 = getHeatmapCellStyle(100, config);
    expect(style2.backgroundColor).toBe("light-dark(#159a48, #a5ffc6)");
  });

  it("all styles include borderColor", () => {
    const config = getHeatmapThemeConfig("default");
    for (let count = 0; count <= 100; count++) {
      const style = getHeatmapCellStyle(count, config);
      expect(style.borderColor).toBeDefined();
    }
  });
});

describe("useHeatmapTheme - getCalendarCellStyle", () => {
  it("returns same level thresholds as getHeatmapCellStyle", () => {
    const config = getHeatmapThemeConfig("default");
    for (let count = 0; count <= 20; count++) {
      const heatmapStyle = getHeatmapCellStyle(count, config);
      const calendarStyle = getCalendarCellStyle(count, config);
      expect(calendarStyle.backgroundColor).toBe(heatmapStyle.backgroundColor);
    }
  });
});
