import type { CloudView } from '../../../../shared/cloud'
import { call, useAction } from '../../hooks'
import { Button, Card, ErrorNote, Hint, formatTime } from '../../ui'
import { CloudProgressBlock } from './CloudProgressBlock'
import { CloudSignInForm } from './CloudSignInForm'
import { holderSavedLine, maskEmail } from './cloud-view'
import './cloud.css'

/**
 * "Cloud copy" in the Settings (layout approved by the owner on 2026-12-12): one copy of the work in the cloud, one active computer at a time.
 * Signed out it offers to create the copy or to sign in; the computer that holds the work says so, when it last saved, what it is doing (a
 * save with its progress, a hand-over), and offers Save now, Leave this computer and Sign out. A computer that does not hold the work never
 * shows the Settings: the window is the cloud copy's own screen then (CloudAwayScreen). Not drawn when this build has no cloud copy.
 */
export function CloudCard({ view }: { view: CloudView | undefined }) {
  if (!view?.available) return null
  return <Card title="Cloud copy">{view.signedIn ? <SignedIn view={view} /> : <SignedOut />}</Card>
}

function SignedOut() {
  return (
    <div className="stack" data-testid="cloud-card" data-role="off">
      <Hint>Keep a copy of all your work in the cloud, so you can continue on another computer. One computer works at a time.</Hint>
      <CloudSignInForm mode="start" />
    </div>
  )
}

/** What the holder is doing for another computer, or for "Leave this computer"; null when nothing. */
function HandoverNote({ view }: { view: CloudView }) {
  const to = view.handover ? view.handover.to : (view.request?.computerName ?? null)
  if (!view.handover && !view.request) return null
  return (
    <div className="note" role="status" data-testid="cloud-handover">
      {to ? (
        <>
          <span data-no-i18n>{to}</span> <span>asked for the work; finishing and saving…</span>
        </>
      ) : (
        'Leaving this computer: finishing what is running, then saving and letting go.'
      )}
    </div>
  )
}

function SignedIn({ view }: { view: CloudView }) {
  const [save, saving] = useAction(() => call('cloud.saveNow', undefined))
  const [leave, leaving] = useAction(() => call('cloud.leave', undefined))
  const [signOut, signingOut] = useAction(() => call('cloud.signOut', undefined))
  const holder = view.role === 'holder'
  const handing = view.handover !== null
  const savingNow = view.progress?.kind === 'save'
  return (
    <div className="stack" data-testid="cloud-card" data-role={view.role}>
      {holder ? (
        <p className="dot-line" data-testid="cloud-working-here">
          <span className="dot good" aria-hidden="true" />
          <span>
            <span>Working on this computer</span>{' '}
            <span className="muted" data-no-i18n>
              ({view.computerName})
            </span>
          </span>
        </p>
      ) : (
        <p className="dot-line">
          <span className="dot" aria-hidden="true" />
          <span>The work is on another computer.</span>
        </p>
      )}
      <p className="muted" data-testid="cloud-signed-in-as">
        <span>Signed in as</span> <span data-no-i18n>{maskEmail(view.email)}</span>
      </p>
      {holder && (
        <p className="muted" data-testid="cloud-saved">
          {holderSavedLine(view.savedAt ? formatTime(view.savedAt) : null)}
        </p>
      )}
      <HandoverNote view={view} />
      {view.progress && <CloudProgressBlock progress={view.progress} note={savingNow ? 'You can keep working; the copy finishes in the background.' : undefined} />}
      {view.sessionEnded && (
        <div className="stack" data-testid="cloud-session-ended">
          <div className="note warn" role="status">
            Sign in again to keep saving to the cloud
          </div>
          <CloudSignInForm mode="again" email={view.email} />
        </div>
      )}
      {view.secretsNotOpened && (
        <div className="note warn" role="status" data-testid="cloud-secrets-not-opened">
          The passwords and keys saved in the cloud could not be opened with this password; enter them again on this computer.
        </div>
      )}
      {!view.sessionEnded && <ErrorNote error={view.problem} />}
      <div className="row">
        {holder && (
          <Button onClick={() => void save()} disabled={saving.busy || savingNow || handing || view.sessionEnded} data-testid="cloud-save-now">
            Save now
          </Button>
        )}
        {holder && (
          <Button onClick={() => void leave()} disabled={leaving.busy || handing || view.sessionEnded} data-testid="cloud-leave">
            Leave this computer
          </Button>
        )}
        <Button onClick={() => void signOut()} disabled={signingOut.busy || handing} data-testid="cloud-sign-out">
          Sign out
        </Button>
      </div>
      <ErrorNote error={saving.error ?? leaving.error ?? signingOut.error} />
    </div>
  )
}
