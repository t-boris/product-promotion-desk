import type { ReactNode } from 'react'
import { OUTREACH_TABS, type CampaignView, type Job, type OutreachTab } from '../../../../shared/outreach'
import type { Id } from '../../../../shared/types'
import { AiProgressPanel } from '../../AiProgress'
import { useQuery } from '../../hooks'
import { outreachHref, type OutreachRoute } from '../../route'
import { tabAfterKey } from '../../tab-keys'
import { Button, Card, EmptyState, ErrorNote, Loading } from '../../ui'
import { CampaignHead } from './CampaignHead'
import { CompaniesTab } from './CompaniesTab'
import { ImportLetters } from './Import'
import { Cleaned, KeepingCard } from './Keeping'
import { JOB_LABEL, NEXT_TAB, TAB_LABEL } from './labels'
import { LettersTab } from './LettersTab'
import { MarketTab } from './MarketTab'
import { OfferTab } from './OfferTab'
import { DeskContext, useDesk, useRun, type Desk } from './parts'
import { RepliesTab } from './RepliesTab'
import { ResultTab } from './ResultTab'

export { Cleaned, KeepingCard } from './Keeping'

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
        <CampaignHead desk={desk} />
        <ErrorNote error={action.error ?? query.error} />
        {view.job ? <JobCard job={view.job} /> : <ErrorNote error={view.jobError} />}
        <CampaignBody desk={desk} route={route} />
      </div>
    </DeskContext.Provider>
  )
}

/** The work that is under way, and the way to stop it. */
function JobCard({ job }: { job: Job }) {
  const { campaign, run, busy } = useDesk()
  return (
    <Card>
      <div className="row outreach-between" data-testid="outreach-job">
        <span><strong>{JOB_LABEL[job.kind]}</strong> <span className="muted">{job.total > 1 ? `${job.done} / ${job.total}` : ''}</span> <span className="muted" translate="no">{job.now}</span></span>
        <Button disabled={busy} onClick={() => void run('outreach.stop')} data-testid="outreach-stop">Stop</Button>
      </div>
      <AiProgressPanel subject={campaign.campaignId} />
    </Card>
  )
}

/** What is under the head: what is left of a cleaned campaign, the linking of sent letters, or the tabs. */
function CampaignBody({ desk, route }: { desk: Desk; route: OutreachRoute }) {
  if (desk.view.campaign.state === 'cleaned') return <Cleaned desk={desk} />
  if (route.importing && !desk.locked) return <ImportLetters />
  return (
    <>
      <Tabs desk={desk} tab={route.tab ?? startTab(desk.view)} />
      {!route.importing && <KeepingCard desk={desk} />}
    </>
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
