import { LANGUAGES, UI_LANGUAGES, tr, useLanguage } from './i18n'
import { setLanguage } from './i18n/store'

/**
 * Compact `EN | RU` segmented switcher in the top toolbar.
 * Switches the interface language live across every window and persists it in SQLite settings.
 */
export function LanguageSwitcher() {
  const lang = useLanguage()

  return (
    <div
      className="segmented lang-switch"
      role="group"
      aria-label={tr('Interface language', lang)}
      title={tr('Switch interface language (English / Russian)', lang)}
      data-testid="language-switcher"
      data-no-i18n
    >
      {UI_LANGUAGES.map((code) => (
        <button
          key={code}
          type="button"
          className={`segmented-option${lang === code ? ' on' : ''}`}
          aria-pressed={lang === code}
          title={LANGUAGES[code].nativeLabel}
          onClick={() => void setLanguage(code).catch(() => undefined)}
          data-testid={`language-option-${code}`}
        >
          {LANGUAGES[code].shortLabel}
        </button>
      ))}
    </div>
  )
}
