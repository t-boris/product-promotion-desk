import { LANGUAGES, UI_LANGUAGES, useLanguage, type UiLanguage } from '../i18n'
import { setLanguage } from '../i18n/store'
import { useAction } from '../hooks'
import { Icon } from '../icons'
import { Card, ErrorNote, Hint } from '../ui'

const LANGUAGE_NOTES: Readonly<Record<UiLanguage, string>> = {
  en: 'English interface, US dates and numbers',
  ru: 'Русский интерфейс, даты и числа в русском формате'
}

/**
 * Settings, Language: switches the interface between English and Russian immediately,
 * updates the menu bar, tray and account browser toolbars, and persists across restarts.
 */
export function LanguageCard() {
  const lang = useLanguage()
  const [choose, choosing] = useAction((next: UiLanguage) => setLanguage(next))

  return (
    <Card title="Language">
      <Hint>
        Switches the application interface, menus, tray and account browser toolbars immediately. Your product data, posts, drafts and AI prompts are never modified.
      </Hint>
      <ErrorNote error={choosing.error} />
      <div className="lang-grid" role="radiogroup" aria-label="Interface language" data-testid="language-picker">
        {UI_LANGUAGES.map((code) => {
          const info = LANGUAGES[code]
          return (
            <label key={code} className="theme-option lang-option">
              <input
                type="radio"
                name="ui-language"
                value={code}
                checked={lang === code}
                disabled={choosing.busy}
                onChange={() => void choose(code)}
                aria-labelledby={`lang-name-${code}`}
                aria-describedby={`lang-note-${code}`}
                data-testid={`settings-language-${code}`}
              />
              <span className="theme-title">
                <span className="lang-heading" data-no-i18n>
                  <span className="lang-pill">{info.shortLabel}</span>
                  <span className="theme-name" id={`lang-name-${code}`}>
                    {info.nativeLabel}
                  </span>
                </span>
                <span className="theme-check" aria-hidden="true">
                  <Icon name="check" />
                </span>
              </span>
              <span className="theme-note" id={`lang-note-${code}`} data-no-i18n>
                {LANGUAGE_NOTES[code]}
              </span>
            </label>
          )
        })}
      </div>
    </Card>
  )
}
