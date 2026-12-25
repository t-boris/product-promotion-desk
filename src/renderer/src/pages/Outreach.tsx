import { useState, type FormEvent } from 'react'
import { EMPTY_BRIEF, type CampaignBrief, type CampaignRow, type Cleanup, type CriterionEvent, type OutreachHome } from '../../../shared/outreach'
import type { AnalysisView, StudyDetail } from '../../../shared/research'
import type { Id, Product } from '../../../shared/types'
import { call, useAction, useQuery } from '../hooks'
import { usePaging } from '../list-paging'
import { outreachHref, outreachNewHref, parseOutreachHash } from '../route'
import { Badge, Button, Card, Disclosure, EmptyState, ErrorNote, Hint, Loading, formatTime, useMainVariant } from '../ui'
import { useHash } from '../use-hash'
import { ProductScreen } from './ProductScreen'
import { ShowMore } from './ShowMore'
import { EVENT_LABEL, NEXT_LABEL, STATE_LABEL, STATE_TONE } from './outreach/labels'
import { Choice, Note, Table, Text, entries } from './outreach/parts'
import { Workspace } from './outreach/Workspace'
import './outreach.css'

export function OutreachPage() {
  return (
    <ProductScreen title="Work with companies" subtitle="From a question about a buyer to a repeat order" nextStage={false}>
      {(product) => <Campaigns product={product} />}
    </ProductScreen>
  )
}

function Campaigns({ product }: { product: Product }) {
  const route = parseOutreachHash(useHash())
  if (route.creating) return <NewCampaign key={route.studyId ?? 'own'} productId={product.id} studyId={route.studyId} linking={route.linking} />
  if (route.campaignId) return <Workspace key={route.campaignId} productId={product.id} campaignId={route.campaignId} route={route} />
  return <CampaignList productId={product.id} />
}

export function cleanupLine(cleanup: Cleanup | null): string {
  if (!cleanup) return ''
  if (cleanup.finishedAt) return 'Only the figures are left'
  if (cleanup.computers.length > 0) return 'The cleanup waits for another computer'
  return 'The cleanup is not finished'
}

const openNewCampaign = (): void => {
  window.location.hash = outreachNewHref()
}

function LinkLettersButton() {
  const open = (): void => {
    window.location.hash = outreachNewHref({ linking: true })
  }
  return <Button onClick={open} data-testid="outreach-link-first">Link sent letters</Button>
}

function CampaignList({ productId }: { productId: Id }) {
  const home = useQuery('outreach.home', { productId }, ['outreach'])
  if (home.error) return <ErrorNote error={home.error} />
  if (!home.data) return <Loading what="Loading campaigns" />
  if (home.data.campaigns.length === 0) {
    return (
      <EmptyState
        title="No campaigns yet"
        art="list"
        action={
          <>
            <Button variant="primary" onClick={openNewCampaign} data-testid="outreach-new">Start with a question</Button>
            <LinkLettersButton />
            <a className="btn" href="#/research">Take a conclusion from Research</a>
          </>
        }
      >
        Start with a question, or link the letters you have already sent yourself. Neither a study nor a list of companies is needed for that.
      </EmptyState>
    )
  }
  return <CampaignTable home={home.data} />
}

function CampaignLine({ campaign: c }: { campaign: CampaignRow }) {
  return (
    <tr>
      <td>
        <a href={outreachHref(c.id)} translate="no" className="outreach-name">{c.title}</a>
        <div className="muted small" translate="no">{c.question}</div>
      </td>
      <td><Badge tone={c.cleanup && !c.cleanup.finishedAt ? 'warn' : STATE_TONE[c.state]}>{STATE_LABEL[c.state]}</Badge></td>
      <td className="outreach-number">{c.companies}</td>
      <td className="outreach-number">{c.replied}</td>
      <td><NextStep campaign={c} /></td>
    </tr>
  )
}

/** What comes next in a campaign and when; of a finished one, what happens to its data. */
function NextStep({ campaign: c }: { campaign: CampaignRow }) {
  if (c.state === 'cleaned') return cleanupLine(c.cleanup)
  if (c.state === 'closed') return <><span>The data of companies is deleted on</span> <span>{formatTime(c.cleanupAt)}</span></>
  return (
    <>
      <div>{NEXT_LABEL[c.next]}</div>
      {c.nextCheckAt && <div className="muted small"><span>Next mail check</span> <span>{formatTime(c.nextCheckAt)}</span></div>}
      {c.windowEndsAt && <div className="muted small"><span>The period ends</span> <span>{formatTime(c.windowEndsAt)}</span></div>}
    </>
  )
}

function CampaignTable({ home }: { home: OutreachHome }) {
  const variant = useMainVariant()
  const paged = usePaging(home.campaigns, '')
  return (
    <div className="stack">
      <Card
        title="Campaigns"
        actions={
          <>
            <LinkLettersButton />
            <Button variant={variant} icon="plus" onClick={openNewCampaign} data-testid="outreach-new">New campaign</Button>
          </>
        }
      >
        <Table label="Campaigns" head={['Campaign and question', 'State', 'Companies', 'Answered', 'Next step']} testId="outreach-list">
          {paged.visible.map((c) => <CampaignLine key={c.id} campaign={c} />)}
        </Table>
        <ShowMore hidden={paged.hidden} total={paged.total} onMore={paged.more} testId="outreach-list-more" />
      </Card>
      <Hint>Campaigns belong to this product only. A mailbox shared with another product never opens its campaigns here.</Hint>
    </div>
  )
}

