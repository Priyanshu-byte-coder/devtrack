import { describe, expect, it } from "vitest";
import {
  detectBrowserLocale,
  detectLocale,
  normalizeLocale,
} from "@/i18n/detection";
import { localeMetadata, locales } from "@/i18n/config";
import { translateMessage } from "@/i18n/translate";

describe("normalizeLocale", () => {
  it("normalizes valid locales", () => {
    expect(normalizeLocale("en")).toBe("en");
    expect(normalizeLocale("es")).toBe("es");
    expect(normalizeLocale("hi")).toBe("hi");
  });

  it("normalizes valid locales with region/case", () => {
    expect(normalizeLocale("en-US")).toBe("en");
    expect(normalizeLocale("EN-US")).toBe("en");
    expect(normalizeLocale("es-ES")).toBe("es");
    expect(normalizeLocale("hi-IN")).toBe("hi");
  });

  it("returns null for invalid locale strings", () => {
    expect(normalizeLocale("fr")).toBe(null);
    expect(normalizeLocale("invalid")).toBe(null);
    expect(normalizeLocale("123")).toBe(null);
  });

  it("returns null for null, undefined, and empty string", () => {
    expect(normalizeLocale(null)).toBe(null);
    expect(normalizeLocale(undefined)).toBe(null);
    expect(normalizeLocale("")).toBe(null);
  });

  it("handles edge cases like whitespace", () => {
    expect(normalizeLocale("  en  ")).toBe("en");
  });
});

describe("detectLocale", () => {
  it("prioritizes preferredLocale > cookieLocale > browserLocale > default", () => {
    expect(
      detectLocale({
        preferredLocale: "es",
        cookieLocale: "en",
        acceptLanguage: "en-US,en;q=0.9",
      })
    ).toEqual({ locale: "es", source: "preference" });
  });

  it("uses preferredLocale when provided", () => {
    expect(detectLocale({ preferredLocale: "es" })).toEqual({
      locale: "es",
      source: "preference",
    });
  });

  it("uses cookieLocale when preferredLocale is missing", () => {
    expect(detectLocale({ cookieLocale: "es" })).toEqual({
      locale: "es",
      source: "cookie",
    });
    expect(detectLocale({ preferredLocale: null, cookieLocale: "es" })).toEqual(
      {
        locale: "es",
        source: "cookie",
      }
    );
  });

  it("uses browserLocale when preferred and cookie are missing", () => {
    expect(detectLocale({ acceptLanguage: "es-ES,es;q=0.8" })).toEqual({
      locale: "es",
      source: "browser",
    });
  });

  it("returns default when nothing exists or matches", () => {
    expect(detectLocale({})).toEqual({ locale: "en", source: "default" });
    expect(
      detectLocale({
        preferredLocale: "fr",
        cookieLocale: "de",
        acceptLanguage: "it",
      })
    ).toEqual({ locale: "en", source: "default" });
  });
});

describe("detectBrowserLocale", () => {
  it("parses accept-language header correctly", () => {
    expect(detectBrowserLocale("es,en;q=0.9")).toBe("es");
    expect(detectBrowserLocale("en,es;q=0.9")).toBe("en");
  });

  it("respects quality values (q values)", () => {
    expect(detectBrowserLocale("en;q=0.5,es;q=0.8")).toBe("es");
    expect(detectBrowserLocale("en;q=0.9,es;q=0.1")).toBe("en");
  });

  it("handles mixed case locales", () => {
    expect(detectBrowserLocale("ES-es,en;Q=0.5")).toBe("es");
  });

  it("returns null when no supported languages are found", () => {
    expect(detectBrowserLocale("fr-FR,fr;q=0.9")).toBe(null);
    expect(detectBrowserLocale(null)).toBe(null);
    expect(detectBrowserLocale("")).toBe(null);
  });

  it("detects supported browser languages from complex Accept-Language", () => {
    expect(detectBrowserLocale("fr-CA,es;q=0.8,en;q=0.7")).toBe("es");
  });
});

