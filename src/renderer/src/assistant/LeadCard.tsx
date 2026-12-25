import { ASSISTANT_SCREENS, type AssistantProposal, type AssistantView } from '../../../shared/assistant'
import { call, useAction, useQuery } from '../hooks'
import { Badge, Button, Card, ErrorNote } from '../ui'
import { setAssistantOpen } from './open-state'
import './assistant.css'

/** The screen the button of a proposal opens. The product's description and a study are made in the conversation, so they have none. */
function screenOf(proposal: AssistantProposal | null) {
  if (!proposal || proposal.step === 'describe' || proposal.where === 'research') return undefined
  return ASSISTANT_SCREENS.find((item) => item.id === proposal.where)
}

function LeadProposal({ proposal, program }: { proposal: AssistantProposal; program: boolean }) {
  const own = program ? undefined : 'no'
  return (
    <div>
      <p><strong translate={own}>{proposal.title}</strong></p>
      <p className="muted" translate={own}>{proposal.reason}</p>
      {proposal.where === 'none' && <p className="muted">The application has no screen for this step: you do it outside it.</p>}
    </div>
  )
}

/** Why there is no proposal, or not yet. */
function LeadState({ view }: { view: AssistantView }) {
  switch (view.proposalState) {
    case 'waiting':
      return <p className="row muted" role="status"><span className="ai-ring" aria-hidden="true" /><span>The assistant prepares the next step…</span></p>
    case 'failed':
      return <ErrorNote error={view.proposalError} />
    case 'none':
      return <p className="muted">There is no proposal now. The assistant can read what is known about the product and suggest one step.</p>
    case 'nothing':
      return <p className="muted">The assistant has nothing more important to propose now. Write to it when something changes.</p>
    default:
      return null
  }
}

type LeadPress = 'notNow' | 'propose'

function LeadActions({ proposal, state, busy, press }: { proposal: AssistantProposal | null; state: AssistantView['proposalState']; busy: boolean; press: (what: LeadPress) => void }) {
  const screen = screenOf(proposal)
  const retry = state === 'failed'
  const ask = retry || state === 'none'
  return (
    <div className="row">
      {screen && <a className="btn btn-primary" href={`#/${screen.id}`}><span>Open the screen</span>: <span>{screen.label}</span></a>}
      {ask && <Button variant="primary" disabled={busy} onClick={() => press('propose')} data-testid="assistant-lead-retry">{retry ? 'Retry' : 'Suggest the next step'}</Button>}
      <Button variant={screen || ask ? 'ghost' : 'primary'} onClick={() => setAssistantOpen(true)} data-testid="assistant-lead-discuss">Discuss</Button>
      {proposal && state !== 'waiting' && <Button disabled={busy} onClick={() => press('notNow')} data-testid="assistant-lead-not-now">Not now</Button>}
    </div>
  )
}

/** The assistant's leading proposal, first on the Overview: the same one the panel shows. */
export function LeadCard({ productId }: { productId: string }) {
  const { data: view } = useQuery('assistant.view', { productId }, ['assistant'])
  const [press, state] = useAction((what: LeadPress) =>
    what === 'propose' ? call('assistant.propose', { productId }) : call('assistant.notNow', { productId, proposalId: view!.proposal!.id }))
  if (!view) return null
  const said = view.proposal
  const proposal = said?.proposal ?? null
  return (
    <Card className="assist-lead" title="What matters most now" actions={<Badge>Proposed by the assistant</Badge>}>
      <div className="stack" data-testid="assistant-lead">
        {said && proposal && <LeadProposal proposal={proposal} program={said.program} />}
        <LeadState view={view} />
        <ErrorNote error={state.error} />
        <LeadActions proposal={proposal} state={view.proposalState} busy={state.busy} press={(what) => void press(what)} />
      </div>
    </Card>
  )
}
