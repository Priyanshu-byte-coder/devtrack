import {
  defaultLocale,
  isValidLocale,
  locales,
  type AppLocale,
} from "./config";

type LocaleSource = "preference" | "cookie" | "browser" | "default";

export type LocaleResolution = {
  locale: AppLocale;
  source: LocaleSource;
};

// Match a tag to a supported locale. An exact tag wins ("pt-BR"). Otherwise the
// language part maps to a bare locale ("en-US" -> "en") or to the one region
// locale for that language ("pt" or "pt-PT" -> "pt-BR"). Case is ignored.
export function normalizeLocale(
  value: string | null | undefined
): AppLocale | null {
  if (!value) return null;
  const tag = value.trim().toLowerCase();
  if (!tag) return null;

  const exact = locales.find((locale) => locale.toLowerCase() === tag);
  if (exact) return exact;

  const [language] = tag.split("-");
  if (isValidLocale(language)) return language;

  return (
    locales.find((locale) => locale.toLowerCase().split("-")[0] === language) ??
    null
  );
}

export function detectLocale(options: {
  preferredLocale?: string | null;
  cookieLocale?: string | null;
  acceptLanguage?: string | null;
}): LocaleResolution {
  const preferredLocale = normalizeLocale(options.preferredLocale);
  if (preferredLocale) {
    return { locale: preferredLocale, source: "preference" };
  }

  const cookieLocale = normalizeLocale(options.cookieLocale);
  if (cookieLocale) {
    return { locale: cookieLocale, source: "cookie" };
  }

  const browserLocale = detectBrowserLocale(options.acceptLanguage);
  if (browserLocale) {
    return { locale: browserLocale, source: "browser" };
  }

  return { locale: defaultLocale, source: "default" };
}

export function detectBrowserLocale(
  acceptLanguage: string | null | undefined
): AppLocale | null {
  if (!acceptLanguage) return null;

  const candidates = acceptLanguage
    .split(",")
    .map((part) => {
      const [tag, quality = "q=1"] = part.trim().split(";");
      const weight = /^q=(0(?:\.[0-9]{0,3})?|1(?:\.0{0,3})?)$/i.exec(
        quality.trim()
      );
      return { tag, q: weight ? Number(weight[1]) : 0 };
    })
    .filter(({ q }) => q > 0)
    .sort((a, b) => b.q - a.q);

  for (const candidate of candidates) {
    const locale = normalizeLocale(candidate.tag);
    if (locale) return locale;
  }

  return null;
}