describe("i18n translation lookup", () => {
  it("renders Spanish strings", async () => {
    await expect(translateMessage("es", "navigation.settings")).resolves.toBe(
      "Configuración"
    );
  });

  it("renders projectTutor strings in Spanish, Hindi, and English", async () => {
    await expect(translateMessage("es", "projectTutor.title")).resolves.toBe(
      "Tutor de proyectos"
    );
    await expect(translateMessage("hi", "projectTutor.title")).resolves.toBe(
      "प्रोजेक्ट ट्यूटर"
    );
    await expect(translateMessage("en", "projectTutor.title")).resolves.toBe(
      "Project tutor"
    );
  });

  it("verifies projectTutor dictionary parity across all locales including pt-BR", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const en = require("../messages/en.json").projectTutor;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const es = require("../messages/es.json").projectTutor;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const hi = require("../messages/hi.json").projectTutor;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ptBR = require("../messages/pt-BR.json").projectTutor;

    const getKeys = (obj: Record<string, unknown>, prefix = ""): string[] => {
      let keys: string[] = [];
      for (const [k, v] of Object.entries(obj)) {
        const full = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === "object" && !Array.isArray(v)) {
          keys = keys.concat(getKeys(v as Record<string, unknown>, full));
        } else {
          keys.push(full);
        }
      }
      return keys;
    };

    const enKeys = getKeys(en).sort();
    expect(enKeys.length).toBe(39);
    expect(getKeys(es).sort()).toEqual(enKeys);
    expect(getKeys(hi).sort()).toEqual(enKeys);
    expect(getKeys(ptBR).sort()).toEqual(enKeys);
  });

  it("verifies languageShares dictionary parity across all locales", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const en = require("../messages/en.json").languageShares;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const es = require("../messages/es.json").languageShares;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const hi = require("../messages/hi.json").languageShares;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ptBR = require("../messages/pt-BR.json").languageShares;

    const getKeys = (obj: Record<string, unknown>, prefix = ""): string[] => {
      let keys: string[] = [];
      for (const [k, v] of Object.entries(obj)) {
        const full = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === "object" && !Array.isArray(v)) {
          keys = keys.concat(getKeys(v as Record<string, unknown>, full));
        } else {
          keys.push(full);
        }
      }
      return keys;
    };

    const enKeys = getKeys(en).sort();
    expect(enKeys.length).toBe(6);
    expect(getKeys(es).sort()).toEqual(enKeys);
    expect(getKeys(hi).sort()).toEqual(enKeys);
    expect(getKeys(ptBR).sort()).toEqual(enKeys);
  });

  it("verifies onboarding dictionary parity across all locales", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const en = require("../messages/en.json").navigation.onboarding;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const es = require("../messages/es.json").navigation.onboarding;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const hi = require("../messages/hi.json").navigation.onboarding;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ptBR = require("../messages/pt-BR.json").navigation.onboarding;

    const getKeys = (obj: Record<string, unknown>, prefix = ""): string[] => {
      let keys: string[] = [];
      for (const [k, v] of Object.entries(obj)) {
        const full = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === "object" && !Array.isArray(v)) {
          keys = keys.concat(getKeys(v as Record<string, unknown>, full));
        } else {
          keys.push(full);
        }
      }
      return keys;
    };

    const enKeys = getKeys(en).sort();
    expect(enKeys.length).toBe(18);
    expect(getKeys(es).sort()).toEqual(enKeys);
    expect(getKeys(hi).sort()).toEqual(enKeys);
    expect(getKeys(ptBR).sort()).toEqual(enKeys);
  });

  it("verifies navigation dictionary parity across all locales", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const en = require("../messages/en.json").navigation;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const es = require("../messages/es.json").navigation;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const hi = require("../messages/hi.json").navigation;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ptBR = require("../messages/pt-BR.json").navigation;

    const getKeys = (obj: Record<string, unknown>, prefix = ""): string[] => {
      let keys: string[] = [];
      for (const [k, v] of Object.entries(obj)) {
        const full = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === "object" && !Array.isArray(v)) {
          keys = keys.concat(getKeys(v as Record<string, unknown>, full));
        } else {
          keys.push(full);
        }
      }
      return keys;
    };

    const enKeys = getKeys(en).sort();
    expect(getKeys(es).sort()).toEqual(enKeys);
    expect(getKeys(hi).sort()).toEqual(enKeys);
    expect(getKeys(ptBR).sort()).toEqual(enKeys);
  });

  it("verifies notifications dictionary parity across all locales", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const en = require("../messages/en.json").navigation.notifications;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const es = require("../messages/es.json").navigation.notifications;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const hi = require("../messages/hi.json").navigation.notifications;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ptBR = require("../messages/pt-BR.json").navigation.notifications;

    const getKeys = (obj: Record<string, unknown>, prefix = ""): string[] => {
      let keys: string[] = [];
      for (const [k, v] of Object.entries(obj)) {
        const full = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === "object" && !Array.isArray(v)) {
          keys = keys.concat(getKeys(v as Record<string, unknown>, full));
        } else {
          keys.push(full);
        }
      }
      return keys;
    };

    const enKeys = getKeys(en).sort();
    expect(enKeys.length).toBe(23);
    expect(getKeys(es).sort()).toEqual(enKeys);
    expect(getKeys(hi).sort()).toEqual(enKeys);
    expect(getKeys(ptBR).sort()).toEqual(enKeys);
  });

  it("verifies shortcuts dictionary parity across all locales", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const en = require("../messages/en.json").navigation.shortcuts;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const es = require("../messages/es.json").navigation.shortcuts;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const hi = require("../messages/hi.json").navigation.shortcuts;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ptBR = require("../messages/pt-BR.json").navigation.shortcuts;

    const getKeys = (obj: Record<string, unknown>, prefix = ""): string[] => {
      let keys: string[] = [];
      for (const [k, v] of Object.entries(obj)) {
        const full = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === "object" && !Array.isArray(v)) {
          keys = keys.concat(getKeys(v as Record<string, unknown>, full));
        } else {
          keys.push(full);
        }
      }
      return keys;
    };

    const enKeys = getKeys(en).sort();
    expect(enKeys.length).toBe(13);
    expect(getKeys(es).sort()).toEqual(enKeys);
    expect(getKeys(hi).sort()).toEqual(enKeys);
    expect(getKeys(ptBR).sort()).toEqual(enKeys);
  });

  it("renders Hindi strings", async () => {
    await expect(translateMessage("hi", "navigation.settings")).resolves.toBe(
      "सेटिंग्स"
    );
    await expect(translateMessage("hi", "common.save")).resolves.toBe("सहेजें");
  });

  it("falls back to English when locale is unsupported", async () => {
    await expect(translateMessage("fr", "navigation.settings")).resolves.toBe(
      "Settings"
    );
  });

  it("returns the key for missing translations", async () => {
    await expect(translateMessage("es", "missing.example")).resolves.toBe(
      "missing.example"
    );
  });

  it("renders activity strings in Spanish and Hindi", async () => {
    await expect(translateMessage("es", "activity.title")).resolves.toBe(
      "Actividad"
    );
    await expect(
      translateMessage("es", "activity.contributionHeatmap.title")
    ).resolves.toBe("Mapa de calor de contribuciones");
    await expect(translateMessage("hi", "activity.title")).resolves.toBe(
      "गतिविधि"
    );
    await expect(
      translateMessage("hi", "activity.contributionHeatmap.title")
    ).resolves.toBe("योगदान हीटमैप");
  });

  it("verifies activity dictionary parity across all locales including pt-BR", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const en = require("../messages/en.json").activity;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const es = require("../messages/es.json").activity;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const hi = require("../messages/hi.json").activity;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ptBR = require("../messages/pt-BR.json").activity;

    const getKeys = (obj: Record<string, unknown>, prefix = ""): string[] => {
      let keys: string[] = [];
      for (const [k, v] of Object.entries(obj)) {
        const full = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === "object" && !Array.isArray(v)) {
          keys = keys.concat(getKeys(v as Record<string, unknown>, full));
        } else {
          keys.push(full);
        }
      }
      return keys;
    };

    const enKeys = getKeys(en).sort();
    expect(enKeys.length).toBe(208);
    expect(getKeys(es).sort()).toEqual(enKeys);
    expect(getKeys(hi).sort()).toEqual(enKeys);
    expect(getKeys(ptBR).sort()).toEqual(enKeys);
  });

  it("verifies themeMenu and buddy dictionary parity across all locales", () => {
    for (const section of ["common", "themeMenu", "buddy"] as const) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const en = require("../messages/en.json")[section];
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const es = require("../messages/es.json")[section];
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const hi = require("../messages/hi.json")[section];
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ptBR = require("../messages/pt-BR.json")[section];

      const getKeys = (obj: Record<string, unknown>, prefix = ""): string[] => {
        let keys: string[] = [];
        for (const [k, v] of Object.entries(obj)) {
          const full = prefix ? `${prefix}.${k}` : k;
          if (v && typeof v === "object" && !Array.isArray(v)) {
            keys = keys.concat(getKeys(v as Record<string, unknown>, full));
          } else {
            keys.push(full);
          }
        }
        return keys;
      };

      const enKeys = getKeys(en).sort();
      expect(enKeys.length).toBeGreaterThan(0);
      expect(getKeys(es).sort()).toEqual(enKeys);
      expect(getKeys(hi).sort()).toEqual(enKeys);
      expect(getKeys(ptBR).sort()).toEqual(enKeys);
    }
  });

  it("verifies claim and dashboard.throttleBanner key and placeholder parity across all locales", () => {
    const extractPlaceholders = (text: string): string[] =>
      (text.match(/\{[^}]+\}/g) ?? []).sort();

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const enMsg = require("../messages/en.json");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const esMsg = require("../messages/es.json");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const hiMsg = require("../messages/hi.json");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ptBRMsg = require("../messages/pt-BR.json");

    const pairs: Array<[string, Record<string, string>[]]> = [
      ["claim", [enMsg.claim, esMsg.claim, hiMsg.claim, ptBRMsg.claim]],
      [
        "dashboard.throttleBanner",
        [
          enMsg.dashboard.throttleBanner,
          esMsg.dashboard.throttleBanner,
          hiMsg.dashboard.throttleBanner,
          ptBRMsg.dashboard.throttleBanner,
        ],
      ],
    ];

    for (const [, [en, es, hi, ptBR]] of pairs) {
      const enKeys = Object.keys(en).sort();
      expect(enKeys.length).toBeGreaterThan(0);
      expect(Object.keys(es).sort()).toEqual(enKeys);
      expect(Object.keys(hi).sort()).toEqual(enKeys);
      expect(Object.keys(ptBR).sort()).toEqual(enKeys);

      for (const key of enKeys) {
        const expectedPlaceholders = extractPlaceholders(en[key]);
        expect(extractPlaceholders(es[key])).toEqual(expectedPlaceholders);
        expect(extractPlaceholders(hi[key])).toEqual(expectedPlaceholders);
        expect(extractPlaceholders(ptBR[key])).toEqual(expectedPlaceholders);
      }
    }
  });

  it("verifies contact dictionary key and placeholder parity across all locales", () => {
    const flatten = (
      obj: Record<string, unknown>,
      prefix = ""
    ): Record<string, string> => {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(obj)) {
        const full = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === "object" && !Array.isArray(v)) {
          Object.assign(out, flatten(v as Record<string, unknown>, full));
        } else {
          out[full] = String(v);
        }
      }
      return out;
    };

    const extractPlaceholders = (text: string): string[] =>
      (text.match(/\{[^}]+\}/g) ?? []).sort();

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const en = flatten(require("../messages/en.json").contact);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const es = flatten(require("../messages/es.json").contact);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const hi = flatten(require("../messages/hi.json").contact);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ptBR = flatten(require("../messages/pt-BR.json").contact);

    const enKeys = Object.keys(en).sort();
    expect(enKeys.length).toBeGreaterThan(0);
    expect(Object.keys(es).sort()).toEqual(enKeys);
    expect(Object.keys(hi).sort()).toEqual(enKeys);
    expect(Object.keys(ptBR).sort()).toEqual(enKeys);

    for (const key of enKeys) {
      const expected = extractPlaceholders(en[key]);
      expect(extractPlaceholders(es[key])).toEqual(expected);
      expect(extractPlaceholders(hi[key])).toEqual(expected);
      expect(extractPlaceholders(ptBR[key])).toEqual(expected);
    }
  });

  it("verifies dashboard commitsChart and syncButton dictionary parity across all locales", () => {
    const getKeys = (obj: Record<string, unknown>, prefix = ""): string[] => {
      let keys: string[] = [];
      for (const [k, v] of Object.entries(obj)) {
        const full = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === "object" && !Array.isArray(v)) {
          keys = keys.concat(getKeys(v as Record<string, unknown>, full));
        } else {
          keys.push(full);
        }
      }
      return keys;
    };

    let totalKeys = 0;
    for (const section of ["commitsChart", "syncButton"] as const) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const en = require("../messages/en.json").dashboard[section];
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const es = require("../messages/es.json").dashboard[section];
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const hi = require("../messages/hi.json").dashboard[section];
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const ptBR = require("../messages/pt-BR.json").dashboard[section];

      const enKeys = getKeys(en).sort();
      totalKeys += enKeys.length;
      expect(enKeys.length).toBeGreaterThan(0);
      expect(getKeys(es).sort()).toEqual(enKeys);
      expect(getKeys(hi).sort()).toEqual(enKeys);
      expect(getKeys(ptBR).sort()).toEqual(enKeys);
    }
    expect(totalKeys).toBe(38);
  });

  it("renders commits chart and sync button strings in Spanish and Hindi", async () => {
    await expect(
      translateMessage("es", "dashboard.commitsChart.title")
    ).resolves.toBe("Tus commits");
    await expect(
      translateMessage("hi", "dashboard.commitsChart.title")
    ).resolves.toBe("आपके कमिट्स");
    await expect(
      translateMessage("es", "dashboard.syncButton.syncedToast")
    ).resolves.toBe("Datos del panel sincronizados");
    await expect(
      translateMessage("hi", "dashboard.syncButton.syncedToast")
    ).resolves.toBe("डैशबोर्ड डेटा सिंक हो गया");
  });

  it("verifies repositories analyticsSheet dictionary parity across all locales", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const en = require("../messages/en.json").repositories.analyticsSheet;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const es = require("../messages/es.json").repositories.analyticsSheet;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const hi = require("../messages/hi.json").repositories.analyticsSheet;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ptBR = require("../messages/pt-BR.json").repositories.analyticsSheet;

    const getKeys = (obj: Record<string, unknown>, prefix = ""): string[] => {
      let keys: string[] = [];
      for (const [k, v] of Object.entries(obj)) {
        const full = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === "object" && !Array.isArray(v)) {
          keys = keys.concat(getKeys(v as Record<string, unknown>, full));
        } else {
          keys.push(full);
        }
      }
      return keys;
    };

    const enKeys = getKeys(en).sort();
    expect(enKeys.length).toBe(28);
    expect(getKeys(es).sort()).toEqual(enKeys);
    expect(getKeys(hi).sort()).toEqual(enKeys);
    expect(getKeys(ptBR).sort()).toEqual(enKeys);
  });

  it("renders repositories analyticsSheet strings in Spanish and Hindi", async () => {
    await expect(
      translateMessage("es", "repositories.analyticsSheet.title")
    ).resolves.toBe("Analítica del repositorio");
    await expect(
      translateMessage("hi", "repositories.analyticsSheet.title")
    ).resolves.toBe("रेपो एनालिटिक्स");
    await expect(
      translateMessage("es", "repositories.analyticsSheet.close")
    ).resolves.toBe("Cerrar");
  });

  it("verifies wrapped key and placeholder parity across en, es, hi, and pt-BR", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const en = require("../messages/en.json").wrapped;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const es = require("../messages/es.json").wrapped;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const hi = require("../messages/hi.json").wrapped;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ptBR = require("../messages/pt-BR.json").wrapped;

    const flatten = (
      obj: Record<string, unknown>,
      prefix = ""
    ): Record<string, string> => {
      const entries: Record<string, string> = {};
      for (const [k, v] of Object.entries(obj)) {
        const full = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === "object" && !Array.isArray(v)) {
          Object.assign(entries, flatten(v as Record<string, unknown>, full));
        } else {
          entries[full] = String(v);
        }
      }
      return entries;
    };

    const getPlaceholders = (text: string) =>
      Array.from(text.matchAll(/\{(\w+)\}/g), (m) => m[1]).sort();

    const enMap = flatten(en);
    const esMap = flatten(es);
    const hiMap = flatten(hi);
    const ptBRMap = flatten(ptBR);

    const enKeys = Object.keys(enMap).sort();
    expect(enKeys.length).toBeGreaterThan(0);
    expect(Object.keys(esMap).sort()).toEqual(enKeys);
    expect(Object.keys(hiMap).sort()).toEqual(enKeys);
    expect(Object.keys(ptBRMap).sort()).toEqual(enKeys);

    for (const key of enKeys) {
      const expectedPlaceholders = getPlaceholders(enMap[key]);
      expect(getPlaceholders(esMap[key])).toEqual(expectedPlaceholders);
      expect(getPlaceholders(hiMap[key])).toEqual(expectedPlaceholders);
      expect(getPlaceholders(ptBRMap[key])).toEqual(expectedPlaceholders);
    }
  });
});

