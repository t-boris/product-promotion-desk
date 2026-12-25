import type { Account, Profile } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Button, ErrorNote } from '../../ui'
import { profileFillReason } from '../accounts/account-browser-reason'
import { AgentRunPanel } from './AgentRunPanel'

/** "Fill in the profile on the site (AI)" for a signed-in account, and what the AI is doing there. An AI helper: never the filled button. */
export function FillProfile({ profile, account }: { profile: Profile; account: Account }) {
  const agent = useQuery('agent.state', { accountId: account.id }, ['accounts'])
  const canFill = useQuery('agent.canStart', { accountId: account.id, kind: 'profile' }, ['accounts', 'settings'])
  const [fill, filling] = useAction(() => call('agent.start', { accountId: account.id, kind: 'profile' }))
  const [stop, stopping] = useAction(() => call('agent.stop', { accountId: account.id }))
  const run = agent.data ?? null
  const signedIn = account.status === 'ready'
  const browser = useQuery('accounts.browser', { accountId: account.id }, ['accounts'])
  const reason = profileFillReason(signedIn, browser.data, canFill.data)
  return (
    <div className="stack">
      <FillButton accountId={account.id} starting={filling.busy} working={run?.status === 'running'} reason={reason} onFill={() => void fill()} />
      <ErrorNote error={filling.error ?? stopping.error} />
      {run?.kind === 'profile' && <AgentRunPanel run={run} onStop={() => void stop()} stopping={stopping.busy} testId={`profile-run-${account.id}`} />}
      {profile.status !== 'approved' && signedIn && <p className="muted small">The profile has to be approved before the AI fills it in.</p>}
    </div>
  )
}

/** The button, with the reason it cannot be pressed beside it (none while the AI is at work: its panel says that). */
function FillButton({ accountId, starting, working, reason, onFill }: { accountId: string; starting: boolean; working: boolean; reason: string | null; onFill: () => void }) {
  return (
    <div className="row">
      <Button variant="secondary" onClick={onFill} disabled={starting || working || reason !== null} data-testid={`profile-fill-${accountId}`}>
        {starting ? 'Starting…' : 'Fill in the profile on the site (AI)'}
      </Button>
      {reason && !working && (
        <span className="muted small row-note" data-testid={`profile-fill-why-${accountId}`}>
          {reason}
        </span>
      )}
    </div>
  )
}
