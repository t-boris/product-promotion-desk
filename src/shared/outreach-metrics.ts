// The numbers of a campaign (REQ-026, REQ-036, REQ-037). Everything is counted here from the records, on both sides alike: companies once,
// letters and messages each, and nothing is counted that nobody confirmed.
import type { Id } from './types'
import type {
  AnswerKey, Campaign, Company, Cost, Criterion, CriterionResult, FunnelRow, Kept, MailEvent, MailboxView, NextStep, Numbers, Letter, Send
} from './outreach'
import { TIME_PARTS } from './outreach'

export interface Records {
  companies: Company[]
  sends: Send[]
  events: MailEvent[]
  trials: Kept<'trial'>[]
  steps: Kept<'step'>[]
  orders: Kept<'order'>[]
  payments: Kept<'payment'>[]
}
/** Days as the campaign's calendar names them, both included. */
export interface Period {
  from?: string
  to?: string
  timezone?: string
}

const DAY = 86_400_000
const unique = (ids: (Id | null)[]): Id[] => [...new Set(ids.filter((id): id is Id => id !== null))]
export const dayIn = (at: string, timeZone = 'UTC'): string => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at))
const within = (at: string, { from, to, timezone }: Period): boolean => {
  if (!from && !to) return true
  const day = dayIn(at, timezone)
  return (!from || day >= from) && (!to || day <= to)
}

/** A message of a person that is linked to a company. What waits for a check counts for nothing yet (REQ-034). */
export const humanReplies = (events: MailEvent[]): MailEvent[] => events.filter((e) => e.source === 'mail' && e.link === 'linked' && e.kind === 'human' && e.companyId !== null)

/** The day a task was given and the day its meeting got a date, as the owner wrote them; an older record has only the day it was made. */
export const taskDay = (t: Kept<'trial'>): string => t.givenAt || t.createdAt
export const dateDay = (t: Kept<'trial'>): string => t.datedAt || t.createdAt

/**
 * The tasks companies gave: a trial the company agreed on is one, and so is an event "gave a task". Both about one company may speak of the same
 * task, so the larger number of the two counts, never their sum.
 */
export function tasksOf(records: Pick<Records, 'trials' | 'steps'>): { companyId: Id | null; count: number; days: string[] }[] {
  const agreed = records.trials.filter((t) => t.confirmed && t.action), events = records.steps.filter((s) => s.kind === 'task')
  return [...new Set([...agreed, ...events].map((r) => r.companyId))].map((companyId) => {
    const trials = agreed.filter((t) => t.companyId === companyId), steps = events.filter((s) => s.companyId === companyId)
    return { companyId, count: Math.max(trials.length, steps.length), days: [...trials.map(taskDay), ...steps.map((s) => s.at)] }
  })
}

/** Paid orders in the order they were placed: an order counts once however many payments it got; a trial or a repair of one's own is none. */
export function paidOrders(records: Pick<Records, 'orders' | 'payments'>): Kept<'order'>[] {
  const paid = new Set(records.payments.filter((p) => p.kind === 'payment' && p.amount > 0).map((p) => p.orderId))
  return records.orders.filter((o) => o.kind === 'paid' && paid.has(o.id)).sort((a, b) => a.at.localeCompare(b.at) || a.createdAt.localeCompare(b.createdAt))
}

const payerKey = (order: Kept<'order'>): string => `${order.companyId}:${order.payer.trim().toLowerCase()}`

/** The paid orders of one payer after their first one. */
export function repeatOrders(records: Pick<Records, 'orders' | 'payments'>): { first: Kept<'order'>; again: Kept<'order'>[] }[] {
  const byPayer = new Map<string, Kept<'order'>[]>()
  for (const order of paidOrders(records)) byPayer.set(payerKey(order), [...(byPayer.get(payerKey(order)) ?? []), order])
  return [...byPayer.values()].map(([first, ...again]) => ({ first: first!, again }))
}