describe("detectLocale edge cases", () => {
  it("returns default when all inputs are null", () => {
    expect(
      detectLocale({
        preferredLocale: null,
        cookieLocale: null,
        acceptLanguage: null,
      })
    ).toEqual({ locale: "en", source: "default" });
  });

  it("returns default when all inputs are undefined", () => {
    expect(
      detectLocale({
        preferredLocale: undefined,
        cookieLocale: undefined,
        acceptLanguage: undefined,
      })
    ).toEqual({ locale: "en", source: "default" });
  });

  it("returns default when all inputs are empty string", () => {
    expect(
      detectLocale({
        preferredLocale: "",
        cookieLocale: "",
        acceptLanguage: "",
      })
    ).toEqual({ locale: "en", source: "default" });
  });

  it("ignores language region suffix and normalises to base tag", () => {
    expect(
      detectLocale({
        preferredLocale: "en-US",
        cookieLocale: null,
        acceptLanguage: null,
      })
    ).toEqual({ locale: "en", source: "preference" });
  });

  it("rejects invalid locale strings", () => {
    expect(
      detectLocale({
        preferredLocale: "fr",
        cookieLocale: null,
        acceptLanguage: null,
      })
    ).toEqual({ locale: "en", source: "default" });
  });
});

describe("detectBrowserLocale edge cases", () => {
  it("returns null for null input", () => {
    expect(detectBrowserLocale(null)).toBeNull();
  });

  it("returns null for undefined input", () => {
    expect(detectBrowserLocale(undefined)).toBeNull();
  });

  it("returns null for empty string", () => {
    expect(detectBrowserLocale("")).toBeNull();
  });

  it("returns null when no locale in header is supported", () => {
    expect(detectBrowserLocale("fr-FR,de-DE,it-IT")).toBeNull();
  });

  it("sorts by quality value descending", () => {
    expect(detectBrowserLocale("en;q=0.5,es;q=0.9,fr;q=0.7")).toBe("es");
  });

  it("defaults quality to 1 when not specified", () => {
    expect(detectBrowserLocale("en,es;q=0.9")).toBe("en");
  });

  it("handles case-insensitive language tags", () => {
    expect(detectBrowserLocale("EN-US,ES;q=0.8")).toBe("en");
  });

  it("returns first supported locale even when it has low quality", () => {
    expect(detectBrowserLocale("fr;q=0.9,en;q=0.1")).toBe("en");
  });
});

