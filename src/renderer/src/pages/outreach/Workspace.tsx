import type { ReactNode } from 'react'
import { useState } from 'react'
import { KEEP_DAYS, OUTREACH_TABS, type CampaignView, type OutreachTab } from '../../../../shared/outreach'
import type { Id } from '../../../../shared/types'
import { AiProgressPanel } from '../../AiProgress'
import { call, useAction, useQuery } from '../../hooks'
import { outreachHref, type OutreachRoute } from '../../route'
import { tabAfterKey } from '../../tab-keys'
import { Badge, Button, Card, ConfirmAction, Disclosure, EmptyState, ErrorNote, Hint, Loading, ObjectHeader } from '../../ui'
import { CompaniesTab } from './CompaniesTab'
import { ImportLetters } from './Import'
import { CRITERION_LABEL, DECISION_LABEL, JOB_LABEL, MAILBOX_LABEL, MAILBOX_TONE, NEXT_LABEL, NEXT_TAB, STATE_LABEL, STATE_TONE, TAB_LABEL } from './labels'
import { LettersTab } from './LettersTab'
import { MarketTab } from './MarketTab'
import { OfferTab } from './OfferTab'
import { DeskContext, FormBox, Note, Text, moment, useRun, type Desk } from './parts'
import { RepliesTab } from './RepliesTab'
import { ResultTab } from './ResultTab'

const TABS: Record<OutreachTab, () => ReactNode> = { market: () => <MarketTab />, offer: () => <OfferTab />, companies: () => <CompaniesTab />, letters: () => <LettersTab />, replies: () => <RepliesTab />, result: () => <ResultTab /> }

/** The tab with the next step, for an address that names none. */
export function startTab(view: CampaignView): OutreachTab {
  const place = NEXT_TAB[view.next]
  return place === 'import' ? (view.campaign.research ? 'market' : 'companies') : place
}

export function Workspace({ productId, campaignId, route }: { productId: Id; campaignId: Id; route: OutreachRoute }) {
  const ref = { productId, campaignId }
  const query = useQuery('outreach.get', ref, ['outreach'])
  const action = useRun(ref)
  const back = <Button variant="quiet" onClick={() => (window.location.hash = outreachHref())} data-testid="outreach-back">All campaigns</Button>
  if (query.error && !query.data) return <EmptyState title="The campaign is not available" art="list" action={back}>It is not a campaign of this product, or it was deleted. Nothing of it is shown.</EmptyState>
  const view = query.data
  if (!view) return <Loading what="Loading campaign" />
  const { state } = view.campaign
  const locked = state === 'closed' || state === 'cleaned'
  const desk: Desk = { view, campaign: ref, run: action.run, busy: action.busy, locked, idle: locked || state === 'paused' || view.job !== null || action.busy }
  return (
    <DeskContext.Provider value={desk}>
      <div className="stack outreach-desk" data-testid="outreach-desk">
        <div>{back}</div>
        <Head desk={desk} />
        <ErrorNote error={action.error ?? query.error} />
        {view.job ? (
          <Card>
            <div className="row outreach-between" data-testid="outreach-job">
              <span><strong>{JOB_LABEL[view.job.kind]}</strong> <span className="muted">{view.job.total > 1 ? `${view.job.done} / ${view.job.total}` : ''}</span> <span className="muted" translate="no">{view.job.now}</span></span>
              <Button disabled={action.busy} onClick={() => void action.run('outreach.stop')} data-testid="outreach-stop">Stop</Button>
            </div>
            <AiProgressPanel subject={campaignId} />
          </Card>
        ) : <ErrorNote error={view.jobError} />}
        {state === 'cleaned' ? <Cleaned desk={desk} /> : route.importing && !locked ? <ImportLetters /> : <Tabs desk={desk} tab={route.tab ?? startTab(view)} />}
        {state !== 'cleaned' && !route.importing && <KeepingCard desk={desk} />}
      </div>
    </DeskContext.Provider>
  )
}