export function numbersOf(records: Records, nowIso: string, period: Period = {}): Numbers {
  const sends = records.sends.filter((s) => s.confirmedBy === 'provider' && within(s.sentAt, period))
  const sentTo = unique(sends.map((s) => s.companyId))
  const human = humanReplies(records.events)
  const replied = unique(human.map((e) => e.companyId)).filter((id) => sentTo.includes(id))
  const linked = records.events.filter((e) => e.source === 'mail' && e.link === 'linked')
  const tasks = tasksOf(records), taskCount = tasks.reduce((n, t) => n + t.count, 0)
  const shown = records.steps.filter((s) => s.kind === 'shown')
  const orders = paidOrders(records)
  const payers = repeatOrders(records)
  const again = payers.filter((p) => p.again.length > 0)
  const meetings = new Set(records.trials.filter((t) => t.meetingAt).map((t) => t.companyId))
  const tasked = unique(tasks.map((t) => t.companyId)).filter((id) => meetings.has(id))
  const funnel: FunnelRow[] = [
    { stage: 'sent', companies: sentTo, records: sends.length },
    { stage: 'replied', companies: replied, records: human.filter((e) => replied.includes(e.companyId!)).length },
    { stage: 'task', companies: tasked, records: taskCount },
    { stage: 'shown', companies: unique(shown.map((s) => s.companyId)), records: shown.length },
    { stage: 'paid', companies: unique(orders.map((o) => o.companyId)), records: orders.length },
    { stage: 'repeat', companies: unique(again.map((p) => p.first.companyId)), records: again.reduce((n, p) => n + p.again.length, 0) }
  ]
  // The share of repeats needs a full window of 30 days since the first paid delivery (REQ-036).
  const eligible: Id[] = [], repeated: Id[] = [], waiting: Id[] = []
  for (const { first, again: later } of payers) {
    if (!first.companyId || !first.deliveredAt) continue
    const start = Date.parse(first.deliveredAt)
    if (Date.parse(nowIso) - start < 30 * DAY) waiting.push(first.companyId)
    else {
      eligible.push(first.companyId)
      if (later.some((o) => Date.parse(o.at) - start <= 30 * DAY)) repeated.push(first.companyId)
    }
  }
  return {
    companies: records.companies.length, letters: sends.length, ownerSaid: records.sends.filter((s) => s.confirmedBy === 'owner').length,
    repliedOf: { replied, sent: sentTo }, humanMessages: human.length,
    autoReplies: linked.filter((e) => e.kind === 'auto' || e.kind === 'away').length,
    delayed: unique(linked.filter((e) => e.kind === 'delayed').map((e) => e.sendId ?? e.companyId)).length,
    // Several reports about one letter are one undelivered letter.
    bounced: unique(linked.filter((e) => e.kind === 'bounced').map((e) => e.sendId ?? e.companyId)).length,
    tasks: taskCount, shown: shown.length, orders: orders.length,
    payments: records.payments.filter((p) => p.kind === 'payment').length,
    funnel, repeat30: { eligible: unique(eligible), repeated: unique(repeated), waiting: unique(waiting) }
  }
}

/**
 * Whether the campaign's criterion is met (REQ-026, REQ-037). The window starts with the first letter. "Not met" needs the window to be over and the
 * mail of the whole window read: a gap makes it "insufficient", never a failure.
 */
