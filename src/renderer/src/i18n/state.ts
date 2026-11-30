// Pure reactive language state (zero transport/window side effects at import time, safe in Node tests).
import { useCallback, useSyncExternalStore } from 'react'
import { DEFAULT_LANGUAGE, languageFromSettings, languageOf, localeTagOf, type UiLanguage } from '../../../shared/language'
import { translateText } from '../../../shared/i18n'

const HINT_KEY = 'ppd-language'

let current: UiLanguage = DEFAULT_LANGUAGE
const listeners = new Set<() => void>()

export function readLanguageHint(): UiLanguage {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_LANGUAGE
    return languageOf(localStorage.getItem(HINT_KEY))
  } catch {
    return DEFAULT_LANGUAGE
  }
}

export function writeLanguageHint(lang: UiLanguage): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(HINT_KEY, lang)
  } catch {
    // The hint only avoids a flash on the next start.
  }
}

function applyDocumentLanguage(lang: UiLanguage): void {
  if (typeof document === 'undefined') return
  document.documentElement.lang = lang
  document.documentElement.dataset.lang = lang
}

export function showLanguage(lang: UiLanguage): void {
  current = lang
  applyDocumentLanguage(lang)
  for (const listener of [...listeners]) listener()
}

/** Applies a chosen language immediately before the core confirms it (without updating the startup hint yet). */
export function previewLanguage(lang: UiLanguage): void {
  if (lang === current) return
  showLanguage(lang)
}

/** Adopts the language from a settings object confirmed by the core and persists the startup hint. */
export function adoptLanguageSettings(settings: unknown): void {
  const next = languageFromSettings(settings)
  writeLanguageHint(next)
  if (next === current) return
  showLanguage(next)
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Current interface language outside React components (e.g., date/number formatters). */
export function getLanguage(): UiLanguage {
  return current
}

/** Current BCP 47 locale tag (`en-US` or `ru-RU`). */
export function getLocaleTag(): 'en-US' | 'ru-RU' {
  return localeTagOf(current)
}

/** React hook returning the active interface language and re-rendering on changes. */
export function useLanguage(): UiLanguage {
  return useSyncExternalStore(subscribe, getLanguage, () => DEFAULT_LANGUAGE)
}

/** Translates a UI string using the current (or provided) language. */
export function tr(text: string, lang: UiLanguage = current): string {
  return translateText(text, lang)
}

/** React hook returning a translation function bound to the active language. */
export function useT(): (text: string) => string {
  const lang = useLanguage()
  return useCallback((text: string) => translateText(text, lang), [lang])
}
