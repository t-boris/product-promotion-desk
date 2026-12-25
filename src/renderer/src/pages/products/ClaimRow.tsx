import { useState } from 'react'
import type { Claim, ClaimKind, ClaimStatus } from '../../../../shared/types'
import { Badge, ErrorNote, formatTime } from '../../ui'
import { ClaimActions } from './ClaimActions'
import { ClaimForm } from './ClaimForm'
import { KIND_HELP, KIND_LABELS, KIND_TONES, SECTION_LABELS, STATUS_LABELS, STATUS_TONES } from './labels'
import { conflicting } from './model'
import { useClaimActions } from './use-claim-actions'

/** The statuses of a statement that is never used: its text is struck through. */
const NOT_USED: ClaimStatus[] = ['rejected', 'prohibited']

/** What a statement with no source says about it. */
const NO_SOURCE: Partial<Record<ClaimKind, string>> = {
  assumption: 'No source: this is a guess, not a verified fact.',
  unknown: 'No source provides this yet.'
}

function ClaimBadges({ claim }: { claim: Claim }) {
  return (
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
  )
}

/** The statements this one disagrees with: a contradiction lists its versions, any other statement names them in one line. */
function ClaimConflicts({ claim, others }: { claim: Claim; others: Claim[] }) {
  if (others.length === 0) return null
  if (claim.kind !== 'contradiction') {
    return (
      <div className="small warn-text" data-testid={`conflicts-with-${claim.id}`}>
        Conflicts with another statement: {others.map((o) => o.text).join(' / ')}
      </div>
    )
  }
  return (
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
  )
}

function ClaimSources({ claim }: { claim: Claim }) {
  if (claim.kind !== 'fact' && claim.sources.length === 0) {
    return (
      <div className="muted small" data-testid={`claim-nosource-${claim.id}`}>
        {NO_SOURCE[claim.kind] ?? ''}
      </div>
    )
  }
  return (
    <ul className="claim-sources" data-testid={`claim-sources-${claim.id}`}>
      {claim.sources.map((s) => (
        <li key={`${s.sourceId ?? ''}|${s.ref}`}>
          <span className="source-ref">{s.ref}</span> <span className="muted small">checked {formatTime(s.verifiedAt)}</span>
        </li>
      ))}
    </ul>
  )
}

/** One statement of the passport with everything the user needs to judge it: type, status, sources and dates. */
export function ClaimRow({ claim, all, productId }: { claim: Claim; all: Claim[]; productId: string }) {
  const [editing, setEditing] = useState(false)
  // Kept here and not in the buttons: an open delete question is still open after an edit.
  const actions = useClaimActions(claim)

  if (editing) {
    return (
      <div className="claim" data-testid={`claim-${claim.id}`}>
        <ClaimForm productId={productId} section={claim.section} claim={claim} onDone={() => setEditing(false)} />
      </div>
    )
  }

  return (
    <div className={`claim claim-${claim.status}${claim.kind === 'contradiction' ? ' claim-contradiction' : ''}`} data-testid={`claim-${claim.id}`} data-kind={claim.kind} data-status={claim.status}>
      <ClaimBadges claim={claim} />
      <p className={`claim-text${NOT_USED.includes(claim.status) ? ' struck' : ''}`} data-no-i18n>{claim.text}</p>
      <ClaimConflicts claim={claim} others={conflicting(claim, all)} />
      <ClaimSources claim={claim} />
      <ErrorNote error={actions.error} />
      <ClaimActions claim={claim} actions={actions} onEdit={() => setEditing(true)} />
    </div>
  )
}