function Head({ desk: { view, run, locked, idle, busy } }: { desk: Desk }) {
  const { campaign, numbers, mailbox } = view
  const [editing, setEditing] = useState(false)
  const [brief, setBrief] = useState(campaign)
  const zone = campaign.watch.timezone
  const sent = numbers.repliedOf.sent.length
  // No answer is a finding only about what was read; without a complete reading the count is not shown as a zero.
  const read = campaign.watch.checkedTo !== null
  const figures: [string, ReactNode][] = [
    ['companies', numbers.companies], ['letters sent', numbers.letters],
    ['companies answered', !sent ? '—' : read || numbers.repliedOf.replied.length ? `${numbers.repliedOf.replied.length} / ${sent}` : <span className="muted">Not checked</span>],
    ['messages of people', numbers.humanMessages], ['automatic replies', numbers.autoReplies], ['not delivered', numbers.bounced], ['tasks', numbers.tasks], ['showings', numbers.shown]
  ]
  return (
    <div className="stack outreach-head">
      <ObjectHeader
        title={<span translate="no">{campaign.title}</span>}
        meta={<Badge tone={STATE_TONE[campaign.state]}>{STATE_LABEL[campaign.state]}</Badge>}
        actions={!locked && (
          <>
            {mailbox.state === 'connected' && numbers.letters > 0 && <Button disabled={idle} onClick={() => void run('outreach.check')} data-testid="outreach-check">Check the mail now</Button>}
            <Button icon={campaign.state === 'paused' ? 'play' : 'pause'} disabled={busy} onClick={() => void run('outreach.pause', { paused: campaign.state !== 'paused' })} data-testid="outreach-pause">{campaign.state === 'paused' ? 'Resume' : 'Pause'}</Button>
            <Button disabled={busy} onClick={() => { setBrief(campaign); setEditing(!editing) }}>Edit</Button>
          </>
        )}
      />
      <p className="outreach-question" translate="no">{campaign.question}</p>
      {editing && !locked && (
        <Card title="Edit campaign">
          <FormBox onCancel={() => setEditing(false)} onSubmit={() => run('outreach.update', { input: brief })} testId="outreach-edit">
            <Text label="Name" value={brief.title} onChange={(title) => setBrief({ ...brief, title })} />
            <Text label="Question" rows={2} value={brief.question} onChange={(question) => setBrief({ ...brief, question })} />
            <Text label="Decision you want to make" rows={2} value={brief.decision} onChange={(decision) => setBrief({ ...brief, decision })} />
            <div className="outreach-fields">
              <Text label="Geography" value={brief.geography} onChange={(geography) => setBrief({ ...brief, geography })} />
              <Text label="Language of the study" value={brief.researchLanguage} onChange={(researchLanguage) => setBrief({ ...brief, researchLanguage })} />
              <Text label="Language of the letters" value={brief.letterLanguage} onChange={(letterLanguage) => setBrief({ ...brief, letterLanguage })} />
              <Text label="Type of company" value={brief.companyType} onChange={(companyType) => setBrief({ ...brief, companyType })} />
              <Text label="Role of the buyer" value={brief.buyerRole} onChange={(buyerRole) => setBrief({ ...brief, buyerRole })} />
              <Text label="Reason to write now" value={brief.trigger} onChange={(trigger) => setBrief({ ...brief, trigger })} />
            </div>
          </FormBox>
        </Card>
      )}
      {campaign.state !== 'cleaned' && (
        <>
          <dl className="outreach-meta">
            <div><dt>Offer</dt><dd>{view.offers.length ? <><span>Version</span> <span>{view.offers.at(-1)!.version}</span></> : <span className="muted">Not written yet</span>}</dd></div>
            <div><dt>Working mailbox</dt><dd><Badge tone={MAILBOX_TONE[mailbox.state]}>{MAILBOX_LABEL[mailbox.state]}</Badge> <span translate="no">{mailbox.state === 'none' ? '' : mailbox.connected}</span></dd></div>
            <div><dt>Mail read completely up to</dt><dd>{read ? moment(campaign.watch.checkedTo, zone) : <span className="muted">Mail not read yet</span>}</dd></div>
            <div><dt>Time zone of the campaign</dt><dd translate="no">{zone}</dd></div>
          </dl>
          <ul className="outreach-figures" data-testid="outreach-figures">
            {figures.map(([label, value]) => <li key={label}><strong>{value}</strong><span>{label}</span></li>)}
          </ul>
          <Hint>Delivery and opening of a letter are not known: Gmail does not report them.</Hint>
          {campaign.watch.error && <Note tone="warn">The last check did not finish. The figures are the last confirmed ones; whether there are new answers is not known.</Note>}
          {!locked && (
            <div className="row outreach-next" data-testid="outreach-next">
              <Badge tone="info">Next step</Badge>
              <a href={outreachHref(campaign.id, NEXT_TAB[view.next])}>{NEXT_LABEL[view.next]}</a>
            </div>
          )}
        </>
      )}
      {campaign.state === 'paused' && <Note tone="warn">The campaign is paused. Searching, writing, drafts and mail checks are stopped. After you resume it, the time in between is read once.</Note>}
    </div>
  )
}