const DETAILS = [
  ['geography', 'Geography'], ['researchLanguage', 'Language of the study'], ['letterLanguage', 'Language of the letters'], ['companyType', 'Type of company'], ['buyerRole', 'Role of the buyer'], ['trigger', 'Reason to write now']
] as const

/** What a campaign made from a study starts with. */
type StudyStart = Pick<CampaignBrief, 'question' | 'decision' | 'geography' | 'researchLanguage'>

/** The study's question, and as the decision the next test of its newest conclusion, or the conclusion, or the decision the study was for. */
function startOf(study: StudyDetail, analysis: AnalysisView | undefined): StudyStart {
  const latest = analysis?.decisions[0]
  return { question: study.question, decision: latest?.nextTest || latest?.decision || study.pendingDecision, geography: study.geography, researchLanguage: study.language }
}

function NewCampaign({ productId, studyId, linking }: { productId: Id; studyId: Id | null; linking: boolean }) {
  const ref = { productId, studyId: studyId ?? '' }
  const study = useQuery('research.get', ref, [], { skip: !studyId })
  const analysis = useQuery('research.analysis', ref, [], { skip: !studyId })
  if (studyId && (study.error || analysis.error)) return <ErrorNote error={study.error ?? analysis.error} />
  if (studyId && (!study.data || !analysis.data)) return <Loading what="Loading study" />
  return <NewCampaignForm productId={productId} studyId={studyId} linking={linking} from={study.data ? startOf(study.data, analysis.data) : null} />
}

/** What must happen for the campaign to go on, as it is typed: nothing is asked for until the event is chosen. */
interface Goal {
  event: CriterionEvent | ''
  threshold: string
  days: string
  success: string
  weak: string
  insufficient: string
}
const NO_GOAL: Goal = { event: '', threshold: '1', days: '14', success: '', weak: '', insufficient: '' }

const OUTCOMES = [['success', 'What you do on success'], ['weak', 'What you do on a weak result'], ['insufficient', 'What you do with too little data']] as const

function criterionOf({ event, threshold, days, ...then }: Goal) {
  return event ? { event, threshold: Number(threshold), windowDays: Number(days), ...then } : null
}

function GoalFields({ goal, onChange }: { goal: Goal; onChange: (next: Goal) => void }) {
  const set = (key: keyof Goal) => (value: string) => onChange({ ...goal, [key]: value })
  return (
    <div className="outreach-fields">
      <Choice label="What must happen to go on" value={goal.event} onChange={set('event')} options={[['', 'Decide later'], ...entries(EVENT_LABEL)]} />
      {goal.event && (
        <>
          <Text label="In how many companies" type="number" value={goal.threshold} onChange={set('threshold')} />
          <Text label="In how many days" type="number" value={goal.days} onChange={set('days')} />
          {OUTCOMES.map(([key, label]) => <Text key={key} label={label} rows={2} value={goal[key]} onChange={set(key)} />)}
        </>
      )}
    </div>
  )
}

/** What the campaign cannot be created without, in words; null when nothing is missing. */
function missingIn(brief: CampaignBrief): string | null {
  if (!brief.question.trim()) return 'Write the question. Without it the result cannot be judged.'
  return !brief.title.trim() || !brief.decision.trim() ? 'The campaign needs a name and the decision you want to make.' : null
}

function NewCampaignForm({ productId, studyId, linking, from }: { productId: Id; studyId: Id | null; linking: boolean; from: StudyStart | null }) {
  const [brief, setBrief] = useState<Partial<CampaignBrief>>({ title: '', question: '', decision: '', geography: '', researchLanguage: '', ...from })
  const [goal, setGoal] = useState(NO_GOAL)
  const [save, saving] = useAction(async () => {
    const basis = studyId ? { studyId } : {}
    const view = await call('outreach.create', { productId, input: { ...brief, ...basis, criterion: criterionOf(goal) } })
    window.location.hash = outreachHref(view.campaign.id, linking ? 'import' : undefined)
  })
  const set = (key: keyof CampaignBrief) => (value: string) => setBrief((now) => ({ ...now, [key]: value }))
  const words: CampaignBrief = { ...EMPTY_BRIEF, ...brief }
  const missing = missingIn(words)
  const submit = (event: FormEvent): void => {
    event.preventDefault()
    if (!missing && !saving.busy) void save()
  }
  return (
    <Card title="New campaign" className="outreach-narrow">
      <form className="outreach-form" onSubmit={submit} data-testid="outreach-new-form">
        {from && <Note>The question, the assumptions and the conclusion of the study come along. If the study changes later, you are asked which version to keep. People from its discussions never become recipients.</Note>}
        <Text label="Name" value={words.title} onChange={set('title')} testId="outreach-title" />
        <Text label="Question" value={words.question} onChange={set('question')} rows={3} hint="What you want to learn about the buyer." testId="outreach-question" />
        <Text label="Decision you want to make" value={words.decision} onChange={set('decision')} rows={2} testId="outreach-decision" />
        <Disclosure title="Details, can wait">
          <div className="outreach-fields">
            {DETAILS.map(([key, label]) => <Text key={key} label={label} value={words[key]} onChange={set(key)} />)}
          </div>
          <GoalFields goal={goal} onChange={setGoal} />
        </Disclosure>
        <ErrorNote error={saving.error} />
        <div className="row outreach-form-actions">
          {missing && <Hint>{missing}</Hint>}
          <Button onClick={() => (window.location.hash = outreachHref())}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!!missing || saving.busy} data-testid="outreach-create">Create campaign</Button>
        </div>
      </form>
    </Card>
  )
}
