// "Translate" in the Studio (owner, 2026-12-04): an idea, an angle or a reply of the AI read in any other language. What the AI said stays as it was
// written; the translation is shown under it and never replaces it. Here is what the core and the window agree on: which texts of a card are
// translated together in one call, each under a key the window knows how to label, and how a translation of older words is told from a current one.
// The languages are the ones the Feed translates into (`READING_LANGUAGES`).

import { IDEA_SCORE_KEYS, type IdeaScores, type StudioAngle, type StudioIdea, type StudioTurn } from './studio'

export const STUDIO_TRANSLATE_KINDS = ['idea', 'angle', 'turn', 'suggestion'] as const
export type StudioTranslateKind = (typeof STUDIO_TRANSLATE_KINDS)[number]

/** One text of a card under the key it is translated by: `title`, `detail`, `score.appeal`, `fit.instagram`, `use.0`. */
export interface TextField {
  key: string
  text: string
}

/** The texts of one card in another language, in the order the card shows them. A text the card does not have is not here. */
export interface StudioTranslation {
  kind: StudioTranslateKind
  id: string
  /** One of `READING_LANGUAGES`. */
  language: string
  fields: TextField[]
}

const kept = (fields: TextField[]): TextField[] => fields.filter((field) => field.text.trim() !== '')

const reasons = (scores: IdeaScores | null): TextField[] => (scores ? IDEA_SCORE_KEYS.map((key) => ({ key: `score.${key}`, text: scores[key].reason })) : [])

/** What of an idea is translated: its title, what the post would say, where it came from, and the why of each score. */
export function ideaTexts(idea: Pick<StudioIdea, 'title' | 'detail' | 'sourceNote' | 'scores'>): TextField[] {
  return kept([{ key: 'title', text: idea.title }, { key: 'detail', text: idea.detail }, { key: 'sourceNote', text: idea.sourceNote }, ...reasons(idea.scores)])
}

/** What of an angle is translated: every text of its card, with the why of each score, of each platform's fit and of each use of the material. */
export function angleTexts(angle: Pick<StudioAngle, 'title' | 'hook' | 'sketch' | 'audience' | 'risks' | 'needs' | 'scores' | 'fit' | 'uses'>): TextField[] {
  return kept([
    { key: 'title', text: angle.title },
    { key: 'hook', text: angle.hook },
    { key: 'sketch', text: angle.sketch },
    { key: 'audience', text: angle.audience },
    { key: 'risks', text: angle.risks },
    { key: 'needs', text: angle.needs },
    ...reasons(angle.scores),
    ...angle.fit.map((fit) => ({ key: `fit.${fit.platform}`, text: fit.reason })),
    ...angle.uses.map((use, index) => ({ key: `use.${index}`, text: use.why }))
  ])
}

/** What of a turn is translated: what was said in it. */
export function turnTexts(turn: Pick<StudioTurn, 'text'>): TextField[] {
  return kept([{ key: 'text', text: turn.text }])
}

/** What of a suggested picture or video is translated: its one line. */
export function suggestionTexts(suggestion: { text: string }): TextField[] {
  return kept([{ key: 'text', text: suggestion.text }])
}

/** What a translation was made of: when the words of the card change, a translation of the older words is no longer shown as theirs. */
export function textsSignature(fields: readonly TextField[]): string {
  return fields.map((field) => `${field.key}\u0001${field.text}`).join('\u0002')
}
