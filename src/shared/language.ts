/**
 * Interface languages of the application, as plain data and pure rules, so the core, the main process,
 * the account browser toolbar and the renderer agree on them.
 */

export const UI_LANGUAGES = ['en', 'ru'] as const
export type UiLanguage = (typeof UI_LANGUAGES)[number]

export const DEFAULT_LANGUAGE: UiLanguage = 'en'

export interface LanguageInfo {
  readonly code: UiLanguage
  /** Name in English. */
  readonly label: string
  /** Name in the language itself. */
  readonly nativeLabel: string
  /** Two-letter pill label for compact switchers. */
  readonly shortLabel: string
  /** BCP 47 locale tag for dates, times and numbers. */
  readonly localeTag: 'en-US' | 'ru-RU'
}

export const LANGUAGES: Readonly<Record<UiLanguage, LanguageInfo>> = {
  en: { code: 'en', label: 'English', nativeLabel: 'English', shortLabel: 'EN', localeTag: 'en-US' },
  ru: { code: 'ru', label: 'Russian', nativeLabel: 'Русский', shortLabel: 'RU', localeTag: 'ru-RU' }
}

export function isUiLanguage(value: unknown): value is UiLanguage {
  return typeof value === 'string' && (UI_LANGUAGES as readonly string[]).includes(value)
}

/** Reads any stored or received value as a valid language; anything unknown falls back to English. */
export function languageOf(value: unknown): UiLanguage {
  return isUiLanguage(value) ? value : DEFAULT_LANGUAGE
}

/** Reads `language` out of a stored settings object (or partial object); missing/malformed falls back to English. */
export function languageFromSettings(value: unknown): UiLanguage {
  if (typeof value !== 'object' || value === null) return DEFAULT_LANGUAGE
  return languageOf((value as Record<string, unknown>).language)
}

/** Locale tag for `Intl` / `toLocaleString` formatting. */
export function localeTagOf(lang: UiLanguage): 'en-US' | 'ru-RU' {
  return LANGUAGES[lang].localeTag
}

/**
 * Picks the right Russian plural form for an integer count:
 * - `one`: 1, 21, 31, … (not 11) — e.g. "пост"
 * - `few`: 2–4, 22–24, … (not 12–14) — e.g. "поста"
 * - `many`: 0, 5–20, 25–30, … — e.g. "постов"
 */
export function pluralRu(count: number, one: string, few: string, many: string): string {
  const n = Math.abs(Math.trunc(count))
  const mod100 = n % 100
  if (mod100 >= 11 && mod100 <= 14) return many
  const mod10 = n % 10
  if (mod10 === 1) return one
  if (mod10 >= 2 && mod10 <= 4) return few
  return many
}

/** Picks singular vs plural form in English. */
export function pluralEn(count: number, one: string, many: string): string {
  return Math.abs(count) === 1 ? one : many
}