function Tabs({ desk: { view }, tab }: { desk: Desk; tab: OutreachTab }) {
  const open = (next: OutreachTab): void => { window.location.hash = outreachHref(view.campaign.id, next) }
  const counts: Partial<Record<OutreachTab, number>> = { companies: view.companies.length, letters: view.letters.length, replies: view.events.filter((e) => e.link === 'review').length }
  return (
    <>
      <div className="tabs" role="tablist" aria-label="Sections of the campaign">
        {OUTREACH_TABS.map((id) => (
          <button
            key={id} type="button" role="tab" id={`outreach-tab-${id}`} aria-selected={tab === id} aria-controls={`outreach-panel-${id}`} tabIndex={tab === id ? 0 : -1} className={`tab${tab === id ? ' active' : ''}`} onClick={() => open(id)} data-testid={`outreach-tab-${id}`}
            onKeyDown={(event) => {
              const next = tabAfterKey(OUTREACH_TABS, id, event.key)
              if (next === null) return
              event.preventDefault()
              open(next)
              document.getElementById(`outreach-tab-${next}`)?.focus()
            }}
          >
            <span>{TAB_LABEL[id]}</span>
            {!!counts[id] && <span className="outreach-count">{counts[id]}</span>}
          </button>
        ))}
      </div>
      <div className="stack" role="tabpanel" id={`outreach-panel-${tab}`} aria-labelledby={`outreach-tab-${tab}`} key={tab}>{TABS[tab]()}</div>
    </>
  )
}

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

export function Cleaned({ desk: { view, campaign, run, busy } }: { desk: Desk }) {
  const a = view.campaign.aggregate, k = view.cleanup
  const [remove, removing] = useAction(async () => { await call('outreach.delete', campaign); window.location.hash = outreachHref() })
  const [exported, exporting] = useAction(async () => call('outreach.export', campaign))
  const done = (ok: boolean): ReactNode => <Badge tone={ok ? 'good' : 'warn'}>{ok ? 'Deleted' : 'Waiting'}</Badge>
  return (
    <>
      <Card title="What is left">
        {a ? (
          <dl className="kv" data-testid="outreach-aggregate">
            <dt>Companies</dt><dd>{a.companies}</dd><dt>Letters sent</dt><dd>{a.letters}</dd><dt>Companies that answered</dt><dd>{a.replied}</dd><dt>Not delivered</dt><dd>{a.bounced}</dd><dt>Tasks</dt><dd>{a.tasks}</dd><dt>Showings</dt><dd>{a.shown}</dd>
            <dt>Companies that paid</dt><dd>{a.paidCompanies}</dd><dt>Companies that came back</dt><dd>{a.repeated}</dd><dt>Criterion</dt><dd>{CRITERION_LABEL[a.criterion]}</dd><dt>Your decision</dt><dd>{a.decision ? DECISION_LABEL[a.decision] : 'None'}</dd>
          </dl>
        ) : <Hint>No figures were kept.</Hint>}
        <Lost done />
      </Card>
      {k && (
        <Card title="Cleanup" actions={<Badge tone={k.finishedAt ? 'good' : 'warn'}>{k.finishedAt ? 'Finished' : 'Not finished'}</Badge>}>
          <dl className="kv" data-testid="outreach-cleanup">
            <dt>This computer</dt><dd>{done(k.local)}</dd>
            <dt>Copies set aside here</dt><dd>{done(k.aside)}</dd>
            <dt>Cloud copy</dt><dd>{k.cloud === 'none' ? 'There is none' : k.cloud === 'signed_out' ? 'Sign in to the cloud copy: it still has the data' : done(k.cloud === 'done')}</dd>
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
      )}
      <ErrorNote error={removing.error ?? exporting.error} />
      <div className="row">
        <Button disabled={exporting.busy} onClick={() => void exported()}>Export the figures</Button>
        {k?.finishedAt && <ConfirmAction label="Delete campaign" question="Delete the figures of this campaign as well?" confirmLabel="Delete campaign" variant="quiet" disabled={removing.busy} onConfirm={() => remove()} />}
      </div>
    </>
  )
}

