import { useSyncExternalStore } from 'react'
import { READING_LANGUAGES, type ReadingLanguage } from '../../../../shared/reading-language'
import type { Finding, FindingTranslation } from '../../../../shared/types'
import { Button } from '../../ui'
import { createLanguageStore, BODY_NONE, BODY_UNREAD, bodyShown, bodyState, translationLine, type LanguageStorage } from './post-tools'

export { AssistPanel, Explanation } from './PostAssist'

/** The browser's storage, or undefined where the browser refuses even to hand it out. */
function browserStorage(): LanguageStorage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

/** The one reading language of the window: choosing it on one post is the choice for every post, and it is remembered. */
const languageStore = createLanguageStore(browserStorage())

export function useReadingLanguage(): [ReadingLanguage, (language: ReadingLanguage) => void] {
  const language = useSyncExternalStore(languageStore.subscribe, languageStore.snapshot, languageStore.snapshot)
  return [language, languageStore.choose]
}

/** The language the owner reads in, from the fixed list: the one dropdown of the card's tools. */
export function LanguagePicker({ value, onChange, disabled }: { value: ReadingLanguage; onChange: (language: ReadingLanguage) => void; disabled: boolean }) {
  return (
    <select
      className="input post-tools-language"
      value={value}
      disabled={disabled}
      aria-label="Language to read in"
      title="The language the AI translates and explains in"
      onChange={(e) => onChange(e.target.value as ReadingLanguage)}
      data-testid="post-language"
    >
      {READING_LANGUAGES.map((language) => (
        <option key={language} value={language}>
          {language}
        </option>
      ))}
    </select>
  )
}

/** What the Translate button does now, in its words. */
function translateLabel(translation: FindingTranslation | null, translated: boolean, translating: boolean): string {
  if (translating) return 'Translating…'
  if (translated) return 'Show original'
  if (translation === null) return 'Translate'
  return translation.stale ? 'Translate again' : 'Show translation'
}

export type PostPanel = 'explain' | 'read' | null

/**
 * The tools of a post: Explain, Read the post, Translate and the language they work in. They only help the owner read: the AI's explanation and translation
 * are shown as its own words, and nothing is posted or sent from here.
 */
export function PostToolsRow({
  panel,
  onPanel,
  language,
  onLanguage,
  translation,
  translated,
  onTranslate,
  onShowOriginal,
  translating,
  compact = false
}: {
  panel: PostPanel
  onPanel: (panel: PostPanel) => void
  language: ReadingLanguage
  onLanguage: (language: ReadingLanguage) => void
  /** The kept translation into `language`, or null. */
  translation: FindingTranslation | null
  translated: boolean
  onTranslate: () => void
  onShowOriginal: () => void
  translating: boolean
  /** The card's bar has "Read the post" in its menu and the text of the post on the card: the row then has Explain and Translate only. */
  compact?: boolean
}) {
  return (
    <div className="post-tools" role="group" aria-label="Tools for reading the post" data-testid="post-tools">
      <Button variant={panel === 'explain' ? 'secondary' : 'quiet'} onClick={() => onPanel(panel === 'explain' ? null : 'explain')} aria-pressed={panel === 'explain'} data-testid="post-explain">
        Explain
      </Button>
      {!compact && (
        <Button variant={panel === 'read' ? 'secondary' : 'quiet'} onClick={() => onPanel(panel === 'read' ? null : 'read')} aria-pressed={panel === 'read'} data-testid="post-read">
          Read the post
        </Button>
      )}
      <Button variant="quiet" onClick={translated && !translating ? onShowOriginal : onTranslate} disabled={translating} data-testid="post-translate">
        {translateLabel(translation, translated, translating)}
      </Button>
      <LanguagePicker value={language} onChange={onLanguage} disabled={translating} />
    </div>
  )
}

/** Over the title while the owner reads the translation: what it is, and how to go back. */
export function TranslationLine({ translation, translated, onShowOriginal }: { translation: FindingTranslation | null; translated: boolean; onShowOriginal: () => void }) {
  const line = translationLine(translation, translated)
  if (line === null || !translated) return null
  return (
    <p className="post-translation muted small" data-testid="post-translation-line" data-stale={translation?.stale ? 'true' : 'false'}>
      <span>{line}</span>{' '}
      <Button variant="quiet" onClick={onShowOriginal} data-testid="post-show-original">
        Show original
      </Button>
    </p>
  )
}

/** The text of the post as its own page showed it, as plain text; or why there is none, and the one thing to do about it. */
export function BodyPanel({ finding, translation, translated, onRead, reading }: { finding: Finding; translation: FindingTranslation | null; translated: boolean; onRead: () => void; reading: boolean }) {
  const state = bodyState(finding)
  const text = bodyShown(finding, translation, translated)
  return (
    <section className="post-panel" aria-label="The text of the post" data-testid="post-body-panel" data-state={state}>
      <h4 className="stream-section-title">The post</h4>
      {state === 'text' && (
        <div className="post-body" data-testid="post-body">
          {text
            .split(/\n{2,}/)
            .filter((paragraph) => paragraph.trim() !== '')
            .map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
        </div>
      )}
      {state === 'none' && (
        <p className="muted small" data-testid="post-body-none">
          {BODY_NONE}
        </p>
      )}
      {state === 'unread' && (
        <>
          <p className="muted small" data-testid="post-body-unread">
            {BODY_UNREAD}
          </p>
          <Button variant="secondary" onClick={onRead} disabled={reading} data-testid="post-body-read">
            {reading ? 'Reading…' : 'Let the AI read it'}
          </Button>
        </>
      )}
    </section>
  )
}
