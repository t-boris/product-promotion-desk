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

/** Undo is offered while the picture is still of that kind and still shows what the AI put there. */
function undoable(used: UsedProposal, { source, card, illustrationWish }: Pick<QuickPictureAiProps, 'source' | 'card' | 'illustrationWish'>): boolean {
  if (used.kind === 'card') return source === 'card' && cardUndoable(card, used.applied)
  return source === 'illustration' && canUndo(illustrationWish, used.applied)
}

export function usePictureRun(props: QuickPictureAiProps, action: PictureAction) {
  const { productId, channelId, platform, caption, angle, idea, disabled, source, card, illustrationWish, onHeadline, onIllustrationWish } = props
  const [used, setUsed] = useState<UsedProposal | null>(null)
  const [skipped, setSkipped] = useState<AnswerFate | null>(null)
  const around = pictureAround(channelId, platform, source)
  const value = source === 'illustration' ? illustrationWish : cardValue(card)
  const latest = useLatest({ value, around, locked: disabled, onHeadline, onIllustrationWish })

  const put = (result: QuickPictureResult): void => {
    if (result.kind === 'card' && card) {
      latest.current.onHeadline(result.headline, { style: result.style, colour: result.colour })
      setUsed({ kind: 'card', applied: appliedCard(card, result), why: result.why })
    } else if (result.kind === 'illustration') {
      latest.current.onIllustrationWish(result.description)
      const applied = { text: result.description, before: illustrationWish }
      setUsed({ kind: 'illustration', applied, why: result.why })
    }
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
    if (proposal.kind === 'card') {
      const back = undoCard(proposal.applied)
      onHeadline(back.headline, back.look)
    } else {
      onIllustrationWish(proposal.applied.before)
    }
    setUsed(null)
  }
  return { ...help, skipped, used: used && undoable(used, props) ? used : null, undo }
}
