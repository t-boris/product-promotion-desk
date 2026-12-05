// A saved quick post in the screens that review it (REQ-003): the composer's form, restored from the draft, with what the review machinery needs
// of a draft form: whether it changed, the draft it would save, and the step that draws and stores the new card before anything is saved. Opening
// a saved quick post restores its card (style, colour, shape, headline); saving it again draws a NEW picture and saves a new draft.

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { DraftInput } from '../../../../../shared/api'
import type { Draft, Id } from '../../../../../shared/types'
import { cardAttachment, needsNewCard, quickDirty, quickFormOf, quickInput, quickReason, reviewedForm, type QuickForm } from './quick-form'
import { storeDrawn } from './store-card'

export interface QuickEdit {
  form: QuickForm
  setForm: Dispatch<SetStateAction<QuickForm>>
  /** The composer holds changes that are not saved. */
  dirty: boolean
  /** The draft as it stands, with the saved card's picture or a stand-in for a card that is not drawn yet: enough to read and to compare, never to save. */
  input: DraftInput
  /** Why the post cannot be saved or approved as it stands (no headline on the card, no picture chosen, a headline over the limit), or null. The composer's own rule. */
  reason: string | null
  /** Draws and stores the card when it must be new, and returns the draft to save. It runs inside the busy step of a save, so the buttons and the form are off meanwhile. */
  settle: () => Promise<DraftInput>
}

/**
 * The form of a saved draft. It is restored again only when a different draft row arrives (a new save, or a re-draft), like the form of an article,
 * so what the owner is typing is never replaced by a re-render. `active` is false for a draft that is not a quick post: the form is then inert.
 * `takesReel` says the post's one channel publishes a Reel: only then is the choice of a Reel compared, shown and saved (`reelChoice`, `formAsSent`).
 * Null while the channel's answer has not come: the saved choice is kept as it is, so a saved Reel is not shown as changed in the meantime.
 */
export function useQuickDraft(draft: Draft | null, productId: Id, active: boolean, takesReel: boolean | null): QuickEdit | null {
  const [form, setForm] = useState<QuickForm>(() => quickFormOf(draft))
  const draftId = draft?.id ?? null
  useEffect(() => {
    setForm(quickFormOf(draft))
  }, [draftId])
  // The step runs later than the render that made it: it reads the form and the draft as they are then.
  // What is compared and saved is the form as it is sent: a Reel chosen for a channel that no longer publishes one is not (the control is hidden there).
  const sent = reviewedForm(form, takesReel)
  const latest = useRef({ sent, draft, productId })
  latest.current = { sent, draft, productId }
  const settle = useCallback(async (): Promise<DraftInput> => {
    const { sent: now, draft: saved, productId: product } = latest.current
    // The card, or every slide of a carousel, is drawn again only when it would look different from the saved one.
    return quickInput(now, needsNewCard(now, saved) ? await storeDrawn(product, now) : cardAttachment(now, saved))
  }, [])
  if (!active) return null
  return { form, setForm, dirty: quickDirty(sent, draft), reason: quickReason(sent), input: quickInput(sent, cardAttachment(sent, draft)), settle }
}