describe("pullRequests translations", () => {
  it("verifies pullRequests dictionary parity across all locales", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const en = require("../messages/en.json").pullRequests;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const es = require("../messages/es.json").pullRequests;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const hi = require("../messages/hi.json").pullRequests;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ptBR = require("../messages/pt-BR.json").pullRequests;

    const getKeys = (obj: Record<string, unknown>, prefix = ""): string[] => {
      let keys: string[] = [];
      for (const [key, value] of Object.entries(obj)) {
        const full = prefix ? `${prefix}.${key}` : key;
        if (value && typeof value === "object" && !Array.isArray(value)) {
          keys = keys.concat(getKeys(value as Record<string, unknown>, full));
        } else {
          keys.push(full);
        }
      }
      return keys;
    };

    const enKeys = getKeys(en).sort();
    expect(enKeys.length).toBeGreaterThan(0);
    expect(getKeys(es).sort()).toEqual(enKeys);
    expect(getKeys(hi).sort()).toEqual(enKeys);
    expect(getKeys(ptBR).sort()).toEqual(enKeys);
  });

  it("renders Spanish and Hindi pullRequests strings", async () => {
    await expect(translateMessage("es", "pullRequests.heading")).resolves.toBe(
      "Tus pull requests"
    );
    await expect(translateMessage("hi", "pullRequests.heading")).resolves.toBe(
      "आपकी पुल रिक्वेस्ट"
    );
  });

  it("renders goals strings across locales", async () => {
    await expect(translateMessage("en", "goals.title")).resolves.toBe("Goals");
    await expect(translateMessage("es", "goals.title")).resolves.toBe("Metas");
    await expect(translateMessage("hi", "goals.title")).resolves.toBe("लक्ष्य");
    await expect(translateMessage("pt-BR", "goals.title")).resolves.toBe(
      "Metas"
    );
    await expect(translateMessage("es", "goals.summary")).resolves.toBe(
      "{active, plural, one {# meta activa} other {# metas activas}}. {completed, plural, one {# completada} other {# completadas}}."
    );
    await expect(translateMessage("es", "goals.status.daysLeft")).resolves.toBe(
      "{count, plural, one {Queda # día} other {Quedan # días}}"
    );
  });
});

