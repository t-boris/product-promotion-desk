// "Cut the caption into slides with AI" as the composer holds it: one call that cuts the caption, the slides put into the form, and the way back.
// The state lives with the composer and not with the carousel's editor, so an answer that arrives while the owner looks at another source (the
// card, a picture, a video) still finds the slides it was asked for: they are kept in the form while another source is shown.

import { useState, type Dispatch, type SetStateAction } from 'react'
import type { CardSlide } from '../../../../../shared/quick-post'
import type { Id } from '../../../../../shared/types'
import { useAssistBlock } from '../../../assist/useAssistBlock'
import type { Blocked } from '../../../assist/block'
import { call, useAction } from '../../../hooks'
import { withSlides, type QuickForm } from './quick-form'
import { canUndoCut, cutBlockedReason, cutFate, heldNote, type AppliedCut, type CutFate } from './slides-cut-logic'
import { useLatest, useMounted } from './use-latest'

export interface SlidesCut {
  /** Asks the AI. Nothing is asked while it is off. */
  run: () => void
  busy: boolean
  error: string | null
  /** The AI cannot be asked here (no engine chosen), with the link that fixes it. */
  blocked: Blocked | null
  /** Why the button is off besides that: the caption is empty. */
  reason: string | null
  off: boolean
  /** Slides that arrived and were not put in, with why; "Use the AI's slides" puts them in. */
  held: { note: string } | null
  useHeld: () => void
  /** The slides are still the AI's: "Undo" puts back what was there before. */
  undoable: boolean
  undo: () => void
}

/** Slides that arrived when they could not be put in, and why. */
interface HeldSlides {
  slides: CardSlide[]
  fate: CutFate
}

const saidOf = (held: HeldSlides | null): SlidesCut['held'] => held && { note: heldNote(held.fate) ?? '' }

const copyOf = (slides: readonly CardSlide[]): CardSlide[] => slides.map((slide) => ({ ...slide }))

export function useSlidesCut({ productId, form, onChange, disabled }: { productId: Id; form: QuickForm; onChange: Dispatch<SetStateAction<QuickForm>>; disabled: boolean }): SlidesCut {
  const [applied, setApplied] = useState<AppliedCut | null>(null)
  const [held, setHeld] = useState<HeldSlides | null>(null)
  const { blocked } = useAssistBlock({ productId, needsPassport: false, engineReady: false })
  // The form as it is when the answer arrives: the owner may keep working while the AI cuts.
  const latest = useLatest({ caption: form.caption, slides: form.slides, locked: disabled })
  const mounted = useMounted()

  const put = (slides: readonly CardSlide[]): void => {
    const before = latest.current.slides
    const next = withSlides({ ...form, slides: [] }, slides).slides
    onChange((current) => withSlides(current, slides))
    setApplied({ slides: next, before })
    setHeld(null)
  }

  const [ask, state] = useAction(async () => {
    const asked = { caption: form.caption, slides: form.slides }
    setHeld(null)
    const { slides } = await call('drafts.slides', { caption: form.caption })
    // The composer was closed, or the channels now make an article: there is no carousel to fill, and nobody to tell.
    if (!mounted.current) return
    const fate = cutFate(asked, latest.current)
    if (fate === 'apply') put(slides)
    else setHeld({ slides, fate })
  })

  const reason = cutBlockedReason(form.caption)
  const off = blocked !== null || reason !== null || state.busy || disabled
  const run = (): void => {
    if (!off) void ask()
  }
  const putHeld = (): void => {
    if (held && !disabled) put(held.slides)
  }
  const undo = (): void => {
    if (!applied) return
    onChange((current) => ({ ...current, slides: copyOf(applied.before) }))
    setApplied(null)
  }
  const { busy, error } = state
  return { run, busy, error, blocked, reason, off, held: saidOf(held), useHeld: putHeld, undoable: canUndoCut(form.slides, applied), undo }
}
