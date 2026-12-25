import { useEffect, useState } from 'react'
import { POSITIONING_KEYS, POSITIONING_QUESTION, MAX_POSITIONING_ANSWER, answersComplete, emptyAnswers, type PositioningAnswers } from '../../../../shared/positioning'
import type { PositioningView, Product } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Badge, Button, Card, ErrorNote, Field, Hint, formatTime } from '../../ui'
import { differs, formStart } from './positioning-view'

/** The stored positioning and the form over it, with the three actions: propose, approve, drop the proposal. */
function usePositioning(productId: string) {
  const { data: view, error } = useQuery('positioning.get', { productId }, ['products'])
  const [form, setForm] = useState<PositioningAnswers | null>(null)
  // The form follows the stored state until the owner types: a new proposal or an approval shows at once.
  const stamp = view ? `${view.proposedAt ?? ''}|${view.approvedAt ?? ''}` : null
  useEffect(() => {
    if (view) setForm(formStart(view))
  }, [stamp])
  const [propose, proposing] = useAction(() => call('positioning.propose', { productId }))
  const [approve, approving] = useAction(() => call('positioning.approve', { productId, answers: form ?? emptyAnswers() }))
  const [dismiss, dismissing] = useAction(() => call('positioning.dismiss', { productId }))
  const busy = proposing.busy || approving.busy || dismissing.busy
  return { view, loadError: error, form, setForm, propose, proposing, approve, approving, dismiss, busy, error: proposing.error ?? approving.error ?? dismissing.error }
}

type Positioning = ReturnType<typeof usePositioning>

function ProposeButton({ view, positioning }: { view: PositioningView; positioning: Positioning }) {
  const { propose, proposing, busy } = positioning
  const label = view.approved || view.proposed ? 'Let the AI propose again' : 'Let the AI propose'
  return (
    <Button onClick={() => void propose()} disabled={busy || !view.passportApproved} data-testid="positioning-propose">
      {proposing.busy ? 'Proposing…' : label}
    </Button>
  )
}

function StateBadge({ view }: { view: PositioningView }) {
  if (view.proposed) return <Badge tone="warn">A proposal of the AI waits for you</Badge>
  if (view.approved) return <Badge tone="good">Approved {formatTime(view.approvedAt)}</Badge>
  return <Badge>Not written yet</Badge>
}

/** The approval of the answers, and the way to drop a proposal that waits. */
function PositioningActions({ view, form, positioning }: { view: PositioningView; form: PositioningAnswers; positioning: Positioning }) {
  const { approve, approving, dismiss, busy } = positioning
  const nothingNew = !differs(form, view.approved) && !view.proposed
  return (
    <div className="positioning-actions">
      <Button variant="primary" onClick={() => void approve()} disabled={busy || !answersComplete(form) || nothingNew} data-testid="positioning-approve">
        {approving.busy ? 'Saving…' : 'Approve these answers'}
      </Button>
      {view.proposed && (
        <Button onClick={() => void dismiss()} disabled={busy} data-testid="positioning-dismiss">
          {view.approved ? 'Keep what I approved' : 'Drop the proposal'}
        </Button>
      )}
    </div>
  )
}

/**
 * The positioning step of Setup (DEC-059): five answers about where the product stands. The AI proposes them from the approved passport; the
 * owner edits and approves. Approved, they are the angle of the AI's proposed posts. They are the owner's judgement, not facts of the passport.
 */
export function PositioningTab({ product }: { product: Product }) {
  const positioning = usePositioning(product.id)
  const { view, loadError, form, setForm, busy } = positioning
  if (!view || !form) return loadError ? <ErrorNote error={loadError} /> : null
  return (
    <Card title="Positioning" actions={<ProposeButton view={view} positioning={positioning} />}>
      <Hint>
        Five short answers about where the product stands. The AI takes the angle of the posts it proposes from them. They are your judgement, not facts: about the product the AI still states only what the passport approves.
        {!view.passportApproved && ' The AI proposes them from the approved passport: approve the passport first, or write them yourself.'}
      </Hint>
      <p className="positioning-state" data-testid="positioning-state">
        <StateBadge view={view} />
      </p>
      {POSITIONING_KEYS.map((key) => (
        <Field key={key} label={POSITIONING_QUESTION[key].title} hint={POSITIONING_QUESTION[key].ask}>
          <textarea className="input short" value={form[key]} maxLength={MAX_POSITIONING_ANSWER} onChange={(e) => setForm({ ...form, [key]: e.target.value })} disabled={busy} data-testid={`positioning-${key}`} />
        </Field>
      ))}
      <PositioningActions view={view} form={form} positioning={positioning} />
      <Hint>An answer that starts with “Assumption:” is the AI’s guess where the passport does not say: check it before you approve.</Hint>
      <ErrorNote error={positioning.error} />
    </Card>
  )
}