describe("Portuguese (Brazil) locale", () => {
  it("is offered in the language picker", () => {
    expect(locales).toEqual(["en", "es", "hi", "pt-BR"]);
    expect(localeMetadata["pt-BR"].nativeLabel).toBe("Português (Brasil)");
  });

  it("keeps the region tag instead of cutting it to pt", () => {
    expect(normalizeLocale("pt-BR")).toBe("pt-BR");
    expect(normalizeLocale("pt-br")).toBe("pt-BR");
    expect(normalizeLocale("PT-BR")).toBe("pt-BR");
  });

  it("maps other Portuguese tags to pt-BR", () => {
    expect(normalizeLocale("pt")).toBe("pt-BR");
    expect(normalizeLocale("pt-PT")).toBe("pt-BR");
  });

  it("still maps region tags of bare locales to the bare locale", () => {
    expect(normalizeLocale("en-US")).toBe("en");
    expect(normalizeLocale("es-MX")).toBe("es");
    expect(normalizeLocale("hi-IN")).toBe("hi");
  });

  it("uses pt-BR from a saved preference or cookie", () => {
    expect(detectLocale({ preferredLocale: "pt-BR" })).toEqual({
      locale: "pt-BR",
      source: "preference",
    });
    expect(detectLocale({ cookieLocale: "pt-BR" })).toEqual({
      locale: "pt-BR",
      source: "cookie",
    });
  });

  it("detects pt-BR from Accept-Language", () => {
    expect(detectBrowserLocale("pt-BR,pt;q=0.9,en;q=0.8")).toBe("pt-BR");
    expect(detectLocale({ acceptLanguage: "pt-BR" })).toEqual({
      locale: "pt-BR",
      source: "browser",
    });
  });

  it("loads the Portuguese message bundle", async () => {
    await expect(
      translateMessage("pt-BR", "pullRequests.heading")
    ).resolves.toBe("Suas pull requests");
  });
});

