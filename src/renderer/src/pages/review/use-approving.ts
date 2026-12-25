import { useEffect, useRef, useState, type RefObject } from 'react'
import type { DraftInput } from '../../../../shared/api'
import type { OpportunityCard } from '../../../../shared/types'
import { fingerprint, heldFor, needsCheck, type Approving, type Held } from './approve-check'
import type { ReviewActions } from './useReviewActions'

export interface ApprovingSteps {
  /** The findings to show instead of the buttons, while the text they are about is the one on the screen. */
  panel: Held | null
  /** The place the buttons and the panel stand in, so "Edit the text" finds the editor of the same item. */
  here: RefObject<HTMLDivElement | null>
  /** Approves what is on the screen without reading it again. */
  goOn: (which: Approving) => void
  /** What the approving buttons do: a text the owner wrote is read first, and findings are shown before anything is approved. */
  approveWith: (which: Approving) => Promise<void>
  editText: () => void
}

/** Approving one item: a text the owner wrote is read against the rules of an AI draft before it is approved; with findings the panel stands in for the buttons. */
export function useApproving({ card, actions, dirty, input }: { card: OpportunityCard; actions: ReviewActions; dirty: boolean; input: DraftInput }): ApprovingSteps {
  const id = card.opportunity.id
  const [held, setHeld] = useState<Held | null>(null)
  const here = useRef<HTMLDivElement>(null)
  const now = fingerprint(input)
  // The text on the screen as of the latest render: a check that comes back after the card changed under it is about another text.
  const latest = useRef(now)
  useEffect(() => {
    latest.current = now
    setHeld((current) => (current !== null && current.fingerprint !== now ? null : current))
  }, [now])

  const goOn = (which: Approving): void => {
    // What the panel said was about this press; it must not come back if the item returns to review with the same text.
    setHeld(null)
    const draft = dirty ? input : undefined
    void (which === 'approve' ? actions.approve(id, draft) : actions.approveAndSend(id, draft))
  }
  const approveWith = async (which: Approving): Promise<void> => {
    if (!needsCheck(card.draft, dirty)) return goOn(which)
    const asked = now
    const outcome = await actions.check(id, dirty ? input : undefined)
    // The card changed while the text was read (a new draft arrived): neither approve the old text nor show findings about it. The owner presses again.
    if (latest.current !== asked) return
    if (outcome.error === null && outcome.findings.length === 0) {
      setHeld(null)
      return goOn(which)
    }
    setHeld({ which, findings: outcome.findings, error: outcome.error, fingerprint: fingerprint(input) })
  }
  const editText = (): void => {
    const container = here.current?.closest('[data-review-item]')
    setHeld(null)
    container?.querySelector<HTMLElement>('textarea.draft-text')?.focus()
  }
  return { panel: heldFor(held, input), here, goOn, approveWith, editText }
}
