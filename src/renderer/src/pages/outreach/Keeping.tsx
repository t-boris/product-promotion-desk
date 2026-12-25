import { useState, type ReactNode } from 'react'
import { KEEP_DAYS, type Aggregate, type Cleanup } from '../../../../shared/outreach'
import { call, useAction } from '../../hooks'
import { outreachHref } from '../../route'
import { Badge, Button, Card, ConfirmAction, Disclosure, ErrorNote, Hint } from '../../ui'
import { CRITERION_LABEL, DECISION_LABEL } from './labels'
import { Note, moment, useDesk, type Desk } from './parts'

/** What the deletion takes for good, said before the closure and again after it (REQ-030, REQ-037). */
function Lost({ done }: { done?: boolean }) {
  return (
    <ul data-testid="outreach-lost">
      <li>{done ? 'The history of orders and payments of single companies was deleted for good.' : 'The history of orders and payments of single companies is lost for good.'}</li>
      <li>The conclusions can no longer be checked against their sources.</li>
      <li>A repeat order that comes later cannot be linked to this campaign and does not change its figures.</li>
      {!done && <li>The older restore points of the whole database are deleted too, with the other work in them. The work as it is now stays.</li>}
      {!done && <li>A computer that is switched off cleans its copy at its next start, so the deletion may end later than day 90.</li>}
    </ul>
  )
}

/** What becomes of the data: the closure, its 90 days, and the way back. */
export function KeepingCard({ desk: { view, campaign, run, busy } }: { desk: Desk }) {
  const { campaign: c } = view
  const [remove, removing] = useAction(async () => { await call('outreach.delete', campaign); window.location.hash = outreachHref() })
  const [exported, exporting] = useAction(async () => call('outreach.export', campaign))
  const [path, setPath] = useState<string | null>(null)
  const [shown, setShown] = useState<string | null>(null)
  const [show, showing] = useAction(async () => setShown((await call('outreach.export.text', campaign)).text))
  const what = 'Everything of single companies goes: cards, contacts, trials, orders, payments, costs, conclusions, letters and links to the mail. The figures of the whole campaign and the list of who asked not to be written to stay.'
  return (
    <Disclosure title="Closing and the data of companies" defaultOpen={c.state === 'closed'} testId="outreach-keeping">
      <div className="stack">
        {c.state === 'closed' ? (
          <Note tone="warn" actions={<Button disabled={busy} onClick={() => void run('outreach.reopen')} data-testid="outreach-reopen">Open again</Button>}>
            <span>The campaign is closed. Its data of companies is deleted on</span> <strong>{moment(c.cleanupAt, c.watch.timezone)}</strong>
          </Note>
        ) : <Hint><span>The campaign is open, so nothing is deleted. After you close it, the data of companies is kept for 90 days.</span> <span>If you close it now, the data is deleted on</span> <strong data-testid="outreach-cleanup-date">{moment(new Date(Date.parse(view.now) + KEEP_DAYS * 86_400_000).toISOString(), c.watch.timezone)}</strong></Hint>}
        <Hint>{what}</Hint>
        <Hint>The deletion reaches this computer, the cloud copy and the copies set aside on your computers. Letters in Gmail stay where they are.</Hint>
        <Lost />
        <Hint>Open the campaign again before that day and nothing is deleted. A campaign that is open or paused is never deleted by itself.</Hint>
        <ErrorNote error={removing.error ?? exporting.error ?? showing.error} />
        {shown !== null && <><Hint>This is all the file will hold. Read it before you pass it on: a name the application does not know would stay in it.</Hint><pre className="outreach-diff" translate="no" data-testid="outreach-export-shown">{shown}</pre></>}
        {path && <Hint role="status"><span>Saved to</span> <span translate="no">{path}</span></Hint>}
        <div className="row">
          <Button disabled={showing.busy} onClick={() => void show()} data-testid="outreach-export-show">Show what is exported</Button>
          <Button disabled={exporting.busy} onClick={() => void exported().then((done) => done?.path && setPath(done.path))} data-testid="outreach-export">Export without personal data</Button>
          {c.state !== 'closed' && <ConfirmAction label="Close the campaign" question="Close this campaign? Checks and work of the AI stop. You can open it again within 90 days." confirmLabel="Close the campaign" variant="secondary" disabled={busy} onConfirm={() => run('outreach.close')} testId="outreach-close" confirmTestId="outreach-close-confirm" />}
          {c.state === 'closed' && <ConfirmAction label="Delete the data now" question="Delete the data of the companies now? This cannot be undone." confirmLabel="Delete the data" disabled={busy} onConfirm={() => run('outreach.clean')} testId="outreach-clean" confirmTestId="outreach-clean-confirm" />}
          {view.companies.length === 0 && c.state !== 'closed' && <ConfirmAction label="Delete campaign" question="Delete this campaign for good? It has no companies." confirmLabel="Delete campaign" variant="quiet" disabled={removing.busy} onConfirm={() => remove()} testId="outreach-delete" confirmTestId="outreach-delete-confirm" />}
        </div>
      </div>
    </Disclosure>
  )
}