describe("browser locale quality weights", () => {
  it("ignores zero and invalid quality weights", () => {
    expect(detectBrowserLocale("fr, hi;q=0")).toBeNull();
    expect(detectBrowserLocale("hi;q=garbage")).toBeNull();
    expect(detectBrowserLocale("hi;q=2,en;q=1")).toBe("en");
    expect(detectBrowserLocale("hi;q=0.1234,es;q=0.1")).toBe("es");
  });

  it("accepts whitespace after the semicolon and case-insensitive quality", () => {
    expect(detectBrowserLocale("es; Q=0.9,en;q=0.8")).toBe("es");
  });
});

describe("language breakdown and goal history catalogue parity", () => {
  const catalogues = {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    en: require("../messages/en.json"),
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    es: require("../messages/es.json"),
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    hi: require("../messages/hi.json"),
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    "pt-BR": require("../messages/pt-BR.json"),
  };

  const section = (messages: unknown, path: string): Record<string, string> =>
    path
      .split(".")
      .reduce<unknown>(
        (node, key) => (node as Record<string, unknown>)[key],
        messages
      ) as Record<string, string>;

  const placeholderSignature = (text: string) =>
    Array.from(
      text.matchAll(/\{\s*(\w+)(?:\s*,\s*(\w+))?(?=\s*[,}])/g),
      ([, name, type]) => (type ? `${name}:${type}` : name)
    ).sort();

  it.each(["dashboard.languageBreakdown", "goals.history"])(
    "verifies %s key and placeholder parity across all locales",
    (path) => {
      const [en, es, hi, ptBR] = [
        catalogues.en,
        catalogues.es,
        catalogues.hi,
        catalogues["pt-BR"],
      ].map((catalogue) => section(catalogue, path));

      const enKeys = Object.keys(en).sort();
      expect(enKeys.length).toBeGreaterThan(0);
      expect(Object.keys(es).sort()).toEqual(enKeys);
      expect(Object.keys(hi).sort()).toEqual(enKeys);
      expect(Object.keys(ptBR).sort()).toEqual(enKeys);

      for (const key of enKeys) {
        const expected = placeholderSignature(en[key]);
        expect(placeholderSignature(es[key])).toEqual(expected);
        expect(placeholderSignature(hi[key])).toEqual(expected);
        expect(placeholderSignature(ptBR[key])).toEqual(expected);
      }
    }
  );
});
