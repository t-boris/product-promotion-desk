// The decisions of "Cut the caption into slides with AI" that need no screen: when the button can be pressed, what becomes of an answer that
// arrives after the owner moved on, and when "Undo" is still honest. Pure, so they are tested without the interface (lessons 101, 245).
//
// The rule of the caption's help is kept (typing wins: an answer never writes over what the owner changed while the AI was working), with one
// difference: a cut costs a minute of the engine, so an answer that cannot be put in is not thrown away. It is held, said, and one press away
// ("Use the AI's slides"), and using it can be undone like any other (lesson of 2026-12-05: an answer must have a place to go).

import type { CardSlide } from '../../../../../shared/quick-post'
import { slidesSignature } from './quick-form'

export const CUT_LABEL = 'Cut the caption into slides with AI'
export const NO_CAPTION_TO_CUT = 'Write the caption first: the slides are cut from it.'

/** Why the cut cannot be asked now, in words; null when it can. */
export const cutBlockedReason = (caption: string): string | null => (caption.trim() === '' ? NO_CAPTION_TO_CUT : null)

/** What the slides and the caption were when the cut was asked. */
export interface CutAsked {
  caption: string
  slides: readonly CardSlide[]
}

/** `apply`: the slides go in. `slides_changed`, `caption_changed`, `locked`: the answer is held for the owner's press. */
export type CutFate = 'apply' | 'slides_changed' | 'caption_changed' | 'locked'

/**
 * What becomes of the AI's slides when they arrive. They are put in only when nothing they were cut for has moved: the slides are still the ones
 * the owner had when they pressed (so nothing typed meanwhile is written over), the caption is still the one that was cut, and the form is not
 * being saved.
 */
export function cutFate(asked: CutAsked, now: { caption: string; slides: readonly CardSlide[]; locked: boolean }): CutFate {
  if (slidesSignature(asked.slides) !== slidesSignature(now.slides)) return 'slides_changed'
  if (asked.caption !== now.caption) return 'caption_changed'
  if (now.locked) return 'locked'
  return 'apply'
}

/** What the owner is told about slides that were held; null when they were put in. */
export function heldNote(fate: CutFate): string | null {
  switch (fate) {
    case 'apply':
      return null
    case 'slides_changed':
      return 'You changed the slides while the AI was working, so its slides were not put in. They are kept here: use them if you want them.'
    case 'caption_changed':
      return 'You changed the caption while the AI was working, so its slides are of the caption as it was. They are kept here: use them, or cut again.'
    case 'locked':
      return 'The post was being saved while the AI was working, so its slides were not put in. They are kept here: use them if you want them.'
  }
}

/** The slides the AI last put in, and the ones that were there before them. */
export interface AppliedCut {
  slides: readonly CardSlide[]
  before: readonly CardSlide[]
}

/** Undo is offered only while the slides are still exactly the AI's: once the owner changes one, they are the owner's again. */
export const canUndoCut = (now: readonly CardSlide[], applied: AppliedCut | null): boolean => applied !== null && slidesSignature(now) === slidesSignature(applied.slides)
