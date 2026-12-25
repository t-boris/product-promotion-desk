// The run of the picture's help: the question, what becomes of the proposal, and the way back to the picture as it was before it.

import { useState } from 'react'
import type { QuickPictureResult } from '../../../../../../shared/quick-ai'
import { answerFate, canUndo, type AnswerFate, type AppliedText } from '../../../../assist/field-logic'
import { call } from '../../../../hooks'
import { useLatest } from '../use-latest'
import { appliedCard, cardUndoable, cardValue, pictureArgs, pictureAround, undoCard, type AppliedCard, type PictureAction } from './picture-logic'
import type { QuickPictureAiProps } from './types'
import { useHelpRun } from './use-help-run'

/** What the AI last put into the picture, with its reason: the card's headline and look, or an illustration's description. */
export type UsedProposal = { kind: 'card'; applied: AppliedCard; why: string } | { kind: 'illustration'; applied: AppliedText; why: string }

/** What the picture is drawn or made from now. */
type PictureNow = Pick<QuickPictureAiProps, 'source' | 'card' | 'illustrationWish'>
/** The ways to change it. */
type PictureChanges = Pick<QuickPictureAiProps, 'onHeadline' | 'onIllustrationWish'>

/** Undo is offered while the picture is still of that kind and still shows what the AI put there. */
function undoable(used: UsedProposal, { source, card, illustrationWish }: PictureNow): boolean {
  if (used.kind === 'card') return source === 'card' && cardUndoable(card, used.applied)
  return source === 'illustration' && canUndo(illustrationWish, used.applied)
}

/** Puts the proposal into the picture and says what was used; null for a card's proposal while the picture is no card. */
function putProposal(result: QuickPictureResult, { card, illustrationWish }: PictureNow, change: PictureChanges): UsedProposal | null {
  if (result.kind === 'card' && card) {
    change.onHeadline(result.headline, { style: result.style, colour: result.colour })
    return { kind: 'card', applied: appliedCard(card, result), why: result.why }
  }
  if (result.kind !== 'illustration') return null
  change.onIllustrationWish(result.description)
  return { kind: 'illustration', applied: { text: result.description, before: illustrationWish }, why: result.why }
}

/** Puts back what was there before the proposal. */
function takeBack(proposal: UsedProposal, change: PictureChanges): void {
  if (proposal.kind === 'illustration') {
    change.onIllustrationWish(proposal.applied.before)
    return
  }
  const back = undoCard(proposal.applied)
  change.onHeadline(back.headline, back.look)
}

export function usePictureRun(props: QuickPictureAiProps, action: PictureAction) {
  const { productId, channelId, platform, caption, angle, idea, disabled, source, card, illustrationWish, onHeadline, onIllustrationWish } = props
  const [used, setUsed] = useState<UsedProposal | null>(null)
  const [skipped, setSkipped] = useState<AnswerFate | null>(null)
  const around = pictureAround(channelId, platform, source)
  const value = source === 'illustration' ? illustrationWish : cardValue(card)
  const latest = useLatest({ value, around, locked: disabled, onHeadline, onIllustrationWish })

  const put = (result: QuickPictureResult): void => {
    const proposal = putProposal(result, props, latest.current)
    if (proposal) setUsed(proposal)
  }
  const help = useHelpRun<HTMLDivElement>(async ({ noteFocus, shown }) => {
    if (!action.ok || platform === null) return
    const asked = { value, around }
    noteFocus()
    setSkipped(null)
    const result = await call('quick.picture', pictureArgs({ productId, channelId, platform, caption, angle, idea }, action, { headline: card?.headline ?? '', description: illustrationWish }))
    if (!shown()) return
    const fate = answerFate(asked, latest.current)
    if (fate === 'apply') put(result)
    else setSkipped(fate)
  })

  const undo = (proposal: UsedProposal): void => {
    takeBack(proposal, props)
    setUsed(null)
  }
  return { ...help, skipped, used: used && undoable(used, props) ? used : null, undo }
}
