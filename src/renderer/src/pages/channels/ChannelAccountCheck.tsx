import type { ChannelAccountView } from '../../../../shared/channel-account'
import { call, useAction, useQuery } from '../../hooks'
import { Badge, Button, ErrorNote, formatTime } from '../../ui'

/** An address of the site as the owner reads it: host and path, and the number of a profile.php address. */
export function shownPlace(address: string): string {
  try {
    const url = new URL(address)
    const id = url.searchParams.get('id')
    return `${url.hostname.replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}${id ? `?id=${id}` : ''}`
  } catch {
    return address
  }
}

/**
 * The rows of the account check (DEC-105), in the channel's Status list: the other addresses the channel's place opens as, who the channel posts as (with
 * "Not this one" when a check kept it), how the last check went, and "Check the account now", which runs the check alone (nothing is published after it).
 * The button is busy while this channel's check runs, also when the page was opened again meanwhile; it is off, with the reason as its tooltip, for an
 * account the application has no browser of. Somebody else's page that is only watched shows one line instead of all that: nobody acts there, so there
 * is no profile to check.
 */
export function ChannelAccountCheck({ channelId, accountId }: { channelId: string; accountId: string }) {
  const view = useQuery('channels.accountCheck', { channelId }, ['channels', 'accounts'])
  const agent = useQuery('agent.state', { accountId }, ['accounts'])
  const [reject, rejecting] = useAction(() => call('channels.notThisIdentity', { channelId }))
  const [check, checking] = useAction(() => call('channels.runAccountCheck', { channelId }))
  if (!view.data) return null
  const run = agent.data
  const running = run?.kind === 'check' && run.channelId === channelId && run.status === 'running'
  return (
    <AccountCheckRows
      view={view.data}
      onReject={() => void reject()}
      rejecting={rejecting.busy}
      error={rejecting.error}
      onCheck={() => void check()}
      checking={checking.busy || running}
      checkError={checking.error}
    />
  )
}

export function AccountCheckRows({
  view,
  onReject,
  rejecting,
  error,
  onCheck,
  checking,
  checkError
}: {
  view: ChannelAccountView
  onReject: () => void
  rejecting: boolean
  error?: string | null
  onCheck: () => void
  checking: boolean
  checkError?: string | null
}) {
  const { places, postsAs, canReject, onlyWatched, cannotCheck, lastCheck } = view
  // Somebody else's page that is only watched: nobody acts there, so one plain line stands where the check's rows and its button would be.
  if (onlyWatched) {
    return (
      <>
        <AlsoOpensAs places={places} />
        <dt>Account check</dt>
        <dd className="muted" data-testid="channel-only-watched">
          {cannotCheck}
        </dd>
      </>
    )
  }
  return (
    <>
      <AlsoOpensAs places={places} />
      {postsAs && <PostsAs label={postsAs.label} canReject={canReject} onReject={onReject} rejecting={rejecting} error={error} />}
      <dt>Last account check</dt>
      <dd data-testid="channel-account-check" data-passed={lastCheck ? lastCheck.passed : undefined}>
        <LastCheckResult lastCheck={lastCheck} />
        <div className="row">
          <Button variant="ghost" onClick={onCheck} disabled={checking || cannotCheck !== null} title={cannotCheck ?? undefined} aria-busy={checking} data-testid="channel-check-now">
            {checking ? 'Checking…' : 'Check the account now'}
          </Button>
        </div>
        <ErrorNote error={checkError} />
      </dd>
    </>
  )
}

function AlsoOpensAs({ places }: { places: ChannelAccountView['places'] }) {
  if (places.length === 0) return null
  return (
    <>
      <dt>Also opens as</dt>
      <dd className="small" data-testid="channel-places">
        {places.map((place, index) => (
          <span key={place.address}>
            {index > 0 ? ', ' : ''}
            <span data-no-i18n>{shownPlace(place.address)}</span>
          </span>
        ))}
      </dd>
    </>
  )
}

function PostsAs({ label, canReject, onReject, rejecting, error }: { label: string; canReject: boolean; onReject: () => void; rejecting: boolean; error?: string | null }) {
  return (
    <>
      <dt>Posts as</dt>
      <dd data-testid="channel-posts-as">
        <span className="row">
          <span data-no-i18n>{label}</span>
          {canReject && <span className="muted" aria-hidden="true">·</span>}
          {canReject && (
            <Button variant="quiet" onClick={onReject} disabled={rejecting} data-testid="channel-not-this-identity">
              Not this one
            </Button>
          )}
        </span>
        <ErrorNote error={error} />
      </dd>
    </>
  )
}

function LastCheckResult({ lastCheck }: { lastCheck: ChannelAccountView['lastCheck'] }) {
  if (!lastCheck) return <span className="muted">Not checked yet</span>
  return (
    <>
      <Badge tone={lastCheck.passed ? 'good' : 'warn'}>{lastCheck.passed ? 'Passed' : 'Did not pass'}</Badge> <span className="muted">{formatTime(lastCheck.at)}</span>
      <div className="small" data-testid="channel-account-check-result">
        {lastCheck.result}
      </div>
    </>
  )
}
