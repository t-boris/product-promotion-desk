import { useEffect, useRef, useState } from 'react'
import type { Claim, ClaimStatus } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Badge, Button, ConfirmBar, ErrorNote, formatTime, MenuItem, RowMenu } from '../../ui'
import { ClaimForm } from './ClaimForm'
import { KIND_HELP, KIND_LABELS, KIND_TONES, SECTION_LABELS, STATUS_LABELS, STATUS_TONES } from './labels'
import { conflicting } from './model'

/** One statement of the passport with everything the user needs to judge it: type, status, sources and dates. */
export function ClaimRow({ claim, all, productId }: { claim: Claim; all: Claim[]; productId: string }) {
  const [editing, setEditing] = useState(false)
  // "Delete" is an entry of the More menu, so its question replaces the row's buttons (ConfirmBar) instead of the entry.
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const actions = useRef<HTMLDivElement>(null)
  const backToMenu = useRef(false)
  useEffect(() => {
    // After "Cancel" the menu button is drawn again; keyboard focus goes back to it, not to the page.
    if (confirmingDelete || !backToMenu.current) return
    backToMenu.current = false
    actions.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus()
  }, [confirmingDelete])
  const [setStatus, statusState] = useAction((status: ClaimStatus) => call('passport.claim.setStatus', { claimId: claim.id, status }))
  const [remove, removeState] = useAction(() => call('passport.claim.delete', { claimId: claim.id }))
  const busy = statusState.busy || removeState.busy
  const others = conflicting(claim, all)
  const isContradiction = claim.kind === 'contradiction'
  // Prohibited or rejected statements stay visible but are not usable; unknowns and contradictions cannot be approved as they are.
  const canApprove = claim.status !== 'approved' && claim.kind !== 'unknown' && !isContradiction

  if (editing) {
    return (
      <div className="claim" data-testid={`claim-${claim.id}`}>
        <ClaimForm productId={productId} section={claim.section} claim={claim} onDone={() => setEditing(false)} />
      </div>
    )
  }

  return (
    <div className={`claim claim-${claim.status}${isContradiction ? ' claim-contradiction' : ''}`} data-testid={`claim-${claim.id}`} data-kind={claim.kind} data-status={claim.status}>
      <div className="claim-head">
        <div className="row">
          <span title={KIND_HELP[claim.kind]}>
            <Badge tone={KIND_TONES[claim.kind]}>{KIND_LABELS[claim.kind]}</Badge>
          </span>
          <Badge tone={STATUS_TONES[claim.status]}>{STATUS_LABELS[claim.status]}</Badge>
          {claim.unconfirmedAvailability && (
            <span title="This capability was found only in the project code. Confirm that users can actually use it before it is presented as available.">
              <Badge tone="warn">Unconfirmed availability</Badge>
            </span>
          )}
        </div>
      </div>
      <p className={`claim-text${claim.status === 'rejected' || claim.status === 'prohibited' ? ' struck' : ''}`} data-no-i18n>{claim.text}</p>

      {isContradiction && others.length > 0 && (
        <div className="conflict-box" data-testid={`conflict-${claim.id}`}>
          <div className="small muted">Sources disagree. Neither version has been chosen:</div>
          <ul>
            {others.map((other) => (
              <li key={other.id}>
                <span className="muted small">{SECTION_LABELS[other.section]}: </span>
                {other.text}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!isContradiction && others.length > 0 && (
        <div className="small warn-text" data-testid={`conflicts-with-${claim.id}`}>
          Conflicts with another statement: {others.map((o) => o.text).join(' / ')}
        </div>
      )}

      {claim.kind === 'fact' || claim.sources.length > 0 ? (
        <ul className="claim-sources" data-testid={`claim-sources-${claim.id}`}>
          {claim.sources.map((s) => (
            <li key={`${s.sourceId ?? ''}|${s.ref}`}>
              <span className="source-ref">{s.ref}</span> <span className="muted small">checked {formatTime(s.verifiedAt)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="muted small" data-testid={`claim-nosource-${claim.id}`}>
          {claim.kind === 'assumption' ? 'No source: this is a guess, not a verified fact.' : claim.kind === 'unknown' ? 'No source provides this yet.' : ''}
        </div>
      )}

      <ErrorNote error={statusState.error ?? removeState.error} />
      <div className="row claim-actions" ref={actions}>
        {canApprove && (
          <Button variant="secondary" onClick={() => void setStatus('approved')} disabled={busy} data-testid={`claim-approve-${claim.id}`}>
            Approve
          </Button>
        )}
        {claim.status !== 'proposed' && (
          <Button variant="quiet" onClick={() => void setStatus('proposed')} disabled={busy} data-testid={`claim-reopen-${claim.id}`}>
            Back to review
          </Button>
        )}
        <Button variant="quiet" onClick={() => setEditing(true)} disabled={busy} data-testid={`claim-edit-${claim.id}`}>
          {isContradiction ? 'Settle…' : 'Edit'}
        </Button>
        {/* Reject, Prohibit and Delete are rare and different in weight: they sit in a menu, each with a line on what it does. */}
        {confirmingDelete ? (
          <ConfirmBar
            question="Removes the statement for good."
            confirmLabel="Delete statement"
            busyLabel="Deleting…"
            quiet
            busy={removeState.busy}
            onConfirm={() => void remove().finally(() => setConfirmingDelete(false))}
            onCancel={() => {
              backToMenu.current = true
              setConfirmingDelete(false)
            }}
            confirmTestId={`claim-delete-confirm-${claim.id}`}
          />
        ) : (
          <RowMenu label="More" variant="quiet" testId={`claim-more-${claim.id}`}>
            {(close) => (
              <>
                {claim.status !== 'rejected' && (
                  <MenuItem
                    onClick={() => {
                      close()
                      void setStatus('rejected')
                    }}
                    disabled={busy}
                    note={isContradiction ? 'These statements do not really disagree.' : 'Not true or not needed. It stays here, struck through, and is never used.'}
                    data-testid={`claim-reject-${claim.id}`}
                  >
                    {isContradiction ? 'Not a conflict' : 'Reject'}
                  </MenuItem>
                )}
                {claim.status !== 'prohibited' && !isContradiction && (
                  <MenuItem
                    onClick={() => {
                      close()
                      void setStatus('prohibited')
                    }}
                    disabled={busy}
                    note="Never to be said in promotion. Drafts that say it are stopped."
                    data-testid={`claim-prohibit-${claim.id}`}
                  >
                    Prohibit
                  </MenuItem>
                )}
                <MenuItem
                  danger
                  onClick={() => {
                    close()
                    setConfirmingDelete(true)
                  }}
                  disabled={busy}
                  note="Removes the statement for good."
                  data-testid={`claim-delete-${claim.id}`}
                >
                  Delete
                </MenuItem>
              </>
            )}
          </RowMenu>
        )}
      </div>
    </div>
  )
}
