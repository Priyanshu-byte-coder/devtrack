/**
 * Makes AI-generated text follow the language the user picked for the UI.
 *
 * The dashboard is translated, but the models answer in English unless told
 * otherwise, so a Hindi or Spanish user saw a translated page around an
 * English summary. These helpers resolve the user's locale from the request
 * (the same cookie and Accept-Language rules the UI uses) and turn it into a
 * prompt instruction and a token budget for the model call.
 *
 * Route handlers pass their `Request` in rather than calling
 * `getRequestLocale()`, so the helpers work outside the Next.js request
 * scope (route tests call handlers directly).
 */

import {
  defaultLocale,
  localeCookieName,
  localeMetadata,
  type AppLocale,
} from "@/i18n/config";
import { detectLocale } from "@/i18n/detection";

function readCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    const value = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
}

/** The UI locale for this request: locale cookie, then Accept-Language, then the default. */
export function getAiLocaleFromRequest(request: Request): AppLocale {
  return detectLocale({
    cookieLocale: readCookie(request.headers.get("cookie"), localeCookieName),
    acceptLanguage: request.headers.get("accept-language"),
  }).locale;
}

/**
 * A prompt sentence asking the model to answer in the user's language.
 * Empty for the default locale, so English prompts stay exactly as they were.
 */
export function aiLanguageInstruction(locale: AppLocale): string {
  if (locale === defaultLocale) return "";
  const { label, nativeLabel } = localeMetadata[locale];
  return (
    `Write your entire reply in ${label} (${nativeLabel}), using its native script. ` +
    "Keep repository names, numbers and technical terms such as commit and pull request exactly as given."
  );
}

/**
 * Many languages need more tokens than English for the same sentences
 * (Devanagari often takes several times as many), so a budget sized for
 * English cuts the reply off mid-sentence. Unknown locales get the largest
 * multiplier rather than a truncated answer.
 */
const TOKEN_BUDGET_MULTIPLIER: Partial<Record<AppLocale, number>> = {
  en: 1,
  es: 1.5,
  // Latin script with similar token density to Spanish; without an entry it
  // fell back to the Devanagari-sized multiplier and paid for 3x.
  "pt-BR": 1.5,
};
const FALLBACK_TOKEN_MULTIPLIER = 3;

/** Scales an English-sized max_tokens budget for the reply language. */
export function aiMaxTokensFor(
  locale: AppLocale,
  englishBudget: number
): number {
  const multiplier =
    TOKEN_BUDGET_MULTIPLIER[locale] ?? FALLBACK_TOKEN_MULTIPLIER;
  return Math.ceil(englishBudget * multiplier);
}
