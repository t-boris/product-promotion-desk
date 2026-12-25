import type { ReactNode } from 'react'
import type { DraftInput } from '../../../../shared/api'
import type { OpportunityCard } from '../../../../shared/types'
import { Button, ConfirmAction, useMainVariant } from '../../ui'
import { ApproveCheck } from './ApproveCheck'
import { hasContent, type Approving } from './approve-check'
import { approveLabels } from './approve-labels'
import { PREPARABLE_STATES } from './labels'
import { mainActionOf } from './main-action'
import { removalWords } from './removal-words'
import { useApproving } from './use-approving'
import type { ReviewActions } from './useReviewActions'
import { NotFoundEarlier, UnknownResult, useSentPage, wasNotFound } from './UnknownResult'

interface Props {
  card: OpportunityCard
  actions: ReviewActions
  dirty: boolean
  /** The form as it stands; approving saves it first so the approval covers exactly what is on screen. */
  input: DraftInput
  /** Why the form cannot be saved or approved as it stands (a quick post without a headline or a picture); the buttons are off and this says so. */
  blocked?: string | null
  /** Why the post cannot be approved yet (the community requires a flair and the post has none): the approving buttons are off and this says so; saving stays. */
  approveBlocked?: string | null
  /** This card owns the screen's one filled button; on every other card the same main action is a secondary one. */
  primaryAction?: boolean
  /** A secondary action that belongs to the item but not to its decision ("Also post to…"): first in the row of main actions, never filled. */
  extra?: ReactNode
  /** The test id of the main button when the screen names it itself (the Inbox's `inbox-primary`); the usual one ("approve", "send", "reconcile") then goes to `data-action`. */
  primaryTestId?: string
}

/** How the screen's main button looks, and its identity: its usual test id, or the one the screen gave it (then the usual one stays readable as `data-action`). */
interface MainButton {
  variant: 'primary' | 'secondary'
  ids: (action: string) => { 'data-testid': string; 'data-action'?: string }
}

/** The rare actions, quiet and apart from the approving ones: put the item off, or reject it. */
function RareActions({ card, actions }: { card: OpportunityCard; actions: ReviewActions }) {
  const { id, state, kind } = card.opportunity
  const removal = removalWords(kind)
  return (
    <>
      {state !== 'deferred' && (
        <Button variant="quiet" onClick={() => void actions.defer(id)} disabled={actions.busy} data-testid="defer">
          Defer
        </Button>
      )}
      {/* A post of the owner's is deleted, not rejected: it is theirs, and nothing of it was sent. Under the hood it is the same cancel. */}
      <ConfirmAction
        label={removal.label}
        variant="quiet"
        className="danger"
        question={removal.question}
        confirmLabel={removal.label}
        onConfirm={() => actions.reject(id)}
        disabled={actions.busy}
        testId="reject"
        confirmTestId="reject-confirm"
      />
    </>
  )
}

/** A draft of a reply by the AI, new or again. */
function PrepareAction({ card, actions, dirty }: { card: OpportunityCard; actions: ReviewActions; dirty: boolean }) {
  const id = card.opportunity.id
  const label = card.draft ? 'Redo with AI' : 'Draft with AI'
  if (!dirty) {
    return (
      <Button variant="secondary" icon="sparkles" onClick={() => void actions.prepare(id)} disabled={actions.busy} data-testid="prepare">
        {label}
      </Button>
    )
  }
  // A new draft replaces the form: what the owner typed and has not saved is never dropped without asking (lesson 84).
  return (
    <ConfirmAction
      label={label}
      icon="sparkles"
      variant="secondary"
      question="The new draft replaces what you changed and did not save."
      confirmLabel="Replace my changes"
      onConfirm={() => actions.prepare(id)}
      disabled={actions.busy}
      testId="prepare"
      confirmTestId="prepare-confirm"
    />
  )
}

/** The two approving buttons: approve and send at once, or approve only (the main one). */
function ApproveActions({ dirty, disabled, main, onApprove }: { dirty: boolean; disabled: boolean; main: MainButton; onApprove: (which: Approving) => void }) {
  const label = approveLabels(dirty)
  return (
    <>
      <Button onClick={() => onApprove('approve_send')} disabled={disabled} data-testid="approve-send">
        {label.approveAndSend}
      </Button>
      <Button variant={main.variant} onClick={() => onApprove('approve')} disabled={disabled} {...main.ids('approve')}>
        {label.approve}
      </Button>
    </>
  )
}

