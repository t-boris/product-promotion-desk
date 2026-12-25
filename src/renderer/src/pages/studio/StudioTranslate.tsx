import { useSyncExternalStore } from 'react'
import type { ReadingLanguage } from '../../../../shared/reading-language'
import { textsSignature, type StudioTranslateKind, type StudioTranslation, type TextField } from '../../../../shared/studio-translate'
import { call, useAction } from '../../hooks'
import { Button, ErrorNote } from '../../ui'
import { useLanguage } from '../../i18n'
import { LanguagePicker } from '../feed/PostTools'
import { createTranslationStore, currentTranslation, translateLabel, translatePress, translatedLine, translationKey, translationLines, type KeptTranslation, type TranslationLine, type TranslationNames } from './translation-view'

/** The translations of the window: a card that leaves the screen and comes back still has its own. */
const translations = createTranslationStore()

/** One translated text: the label its original has, a name beside the label when there is one, and the words. */
function TranslatedText({ line, testId }: { line: TranslationLine; testId: string }) {
  return (
    <p className={`studio-translation-${line.look}`} data-testid={`translation-${line.key}-${testId}`}>
      {line.label && (
        <>
          <span className="muted small">{line.label}</span>{' '}
        </>
      )}
      {line.name && (
        <>
          <span className="muted small" data-no-i18n={line.nameIsData ? true : undefined}>
            {line.name}
          </span>{' '}
        </>
      )}
      <span data-no-i18n>{line.look === 'hook' ? `“${line.text}”` : line.text}</span>
    </p>
  )
}

/** The translation under the original: what language it is in, and every text of the card in its order. */
function OpenTranslation({ testId, translation, names }: { testId: string; translation: StudioTranslation; names?: TranslationNames }) {
  return (
    <div className="studio-translation" data-testid={`translation-${testId}`}>
      <p className="muted small">{translatedLine(translation.language)}</p>
      {translationLines(translation.fields, names).map((line) => (
        <TranslatedText key={line.key} line={line} testId={testId} />
      ))}
    </div>
  )
}

/**
 * "Translate" as a card of the Studio draws it: the button, the language to read in (the Feed's own list and the Feed's own choice, so the owner
 * picks it once), and, while a translation is open, every translated text under the original with the label its original has. The words of the
 * card are never replaced. It holds nothing: the container below asks the core and keeps the answer.
 */
export function TranslationView({
  testId,
  current,
  language,
  busy,
  error,
  names,
  onLanguage,
  onPress
}: {
  /** The end of the test ids, e.g. `idea-i1`. */
  testId: string
  /** The translation of the card's words as they are now, or null. */
  current: KeptTranslation | null
  language: ReadingLanguage
  busy: boolean
  error: string | null
  names?: TranslationNames
  onLanguage: (language: ReadingLanguage) => void
  onPress: () => void
}) {
  const press = translatePress(current, language)
  const open = current !== null && current.shown
  return (
    <div className="studio-translate" data-testid={`translate-${testId}`}>
      <div className="studio-translate-row" role="group" aria-label="Translate">
        <Button variant="quiet" onClick={onPress} disabled={busy} aria-expanded={press === 'translate' ? undefined : open} data-testid={`translate-run-${testId}`}>
          {translateLabel(press, busy)}
        </Button>
        <LanguagePicker value={language} onChange={onLanguage} disabled={busy} />
      </div>
      <ErrorNote error={error} />
      {open && <OpenTranslation testId={testId} translation={current.translation} names={names} />}
    </div>
  )
}

/** The language the Studio translates into, chosen in this window: one choice for every card. */
const target = (() => {
  let value: ReadingLanguage | null = null
  const listeners = new Set<() => void>()
  return {
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot: (): ReadingLanguage | null => value,
    choose: (language: ReadingLanguage): void => {
      value = language
      for (const listener of listeners) listener()
    }
  }
})()

/**
 * "Translate" on an idea, an angle or a reply of the AI: the AI puts every text of the card into the chosen language in one call, and the
 * translation is shown under the original until the owner hides it. It is kept while the window is open and never stored; when the words of the
 * card change, the translation of the older words is no longer shown.
 */
export function StudioTranslate({ kind, id, fields, names }: { kind: StudioTranslateKind; id: string; /** The texts of the card as it shows them now. */ fields: readonly TextField[]; names?: TranslationNames }) {
  const key = translationKey(kind, id)
  const read = (): KeptTranslation | null => translations.get(key)
  const kept = useSyncExternalStore(translations.subscribe, read, read)
  // The Studio's words are already in the application's language, so a translation is wanted into another one. The Feed's choice is the language the
  // owner READS in, which is that same language: the Studio keeps its own choice for the window, starting at English, or Russian when the application is English.
  const ui = useLanguage()
  const chosen = useSyncExternalStore(target.subscribe, target.snapshot, target.snapshot)
  const language: ReadingLanguage = chosen ?? (ui === 'en' ? 'Russian' : 'English')
  const setLanguage = target.choose
  const [translate, translating] = useAction(async () => {
    translations.keep(key, await call('studio.translate', { kind, id, language }), textsSignature(fields))
  })
  const current = currentTranslation(kept, fields)
  if (fields.length === 0) return null
  const press = translatePress(current, language)
  return (
    <TranslationView
      testId={`${kind}-${id}`}
      current={current}
      language={language}
      busy={translating.busy}
      error={translating.error}
      names={names}
      onLanguage={setLanguage}
      onPress={() => (press === 'translate' ? void translate() : translations.show(key, press === 'show'))}
    />
  )
}
