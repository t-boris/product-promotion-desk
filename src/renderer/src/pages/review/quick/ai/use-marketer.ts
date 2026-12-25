// The marketer's reading as the composer holds it: the question, the reading with what it was made from, and the suggestions the owner applied.

import { useState } from 'react'
import type { QuickAssessment, QuickPictureFacts, QuickSuggestion } from '../../../../../../shared/quick-ai'
import type { QuickCard } from '../../../../../../shared/quick-post'
import { canUndo, type AppliedText } from '../../../../assist/field-logic'
import { call } from '../../../../hooks'
import { assessArgs, readingOf } from './marketer-logic'
import { appliedCard, cardUndoable, undoCard, type AppliedCard } from './picture-logic'
import type { QuickMarketerProps } from './types'
import { useHelpRun } from './use-help-run'

/** The post as a reading is made from it. */
export type PostRead = ReturnType<typeof readingOf>

export interface MarketerReading {
  assessment: QuickAssessment
  asked: PostRead
}

/** What the owner applied from a reading, to undo it: a caption, or the card's headline. */
type Applied = { kind: 'caption'; applied: AppliedText } | { kind: 'headline'; applied: AppliedCard }

/** What using a suggestion puts in and what it replaces; null for a headline when there is no card to put it on. */
function appliedBy(suggestion: QuickSuggestion, caption: string, card: QuickCard | null): Applied | null {
  if (suggestion.kind === 'caption') return { kind: 'caption', applied: { text: suggestion.caption, before: caption } }
  return card && { kind: 'headline', applied: appliedCard(card, { headline: suggestion.headline, style: card.style, colour: card.colour }) }
}

/** The suggestions of the reading shown, as the owner uses them and takes them back. Each is known by its place in the reading. */
function useSuggestions({ caption, card, onCaption, onHeadline }: QuickMarketerProps) {
  const [applied, setApplied] = useState<Record<number, Applied>>({})

  const use = (index: number, suggestion: QuickSuggestion): void => {
    const done = appliedBy(suggestion, caption, card)
    if (!done) return
    if (suggestion.kind === 'caption') onCaption(suggestion.caption)
    else onHeadline(suggestion.headline)
    setApplied((all) => ({ ...all, [index]: done }))
  }
  const undo = (index: number): void => {
    const done = applied[index]
    if (!done) return
    if (done.kind === 'caption') onCaption(done.applied.before)
    else {
      const back = undoCard(done.applied)
      onHeadline(back.headline, back.look)
    }
    setApplied(({ [index]: _gone, ...rest }) => rest)
  }
  /** The suggestion was used, and the post still holds what it put there. */
  const undoable = (index: number): boolean => {
    const done = applied[index]
    if (!done) return false
    return done.kind === 'caption' ? canUndo(caption, done.applied) : cardUndoable(card, done.applied)
  }
  return { use, undo, undoable, forget: () => setApplied({}) }
}

export type Suggestions = Pick<ReturnType<typeof useSuggestions>, 'use' | 'undo' | 'undoable'>

export function useMarketer(props: QuickMarketerProps, facts: QuickPictureFacts) {
  const { productId, channelId, platform, caption, angle, idea, source, card, illustrationWish } = props
  const [reading, setReading] = useState<MarketerReading | null>(null)
  const suggestions = useSuggestions(props)
  const now = readingOf({ caption, angle, channelId, platform }, source, card, illustrationWish)
  const help = useHelpRun<HTMLElement>(async ({ noteFocus, shown }) => {
    if (platform === null) return
    const asked = now
    noteFocus()
    setReading(null)
    suggestions.forget()
    const assessment = await call('quick.assess', assessArgs({ productId, channelId, platform, caption, angle, idea }, facts))
    if (!shown()) return
    setReading({ assessment, asked })
  })
  return { ...help, reading, now, suggestions }
}
