import { ASSISTANT_SCREENS } from '../../../shared/assistant'
import { call, useAction, useQuery } from '../hooks'
import { Badge, Button, Card, ErrorNote } from '../ui'
import { setAssistantOpen } from './open-state'
import './assistant.css'

/** The assistant's leading proposal, first on the Overview: the same one the panel shows. */
export function LeadCard({ productId }: { productId: string }) {
  const { data: view } = useQuery('assistant.view', { productId }, ['assistant'])
  const [press, state] = useAction((what: 'notNow' | 'propose') =>
    what === 'propose' ? call('assistant.propose', { productId }) : call('assistant.notNow', { productId, proposalId: view!.proposal!.id }))
  if (!view) return null
  const said = view.proposal
  const proposal = said?.proposal
  const screen = proposal && proposal.step !== 'describe' && proposal.where !== 'research' ? ASSISTANT_SCREENS.find((item) => item.id === proposal.where) : undefined
  const waiting = view.proposalState === 'waiting'
  const retry = view.proposalState === 'failed'
  const ask = retry || view.proposalState === 'none'
  return (
    <Card className="assist-lead" title="What matters most now" actions={<Badge>Proposed by the assistant</Badge>}>
      <div className="stack" data-testid="assistant-lead">
        {proposal && <div>
          <p><strong translate={said.program ? undefined : 'no'}>{proposal.title}</strong></p>
          <p className="muted" translate={said.program ? undefined : 'no'}>{proposal.reason}</p>
          {proposal.where === 'none' && <p className="muted">The application has no screen for this step: you do it outside it.</p>}
        </div>}
        {waiting && <p className="row muted" role="status"><span className="ai-ring" aria-hidden="true" /><span>The assistant prepares the next step…</span></p>}
        {view.proposalState === 'failed' && <ErrorNote error={view.proposalError} />}
        {view.proposalState === 'none' && <p className="muted">There is no proposal now. The assistant can read what is known about the product and suggest one step.</p>}
        {view.proposalState === 'nothing' && <p className="muted">The assistant has nothing more important to propose now. Write to it when something changes.</p>}
        <ErrorNote error={state.error} />
        <div className="row">
          {screen && <a className="btn btn-primary" href={`#/${screen.id}`}><span>Open the screen</span>: <span>{screen.label}</span></a>}
          {ask && <Button variant="primary" disabled={state.busy} onClick={() => void press('propose')} data-testid="assistant-lead-retry">{retry ? 'Retry' : 'Suggest the next step'}</Button>}
          <Button variant={screen || ask ? 'ghost' : 'primary'} onClick={() => setAssistantOpen(true)} data-testid="assistant-lead-discuss">Discuss</Button>
          {proposal && !waiting && <Button disabled={state.busy} onClick={() => void press('notNow')} data-testid="assistant-lead-not-now">Not now</Button>}
        </div>
      </div>
    </Card>
  )
}
