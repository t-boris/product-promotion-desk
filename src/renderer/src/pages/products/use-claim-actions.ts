import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Claim, ClaimStatus } from '../../../../shared/types'
import { call, useAction } from '../../hooks'

/** The question that comes before a statement is deleted, and the way back from it. */
interface DeleteQuestion {
  open: boolean
  /** The row of buttons the question stands in. */
  box: RefObject<HTMLDivElement | null>
  ask: () => void
  cancel: () => void
  close: () => void
}

// "Delete" is an entry of the More menu, so its question replaces the row's buttons (ConfirmBar) instead of the entry.
function useDeleteQuestion(): DeleteQuestion {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const backToMenu = useRef(false)
  useEffect(() => {
    // After "Cancel" the menu button is drawn again; keyboard focus goes back to it, not to the page.
    if (open || !backToMenu.current) return
    backToMenu.current = false
    box.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus()
  }, [open])
  return {
    open,
    box,
    ask: () => setOpen(true),
    cancel: () => {
      backToMenu.current = true
      setOpen(false)
    },
    close: () => setOpen(false)
  }
}

/** What can be done with one statement: a new status, or a delete after a question. */
export function useClaimActions(claim: Claim) {
  const deleteQuestion = useDeleteQuestion()
  const [setStatus, statusState] = useAction((status: ClaimStatus) => call('passport.claim.setStatus', { claimId: claim.id, status }))
  const [remove, removeState] = useAction(() => call('passport.claim.delete', { claimId: claim.id }))
  return { deleteQuestion, setStatus, remove, removing: removeState.busy, busy: statusState.busy || removeState.busy, error: statusState.error ?? removeState.error }
}

export type ClaimActionsState = ReturnType<typeof useClaimActions>
