import { useEffect } from 'react'
import type { CloudView } from '../../../../shared/cloud'
import { call, useAction } from '../../hooks'
import { Button, ConfirmAction, ErrorNote, formatTime } from '../../ui'
import { CloudProgressBlock } from './CloudProgressBlock'
import {
  askedLine,
  keptAsideLine,
  maskEmail,
  notComingLine,
  savedThereLine,
  switchedOffLine,
  takenOverLine,
  waitingTitle,
  type AwayRole
} from './cloud-view'
import './cloud.css'

const timeOrNull = (iso: string | null): string | null => (iso ? formatTime(iso) : null)

/**
 * The window of a computer that does not hold the work (layouts approved by the owner on 2026-12-12). It takes the place of the whole
 * application, menu included: what is on this computer is an older copy, and whatever is changed in it would be replaced by the next
 * download. It says where the work is and offers to move it here; while waiting, to take it over; while the work comes, its progress (the
 * application then starts again by itself); after a take-over by another computer, what was kept aside here.
 */
export function CloudAwayScreen({ view, role }: { view: CloudView; role: AwayRole }) {
  // One look at the cloud when the screen is shown, so "last saved there" is the cloud's; a computer that does not hold the work makes no
  // periodic calls. The waiting computer looks by itself, and a download needs none.
  useEffect(() => {
    if (role === 'elsewhere' || role === 'lost') void call('cloud.refresh', undefined).catch(() => undefined)
  }, [role])

  return (
    <div className="cloud-away" data-testid="cloud-away" data-role={role}>
      {/* The band under the window buttons: the window is dragged by it, as by the toolbar of the application. */}
      <div className="cloud-away-band" aria-hidden="true" />
      <div className="cloud-away-body">
        <section className="cloud-away-panel" aria-labelledby="cloud-away-title">
          {/* The application's mark and name, as at the top of its menu. */}
          <div className="brand cloud-away-brand">
            <span className="brand-mark" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            <span>Promotion Desk</span>
          </div>
          {role === 'taking' ? <Taking view={view} /> : role === 'waiting' ? <Waiting view={view} /> : <Elsewhere view={view} lost={role === 'lost'} />}
          {role !== 'taking' && <Footer view={view} />}
        </section>
      </div>
    </div>
  )
}

/** Another computer holds the work (or none does): where it is, when it was last saved there, and "Move the work here". */
function Elsewhere({ view, lost }: { view: CloudView; lost: boolean }) {
  const [move, moving] = useAction(() => call('cloud.moveHere', undefined))
  return (
    <>
      <h1 id="cloud-away-title" data-testid="cloud-away-title">
        {view.holderName ? (
          <>
            <span>Promotion Desk is working on</span> <span data-no-i18n>{view.holderName}</span>
          </>
        ) : (
          'No computer holds the work now'
        )}
      </h1>
      <p className="muted" data-testid="cloud-saved-there">
        {savedThereLine(timeOrNull(view.savedAt), view.holderName !== null)}
      </p>
      {lost && (
        <div className="note warn" data-testid="cloud-lost">
          <p>{takenOverLine(view.holderName, timeOrNull(view.lostAt))}</p>
          <p>{keptAsideLine(timeOrNull(view.lostSavedAt))}</p>
          {view.leftBehind && (
            <code className="small" data-testid="cloud-left-behind">
              {view.leftBehind}
            </code>
          )}
        </div>
      )}
      <ErrorNote error={view.problem} />
      <div className="row">
        <Button variant="primary" onClick={() => void move()} disabled={moving.busy} data-testid="cloud-move-here">
          Move the work here
        </Button>
      </div>
      <ErrorNote error={moving.error} />
    </>
  )
}

/** This computer asked for the work: the holder hands it over at its next look. If it is switched off, the work can be taken over now. */
function Waiting({ view }: { view: CloudView }) {
  const [take, taking] = useAction(() => call('cloud.takeOver', undefined))
  return (
    <>
      <h1 id="cloud-away-title" data-testid="cloud-away-title">
        {waitingTitle(view.holderName)}
      </h1>
      <p className="muted" data-testid="cloud-waiting-how">
        It checks every 15 minutes; if it is in the middle of publishing, it finishes first.
        {view.askedAt && (
          <>
            {' '}
            <span data-testid="cloud-asked-at">{askedLine(formatTime(view.askedAt))}</span>
          </>
        )}
      </p>
      <ErrorNote error={view.problem} />
      <div className="cloud-away-take" data-testid="cloud-take">
        <div className="row">
          <span>{switchedOffLine(view.holderName)}</span>
          <ConfirmAction
            label="Take over now"
            variant="ghost"
            question="Take the work over without waiting? What was changed there after its last save stays there and is not merged."
            confirmLabel="Take over now"
            onConfirm={() => take()}
            testId="cloud-take-over"
            confirmTestId="cloud-take-over-confirm"
          />
        </div>
        <p className="hint" data-testid="cloud-not-coming">
          {notComingLine(timeOrNull(view.savedAt))}
        </p>
      </div>
      <ErrorNote error={taking.error} />
    </>
  )
}

/** The work is being downloaded to this computer; the application starts again by itself when it is here. */
function Taking({ view }: { view: CloudView }) {
  const [retry, retrying] = useAction(() => call('cloud.moveHere', undefined))
  return (
    <>
      <h1 id="cloud-away-title" data-testid="cloud-away-title">
        Moving the work to this computer
      </h1>
      {view.progress ? (
        <CloudProgressBlock progress={view.progress} />
      ) : (
        !view.problem && (
          <p className="muted" role="status">
            Getting ready to download…
          </p>
        )
      )}
      <p className="muted">Promotion Desk starts again by itself when the work is here.</p>
      {view.problem && (
        <>
          <ErrorNote error={view.problem} />
          <div className="row">
            <Button onClick={() => void retry()} disabled={retrying.busy} data-testid="cloud-retry">
              Try again
            </Button>
          </div>
        </>
      )}
      <ErrorNote error={retrying.error} />
    </>
  )
}

/** Who is signed in, and Sign out: asked first, because this computer then works on its own older copy. */
function Footer({ view }: { view: CloudView }) {
  const [signOut, signingOut] = useAction(() => call('cloud.signOut', undefined))
  return (
    <footer className="cloud-away-foot" data-testid="cloud-away-foot">
      <div className="row">
        <span className="muted">
          <span>Signed in as</span> <span data-no-i18n>{maskEmail(view.email)}</span>
        </span>
        <span className="muted" aria-hidden="true">
          ·
        </span>
        <ConfirmAction
          label="Sign out"
          variant="quiet"
          question="Sign out? This computer will then work on its own older copy, without what was done on the other computer, and what is scheduled in that copy can go out from here."
          confirmLabel="Sign out"
          onConfirm={() => signOut()}
          testId="cloud-away-sign-out"
          confirmTestId="cloud-away-sign-out-confirm"
        />
      </div>
      <ErrorNote error={signingOut.error} />
    </footer>
  )
}