export function criterionOf(criterion: Criterion | null, records: Records, checkedTo: string | null, complete: boolean, nowIso: string): CriterionResult {
  const first = records.sends.filter((s) => s.confirmedBy === 'provider').map((s) => s.sentAt).sort()[0]
  if (!criterion || !first) return { state: 'not_started', startsAt: first ?? null, endsAt: null, companies: [] }
  const endsAt = new Date(Date.parse(first) + criterion.windowDays * DAY).toISOString()
  // A day alone ("2027-01-05") is inside the window on its last day.
  const inTime = (at: string): boolean => at !== '' && at >= first.slice(0, 10) && (at.length === 10 ? at <= endsAt.slice(0, 10) : at <= endsAt)
  const tasked = unique(tasksOf(records).filter((t) => t.days.some(inTime)).map((t) => t.companyId))
  const stepCompanies = (kind: string): Id[] => unique(records.steps.filter((s) => s.kind === kind && inTime(s.at)).map((s) => s.companyId))
  let companies: Id[]
  if (criterion.event === 'reply') companies = unique(humanReplies(records.events).filter((e) => inTime(e.receivedAt)).map((e) => e.companyId))
  else if (criterion.event === 'task') companies = tasked
  else if (criterion.event === 'shown') companies = stepCompanies('shown')
  else if (criterion.event === 'task_and_meeting') {
    // The date itself may lie after the window: what counts is that it was given inside it.
    const dated = new Set(records.trials.filter((t) => t.meetingAt && inTime(dateDay(t))).map((t) => t.companyId))
    companies = tasked.filter((id) => dated.has(id))
  } else if (criterion.event === 'paid') companies = unique(paidOrders(records).filter((o) => inTime(o.at)).map((o) => o.companyId))
  else companies = unique(repeatOrders(records).filter((p) => p.again.some((o) => inTime(o.at))).map((p) => p.first.companyId))
  const base = { startsAt: first, endsAt, companies }
  if (companies.length >= criterion.threshold) return { state: 'met', ...base }
  if (nowIso <= endsAt) return { state: 'open', ...base }
  return { state: complete && checkedTo !== null && checkedTo >= endsAt ? 'not_met' : 'insufficient', ...base }
}

export function answerOf(result: CriterionResult, numbers: Numbers, events: MailEvent[]): AnswerKey {
  if (numbers.shown > 0 && result.state === 'met') return 'shown'
  if (result.state === 'met') return 'met'
  if (result.state === 'not_met') return 'not_met'
  if (result.state === 'insufficient') return 'insufficient'
  if (numbers.letters === 0) return 'none'
  const interested = humanReplies(events).some((e) => e.labels.some((l) => l === 'interest' || l === 'example' || l === 'question' || l === 'task'))
  return interested ? 'interest' : 'early'
}

/** Companies whose last word was a refusal, in the mail or as the owner wrote it down. */
export function endedCompanies(records: Pick<Records, 'events' | 'steps'>): Set<Id> {
  const said = [
    ...humanReplies(records.events).filter((e) => e.labels.length > 0).map((e) => ({ companyId: e.companyId, at: e.receivedAt, no: e.labels.some((l) => l === 'refusal' || l === 'stop') })),
    ...records.steps.filter((s) => s.kind !== 'moved' && s.kind !== 'unknown').map((s) => ({ companyId: s.companyId, at: s.at, no: s.kind === 'refused' || s.kind === 'cancelled' }))
  ].sort((a, b) => a.at.slice(0, 10).localeCompare(b.at.slice(0, 10)))
  const last = new Map(said.map((s) => [s.companyId, s.no]))
  return new Set([...last].filter(([id, no]) => no && id !== null).map(([id]) => id!))
}

/** The one step proposed next for the whole campaign (REQ-035, REQ-037). Local rules only: no model reads mail. */
export function nextOf(input: { campaign: Campaign; records: Records; letters: Letter[]; mailbox: MailboxView; result: CriterionResult; numbers: Numbers }): NextStep {
  const { campaign, records, letters, mailbox, result, numbers } = input
  if (records.events.some((e) => e.source === 'mail' && e.link === 'review')) return 'review_reply'
  if (numbers.letters === 0) {
    if (letters.some((l) => l.kind === 'first' && !l.versions.at(-1)?.approvedAt)) return 'approve'
    if (letters.length > 0) return mailbox.state === 'connected' ? 'link_sent' : 'connect'
    if (records.companies.some((c) => c.group === 'first' || c.group === 'reserve')) return 'write'
    return campaign.research || campaign.decision ? 'find_companies' : 'link_sent'
  }
  // A refusal ends the attempt with that company: nothing more is proposed about it.
  const ended = endedCompanies(records), open = (r: { companyId: Id | null }): boolean => r.companyId === null || !ended.has(r.companyId)
  // What the owner recorded about a client goes before the mail: a meeting with a date does not wait for a check.
  if (records.steps.some((s) => s.kind === 'shown' && open(s))) return 'next_task'
  if (records.trials.some((t) => t.unclear && open(t))) return 'talk'
  if (records.trials.some((t) => t.meetingAt && open(t))) return 'confirm_shown'
  if (mailbox.state !== 'connected' || campaign.watch.checkedTo === null) return mailbox.state === 'connected' ? 'check_mail' : 'connect'
  if (campaign.watch.error) return 'check_mail'
  const human = humanReplies(records.events).filter(open)
  if (tasksOf(records).some(open) || human.some((e) => e.labels.includes('task'))) return 'open_trial'
  if (human.some((e) => e.labels.includes('example'))) return 'agree_example'
  if (human.some((e) => e.labels.some((l) => l === 'interest' || l === 'question'))) return 'ask_rule'
  if (result.state === 'insufficient') return 'check_reading'
  if (result.state === 'not_met') return 'decide'
  if (records.events.some((e) => e.link === 'linked' && e.kind === 'bounced')) return 'check_address'
  return 'wait'
}