/** What stays of a campaign whose data of companies was deleted: its figures, and how far the deletion got. */
export function Cleaned({ desk: { view, campaign } }: { desk: Desk }) {
  const { campaign: { aggregate }, cleanup } = view
  const [remove, removing] = useAction(async () => { await call('outreach.delete', campaign); window.location.hash = outreachHref() })
  const [exported, exporting] = useAction(async () => call('outreach.export', campaign))
  return (
    <>
      <Card title="What is left">
        {aggregate ? <KeptFigures figures={aggregate} /> : <Hint>No figures were kept.</Hint>}
        <Lost done />
      </Card>
      {cleanup && <CleanupCard cleanup={cleanup} />}
      <ErrorNote error={removing.error ?? exporting.error} />
      <div className="row">
        <Button disabled={exporting.busy} onClick={() => void exported()}>Export the figures</Button>
        {cleanup?.finishedAt && <ConfirmAction label="Delete campaign" question="Delete the figures of this campaign as well?" confirmLabel="Delete campaign" variant="quiet" disabled={removing.busy} onConfirm={() => remove()} />}
      </div>
    </>
  )
}

function KeptFigures({ figures: a }: { figures: Aggregate }) {
  return (
    <dl className="kv" data-testid="outreach-aggregate">
      <dt>Companies</dt><dd>{a.companies}</dd>
      <dt>Letters sent</dt><dd>{a.letters}</dd>
      <dt>Companies that answered</dt><dd>{a.replied}</dd>
      <dt>Not delivered</dt><dd>{a.bounced}</dd>
      <dt>Tasks</dt><dd>{a.tasks}</dd>
      <dt>Showings</dt><dd>{a.shown}</dd>
      <dt>Companies that paid</dt><dd>{a.paidCompanies}</dd>
      <dt>Companies that came back</dt><dd>{a.repeated}</dd>
      <dt>Criterion</dt><dd>{CRITERION_LABEL[a.criterion]}</dd>
      <dt>Your decision</dt><dd>{a.decision ? DECISION_LABEL[a.decision] : 'None'}</dd>
    </dl>
  )
}

const deletedBadge = (done: boolean): ReactNode => <Badge tone={done ? 'good' : 'warn'}>{done ? 'Deleted' : 'Waiting'}</Badge>

function cloudState(cloud: Cleanup['cloud']): ReactNode {
  if (cloud === 'none') return 'There is none'
  if (cloud === 'signed_out') return 'Sign in to the cloud copy: it still has the data'
  return deletedBadge(cloud === 'done')
}

/** Every place that held the data of companies, and whether it is gone from there. */
function CleanupCard({ cleanup: k }: { cleanup: Cleanup }) {
  const { run, busy } = useDesk()
  return (
    <Card title="Cleanup" actions={<Badge tone={k.finishedAt ? 'good' : 'warn'}>{k.finishedAt ? 'Finished' : 'Not finished'}</Badge>}>
      <dl className="kv" data-testid="outreach-cleanup">
        <dt>This computer</dt><dd>{deletedBadge(k.local)}</dd>
        <dt>Copies set aside here</dt><dd>{deletedBadge(k.aside)}</dd>
        <dt>Cloud copy</dt><dd>{cloudState(k.cloud)}</dd>
        {k.computers.map((c) => (
          <div key={c.id} className="outreach-contents">
            <dt translate="no">{c.name}</dt>
            <dd>
              <div>Start the application there once: it cleans its own copies.</div>
              <ConfirmAction label="This computer is gone" question="Stop waiting for it? If it is ever started again, its old copy still has the data until then." confirmLabel="Stop waiting" variant="quiet" disabled={busy} onConfirm={() => run('outreach.forgetComputer', { computerId: c.id })} />
            </dd>
          </div>
        ))}
      </dl>
      <ErrorNote error={k.error} />
      {!k.finishedAt && <Button disabled={busy} onClick={() => void run('outreach.clean')} data-testid="outreach-clean-again">Try again</Button>}
    </Card>
  )
}