/** Whether there is something to save (`hasText`), and why the item cannot be approved as it stands (`stopped`), null when it can. */
function whyNotApproved({ input, blocked = null, approveBlocked = null }: Props): { hasText: boolean; stopped: string | null } {
  if (!hasContent(input, blocked)) return { hasText: false, stopped: blocked ?? 'Write the text first.' }
  return { hasText: true, stopped: approveBlocked }
}

/** The row of main actions of an item that can still be worked on: save, the AI's draft, and sending or approving, with the reason when approving is off. */
function DecisionActions({ review, sends, main, onApprove }: { review: Props; /** The item is approved and unchanged: the main action sends it. */ sends: boolean; main: MainButton; onApprove: (which: Approving) => void }) {
  const { card, actions, dirty, input, extra } = review
  const { id, state, kind } = card.opportunity
  const { busy } = actions
  const { hasText, stopped } = whyNotApproved(review)
  return (
    <div className="review-actions-main">
      {extra}
      {!sends && stopped !== null && (
        <span className="muted small" data-testid="approve-reason">
          {stopped}
        </span>
      )}
      {dirty && (
        <Button onClick={() => void actions.save(id, input)} disabled={busy || !hasText} data-testid="save-draft">
          Save draft
        </Button>
      )}
      {PREPARABLE_STATES.includes(state) && kind === 'reply' && <PrepareAction card={card} actions={actions} dirty={dirty} />}
      {sends ? (
        <Button variant={main.variant} onClick={() => void actions.send(id)} disabled={busy} {...main.ids('send')}>
          Send now
        </Button>
      ) : (
        <ApproveActions dirty={dirty} disabled={busy || stopped !== null} main={main} onApprove={onApprove} />
      )}
    </div>
  )
}

/** An item that is out has no decision left; what can still be done with it ("Also post to…") stays. */
function NoDecision({ extra }: { extra: ReactNode }) {
  if (!extra) return null
  return (
    <div className="review-actions" data-testid="review-buttons">
      <div className="review-actions-main">{extra}</div>
    </div>
  )
}

/**
 * The buttons of a review card, chosen by the state of the item so the owner only sees what makes sense. The main action is
 * the rightmost; the rare ones (defer, reject) are quiet and sit at the left, away from the approving buttons. In the markup the
 * main actions come first and the rare ones last, so Tab reaches Reject after everything else and never first (BUG-039); the
 * stylesheet puts them at the left. Reject cannot be undone, so it asks first, in its own place.
 */
export function ReviewButtons(props: Props) {
  const { card, actions, dirty, input, primaryAction = false, primaryTestId } = props
  const { id, state } = card.opportunity
  const { busy } = actions
  const action = mainActionOf(state, dirty)
  // While a form opened on demand is open on the same screen, it owns the filled button (see `OpenFormsScope`).
  const resting = useMainVariant()
  const main: MainButton = {
    variant: primaryAction && resting === 'primary' ? 'primary' : 'secondary',
    ids: (name) => (primaryTestId ? { 'data-testid': primaryTestId, 'data-action': name } : { 'data-testid': name })
  }
  const { panel, here, goOn, approveWith, editText } = useApproving({ card, actions, dirty, input })
  const page = useSentPage(card)

  if (action === 'reconcile') {
    const check = (
      <Button variant={main.variant} onClick={() => void actions.reconcile(id)} disabled={busy} {...main.ids('reconcile')}>
        Check the platform
      </Button>
    )
    return <UnknownResult card={card} actions={actions} page={page} check={check} />
  }
  if (action === null) return <NoDecision extra={props.extra} />

  const side = <RareActions card={card} actions={actions} />
  if (panel !== null && action === 'approve') {
    return (
      <div ref={here}>
        <ApproveCheck held={panel} onEdit={editText} onApprove={() => goOn(panel.which)} busy={busy} editVariant={main.variant} side={side} />
      </div>
    )
  }
  return (
    <>
      {wasNotFound(card) && <NotFoundEarlier card={card} actions={actions} page={page} />}
      <div className="review-actions" data-testid="review-buttons" ref={here}>
        <DecisionActions review={props} sends={action === 'send'} main={main} onApprove={(which) => void approveWith(which)} />
        <div className="review-actions-side">{side}</div>
      </div>
    </>
  )
}
