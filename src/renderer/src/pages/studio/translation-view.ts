// What "Translate" on a card of the Studio keeps and says: the translations made while the window is open, how a translation of older words is
// told from a current one, what the button reads, and how each translated text is labelled under the original. Pure, with no React and no DOM
// types, so it is tested from src/main.

import { IDEA_SCORE_KEYS } from '../../../../shared/studio'
import { textsSignature, type StudioTranslateKind, type StudioTranslation, type TextField } from '../../../../shared/studio-translate'
import { SCORE_LABEL, platformName } from './studio-view'

/** A translation the window keeps for one card: what it was made of, and whether the owner has it open. */
export interface KeptTranslation {
  translation: StudioTranslation
  /** The signature of the texts it translates (`textsSignature`). */
  source: string
  shown: boolean
}

export const translationKey = (kind: StudioTranslateKind, id: string): string => `${kind}:${id}`

/**
 * The translations of the window, one per card (the last language asked for). They live as long as the window: the card may leave the screen and
 * come back (another page of ideas, the other view of the workbench) and its translation is still there. Nothing is stored.
 */
export function createTranslationStore(): {
  get: (key: string) => KeptTranslation | null
  subscribe: (listener: () => void) => () => void
  keep: (key: string, translation: StudioTranslation, source: string) => void
  show: (key: string, shown: boolean) => void
} {
  const kept = new Map<string, KeptTranslation>()
  const listeners = new Set<() => void>()
  const changed = (): void => {
    for (const listener of [...listeners]) listener()
  }
  return {
    get: (key) => kept.get(key) ?? null,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    keep: (key, translation, source) => {
      kept.set(key, { translation, source, shown: true })
      changed()
    },
    show: (key, shown) => {
      const known = kept.get(key)
      if (!known || known.shown === shown) return
      kept.set(key, { ...known, shown })
      changed()
    }
  }
}

/** The kept translation when it is of the card's words as they are now; a translation of words that were edited since is not theirs. */
export function currentTranslation(kept: KeptTranslation | null, fields: readonly TextField[]): KeptTranslation | null {
  return kept !== null && kept.source === textsSignature(fields) ? kept : null
}

/** What a press of the button does: asks the AI, or opens or closes the translation that is already there for the chosen language. */
export type TranslatePress = 'translate' | 'show' | 'hide'

export function translatePress(current: KeptTranslation | null, language: string): TranslatePress {
  if (current === null || current.translation.language !== language) return 'translate'
  return current.shown ? 'hide' : 'show'
}

export function translateLabel(press: TranslatePress, busy: boolean): string {
  if (busy) return 'Translating…'
  return press === 'hide' ? 'Hide translation' : press === 'show' ? 'Show translation' : 'Translate'
}

/** What the card needs to label its translated texts: the names of the platforms and of the material its angle uses. */
export interface TranslationNames {
  knownPlatforms?: readonly { platform: string; label: string }[]
  /** The titles of the material an angle uses, in the order of its uses. */
  uses?: readonly string[]
}

/** One translated text as it is shown: how it looks, the application's own label before it, and a name of the owner's beside the label. */
export interface TranslationLine {
  key: string
  look: 'title' | 'hook' | 'text' | 'line'
  label: string | null
  /** A platform the application has no name for, or the name of a file: the owner's data, shown as it is. */
  name: string | null
  /** True when `name` is data and not a word of the application. */
  nameIsData: boolean
  text: string
}

const LINE_LABEL: Record<string, string> = { sourceNote: 'Where it came from', audience: 'For whom', risks: 'Risks', needs: 'You need' }
const LOOK: Record<string, TranslationLine['look']> = { title: 'title', hook: 'hook', detail: 'text', sketch: 'text', text: 'text' }

/** The translated texts in the order the card shows the originals, each with the label the card gives its original. */
export function translationLines(fields: readonly TextField[], names: TranslationNames = {}): TranslationLine[] {
  const known = names.knownPlatforms ?? []
  return fields.map(({ key, text }) => {
    const line = (label: string | null, name: string | null = null, nameIsData = false): TranslationLine => ({ key, look: LOOK[key] ?? 'line', label, name, nameIsData, text })
    if (key.startsWith('score.')) {
      const score = IDEA_SCORE_KEYS.find((known) => `score.${known}` === key)
      return line(score ? SCORE_LABEL[score] : null)
    }
    if (key.startsWith('fit.')) {
      const platform = key.slice('fit.'.length)
      return line('Fits', platformName(platform, known), !known.some((p) => p.platform === platform))
    }
    if (key.startsWith('use.')) {
      const title = names.uses?.[Number(key.slice('use.'.length))] ?? null
      // "a note" is the application's own word for a note of the material; a file is named by the owner.
      return line('Uses:', title, title !== null && title !== 'a note')
    }
    return line(LINE_LABEL[key] ?? null)
  })
}

/** The line over a translation: what it is. The Feed says the same of a translated post. */
export const translatedLine = (language: string): string => `Translated into ${language} by the AI.`
