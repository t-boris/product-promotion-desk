// The export of a campaign without anything of a single company (REQ-037).
import type { Aggregate, CampaignView, OutreachDecision } from '../../shared/outreach'
import { closedLink } from '../../shared/outreach-letters'
import { linkNames, withoutNames } from './names'
import { plainDomain } from './reading'

type Clean = (raw: string) => string

const STAGES = { sent: 'Sent, confirmed by the mailbox', replied: 'Answered', task: 'Gave a task and a date', shown: 'Shown to the client', paid: 'Paid', repeat: 'Came back with a new order' }
const day = (iso: string | null): string => (iso ? iso.slice(0, 10) : 'not known')

/** All that is left of a cleaned campaign: its figures. */
const keptFigures = (a: Aggregate): string[] => [
  `- Companies: ${a.companies}`,
  `- Letters sent: ${a.letters}`,
  `- Companies that answered: ${a.replied}`,
  `- Messages of people: ${a.humanMessages}`,
  `- Automatic replies: ${a.autoReplies}`,
  `- Not delivered: ${a.bounced}`,
  `- Tasks: ${a.tasks}`,
  `- Showings: ${a.shown}`,
  `- Companies that paid: ${a.paidCompanies}`,
  `- Companies that came back: ${a.repeated}`,
  `- Criterion: ${a.criterion.replace('_', ' ')}`,
  ...(a.decision ? [`- Decision: ${a.decision}`] : []), '',
  'The data of single companies was deleted. The history of orders and payments of single companies is gone for good, the conclusions can no longer be checked against their sources, and a late repeat order cannot be linked to this campaign.'
]

function criterionLine({ campaign, criterionResult }: CampaignView): string {
  const { criterion } = campaign
  if (!criterion) return '- No criterion was set'
  return `- Criterion: ${criterion.event.replaceAll('_', ' ')}, at least ${criterion.threshold} in ${criterion.windowDays} days${criterion.afterSending ? ' (set after the letters went out: a look back)' : ''}; now: ${criterionResult.state.replace('_', ' ')}`
}

const figuresAndMethod = (v: CampaignView): string[] => {
  const { numbers: n, campaign: { watch } } = v
  return [
    ...n.funnel.map((r) => `- ${STAGES[r.stage]}: ${r.companies.length} companies, ${r.records} records`),
    `- Not delivered: ${n.bounced}; automatic replies: ${n.autoReplies}; delivery of the rest is not known`, '', '## Method', '',
    `- Mail read from ${day(watch.checkedFrom)} to ${day(watch.checkedTo)}${v.mailbox.missing.length ? `; not read: ${v.mailbox.missing.join(', ')}` : ''}`,
    criterionLine(v),
    '- One case shows no cause. Silence is not a refusal.'
  ]
}

function observations(v: CampaignView, clean: Clean): string[] {
  const domains = v.companies.flatMap((x) => [x.domain, ...x.otherDomains]).filter(Boolean)
  const links = v.findings.filter((f) => !f.excluded && f.read !== 'unavailable' && !closedLink(f.url) && !linkNames(f.url, clean) && !domains.some((d) => plainDomain(f.url) === d || plainDomain(f.url).endsWith(`.${d}`)))
  if (links.length === 0) return []
  return ['', '## Public observations', '', ...links.map((f) => `- (${f.stance}) ${clean(f.summary)} [${new URL(f.url).hostname}](${f.url})${f.read === 'partial' ? ' (read in part)' : ''}`)]
}

const decisionLines = (decision: OutreachDecision, clean: Clean): string[] => [
  '', '## Decision', '', `${decision.kind}, ${day(decision.at)}`, '', clean(decision.grounds), '', `Next: ${clean(decision.next)}`, ...(decision.factor ? ['', `The one change: ${clean(decision.factor)}${decision.group ? `; compared with: ${clean(decision.group)}` : ''}`] : [])
]

/**
 * The campaign as Markdown for a discussion: method, dates, figures, public links and the decision. Companies become numbers; people,
 * addresses, links in the owner's own words, ids of mail and end clients are taken out.
 */
export function campaignText(v: CampaignView): { name: string; text: string } {
  const { campaign } = v
  const decision = v.snapshots.findLast((s) => s.decision)?.decision
  const clean = withoutNames({ companies: v.companies, people: [v.brand.founder], clients: [...v.trials.map((t) => t.project), ...v.orders.flatMap((o) => [o.payer, o.project])], addresses: [v.brand.postal] })
  const out = [`# ${clean(campaign.title)}`, '', `Date: ${day(v.now)}`, '', '## Question', '', clean(campaign.question), '', '## Figures', '']
  if (campaign.aggregate) out.push(...keptFigures(campaign.aggregate))
  else out.push(...figuresAndMethod(v), ...observations(v, clean), ...(decision ? decisionLines(decision, clean) : []))
  return { name: `campaign-${day(v.now)}.md`, text: `${out.join('\n')}\n` }
}
