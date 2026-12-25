import type { Claim } from '../../../../shared/types'
import { Button, ConfirmBar, MenuItem, RowMenu } from '../../ui'
import type { ClaimActionsState } from './use-claim-actions'

/** Prohibited or rejected statements stay visible but are not usable; unknowns and contradictions cannot be approved as they are. */
const canApprove = (claim: Claim): boolean => claim.status !== 'approved' && claim.kind !== 'unknown' && claim.kind !== 'contradiction'

/** The entries of the More menu, each with a line on what it does. */
function ClaimMenuItems({ claim, actions, close }: { claim: Claim; actions: ClaimActionsState; close: () => void }) {
  const { busy, setStatus, deleteQuestion } = actions
  const isContradiction = claim.kind === 'contradiction'
  const choose = (act: () => void) => (): void => {
    close()
    act()
  }
  return (
    <>
      {claim.status !== 'rejected' && (
        <MenuItem
          onClick={choose(() => void setStatus('rejected'))}
          disabled={busy}
          note={isContradiction ? 'These statements do not really disagree.' : 'Not true or not needed. It stays here, struck through, and is never used.'}
          data-testid={`claim-reject-${claim.id}`}
        >
          {isContradiction ? 'Not a conflict' : 'Reject'}
        </MenuItem>
      )}
      {claim.status !== 'prohibited' && !isContradiction && (
        <MenuItem onClick={choose(() => void setStatus('prohibited'))} disabled={busy} note="Never to be said in promotion. Drafts that say it are stopped." data-testid={`claim-prohibit-${claim.id}`}>
          Prohibit
        </MenuItem>
      )}
      <MenuItem danger onClick={choose(deleteQuestion.ask)} disabled={busy} note="Removes the statement for good." data-testid={`claim-delete-${claim.id}`}>
        Delete
      </MenuItem>
    </>
  )
}

/** Reject, Prohibit and Delete are rare and different in weight: they sit in a menu. The question of a delete takes the menu's place. */
function ClaimMore({ claim, actions }: { claim: Claim; actions: ClaimActionsState }) {
  const { deleteQuestion, remove, removing } = actions
  if (deleteQuestion.open) {
    return (
      <ConfirmBar
        question="Removes the statement for good."
        confirmLabel="Delete statement"
        busyLabel="Deleting…"
        quiet
        busy={removing}
        onConfirm={() => void remove().finally(deleteQuestion.close)}
        onCancel={deleteQuestion.cancel}
        confirmTestId={`claim-delete-confirm-${claim.id}`}
      />
    )
  }
  return (
    <RowMenu label="More" variant="quiet" testId={`claim-more-${claim.id}`}>
      {(close) => <ClaimMenuItems claim={claim} actions={actions} close={close} />}
    </RowMenu>
  )
}

/** The buttons of a statement. */
export function ClaimActions({ claim, actions, onEdit }: { claim: Claim; actions: ClaimActionsState; onEdit: () => void }) {
  const { busy, setStatus } = actions
  return (
    <div className="row claim-actions" ref={actions.deleteQuestion.box}>
      {canApprove(claim) && (
        <Button variant="secondary" onClick={() => void setStatus('approved')} disabled={busy} data-testid={`claim-approve-${claim.id}`}>
          Approve
        </Button>
      )}
      {claim.status !== 'proposed' && (
        <Button variant="quiet" onClick={() => void setStatus('proposed')} disabled={busy} data-testid={`claim-reopen-${claim.id}`}>
          Back to review
        </Button>
      )}
      <Button variant="quiet" onClick={onEdit} disabled={busy} data-testid={`claim-edit-${claim.id}`}>
        {claim.kind === 'contradiction' ? 'Settle…' : 'Edit'}
      </Button>
      <ClaimMore claim={claim} actions={actions} />
    </div>
  )
}