export interface CostResult {
  /** Before the owner's own time is valued; null when a part is not known. */
  before: number | null
  time: number | null
  after: number | null
  minutes: number | null
  /** One of the numbers is an estimate. */
  estimated: boolean
}
const cents = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100

/** What is left of one task (REQ-036): an unknown cost is never a zero, so the line that needs it stays unknown. */
export function costOf(cost: Cost): CostResult {
  const known = (amount: { value: number | null; basis: string }): number | null => (amount.basis === 'unknown' ? null : amount.value)
  const revenue = known(cost.revenue), machine = known(cost.machine), fixes = known(cost.fixes)
  const before = revenue === null || machine === null || fixes === null ? null : revenue - machine - fixes
  const parts = TIME_PARTS.map((part) => known(cost.minutes[part]))
  const minutes = parts.some((p) => p === null) ? null : parts.reduce<number>((sum, p) => sum + p!, 0)
  const time = minutes === null || cost.hourRate === null ? null : (minutes * cost.hourRate) / 60
  return {
    before: before === null ? null : cents(before), time: time === null ? null : cents(time),
    after: before === null || time === null ? null : cents(before - time), minutes,
    estimated: [cost.revenue, cost.machine, cost.fixes, ...TIME_PARTS.map((p) => cost.minutes[p])].some((a) => a.basis === 'estimate')
  }
}

/** Working days between two moments in the campaign's own calendar: weekends and the owner's days off do not count. */
export function workingDays(fromIso: string, toIso: string, timezone: string, daysOff: string[]): number {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
  const last = day.format(new Date(toIso))
  let count = 0
  for (let at = Date.parse(`${day.format(new Date(fromIso))}T12:00:00Z`) + DAY; ; at += DAY) {
    const date = new Date(at), key = date.toISOString().slice(0, 10)
    if (key > last) return count
    if (date.getUTCDay() !== 0 && date.getUTCDay() !== 6 && !daysOff.includes(key)) count += 1
  }
}

/** What a snapshot was made of: when it differs now, the snapshot is out of date (REQ-037). */
export function fingerprintOf(records: Records, offers: number, criterion: Criterion | null): string {
  return JSON.stringify([
    records.sends.map((s) => [s.id, s.confirmedBy, s.companyId]),
    records.events.filter((e) => e.source === 'mail').map((e) => [e.id, e.link, e.companyId, e.kind, e.labels]),
    records.steps.map((s) => [s.id, s.kind, s.at, s.companyId]), records.trials.map((t) => [t.id, t.meetingAt, t.confirmed, t.givenAt, t.datedAt]),
    records.orders.map((o) => [o.id, o.kind, o.payer, o.at, o.deliveredAt]), records.payments.map((p) => [p.id, p.amount, p.kind]),
    records.companies.length, offers, criterion && [criterion.event, criterion.threshold, criterion.windowDays]
  ].map((part) => JSON.stringify(part)).map((text) => { let h = 0x811c9dc5; for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0; return h.toString(36) }))
}
