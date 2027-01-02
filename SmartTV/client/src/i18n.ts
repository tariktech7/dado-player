import translations from "../../../shared/translations.json" with { type: "json" };

export type AppLanguage = "de" | "en" | "tr" | "fr" | "it";

export const LANGUAGES: ReadonlyArray<readonly [AppLanguage, string]> = [
  ["de", "Deutsch"],
  ["en", "English"],
  ["tr", "Türkçe"],
  ["fr", "Français"],
  ["it", "Italiano"],
];

const LOCALE_MAP: Record<AppLanguage, string> = {
  de: "de-DE",
  en: "en-GB",
  tr: "tr-TR",
  fr: "fr-FR",
  it: "it-IT",
};

type TranslationEntry = { tr?: string; fr?: string; it?: string };
const dict = translations as Record<string, TranslationEntry>;

let currentLanguage: AppLanguage = "de";

export function normalizeLanguage(value: unknown): AppLanguage {
  return value === "en" || value === "tr" || value === "fr" || value === "it"
    ? value
    : "de";
}

export function setActiveLanguage(language: unknown): AppLanguage {
  currentLanguage = normalizeLanguage(language);
  // Every render comes through here. Setting the same value again restyles the whole page.
  if (typeof document !== "undefined" && document.documentElement && document.documentElement.lang !== currentLanguage) {
    document.documentElement.lang = currentLanguage;
  }
  return currentLanguage;
}

export function languageLocale(language: AppLanguage = currentLanguage): string {
  return LOCALE_MAP[language] || "de-DE";
}

export function translate(language: AppLanguage, de: string, en: string): string {
  if (language === "de") return de;
  if (language === "en") return en;
  const entry = dict[en];
  const value = entry?.[language];
  return value && value.length > 0 ? value : en;
}

export function t(de: string, en: string): string {
  return translate(currentLanguage, de, en);
}

export function fmt(
  template: string,
  values: Record<string, string | number>,
): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : match,
  );
}
