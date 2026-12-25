// What the owner writes down by hand (REQ-026, REQ-036): queries, options, trials with their steps, orders, payments and costs.
import { ApiError } from '../../shared/api'
import {
  OPTION_FIELDS, OUTREACH_LIMITS, SOURCE_TYPES, STEP_KINDS, TIME_PARTS, type Amount, type CampaignRef, type Cost, type Kept, type OfferOption, type Order, type OwnerRecordKind, type Payment, type Query, type RecordData, type RecordKind, type Step, type Trial
} from '../../shared/outreach'
import { dayIn } from '../../shared/outreach-metrics'
import type { Id } from '../../shared/types'
import { requireText } from '../channels/errors'
import { line, pick, type OutreachBase } from './base'
import { date, number } from './fields'

/** A record as it came from the form, with what stood there before and the company it belongs to. */
interface Entry {
  ref: CampaignRef
  raw: Record<string, unknown>
  old: Kept<RecordKind> | null
  companyId: Id | null
}
interface Reading { data: RecordData[OwnerRecordKind]; companyId: Id | null }

function requireCompany({ companyId }: Entry): void {
  if (!companyId) throw new ApiError('invalid_input', 'Choose the company.')
}

function optionOf({ raw, old }: Entry): OfferOption {
  const before = old as OfferOption | null, values = (raw.values ?? {}) as Record<string, unknown>, name = line(raw.name, 160)
  if (!name) throw new ApiError('invalid_input', 'Name the option.')
  return { name, values: Object.fromEntries(OPTION_FIELDS.map((f) => [f, line(values[f], 400)])) as OfferOption['values'], gaps: line(raw.gaps, 600), arguments: line(raw.arguments, 600), against: line(raw.against, 600), returnWhen: line(raw.returnWhen, 400), chosen: before?.chosen ?? false, reason: before?.reason ?? '' }
}

/** A meeting that had a day and has another one now: the day it left, and why. Null when it did not move. */
function moveOf(before: Trial | null, meetingAt: string, raw: Record<string, unknown>): { from: string; reason: string } | null {
  if (!before || before.meetingAt === '' || meetingAt === before.meetingAt) return null
  const reason = line(raw.reason, 400)
  if (!reason) throw new ApiError('invalid_input', 'Say why the meeting moved.')
  return { from: before.meetingAt, reason }
}

function orderOf(entry: Entry): Order {
  const { raw } = entry
  requireCompany(entry)
  const data: Order = { title: line(raw.title, 200), payer: line(raw.payer, 200), project: line(raw.project, 200), kind: pick(raw.kind, ['paid', 'trial', 'own_fix', 'estimate'] as const, 'paid'), at: date(raw.at), deliveredAt: date(raw.deliveredAt) }
  if (!data.title || !data.payer || !data.at) throw new ApiError('invalid_input', 'Enter what was ordered, who pays and when.')
  return data
}

function amountOf(value: unknown): Amount {
  const v = (value ?? {}) as Partial<Amount>, n = number(v.value), basis = pick(v.basis, ['fact', 'estimate', 'unknown'] as const, 'unknown')
  return n === null || basis === 'unknown' ? { value: null, basis: 'unknown' } : { value: n, basis }
}
function costOf({ raw }: Entry): Cost {
  const minutes = (raw.minutes ?? {}) as Record<string, unknown>, task = line(raw.task, 200)
  if (!task) throw new ApiError('invalid_input', 'Name the task.')
  return { task, currency: line(raw.currency, 8).toUpperCase() || 'USD', revenue: amountOf(raw.revenue), machine: amountOf(raw.machine), fixes: amountOf(raw.fixes), minutes: Object.fromEntries(TIME_PARTS.map((p) => [p, amountOf(minutes[p])])) as Cost['minutes'], hourRate: number(raw.hourRate), human: raw.human !== false }
}

export class OutreachRecords {
  constructor(private readonly base: OutreachBase) {}
  private get store(): OutreachBase['store'] { return this.base.store }

  private query({ ref, raw, old }: Entry): Query {
    const before = old as Query | null, query = line(raw.query, 300)
    if (!query) throw new ApiError('invalid_input', 'Write the query.')
    if (!before && this.store.records(ref.campaignId, 'query').length >= OUTREACH_LIMITS.queries) throw new ApiError('invalid_state', 'There are enough queries. Remove one first.')
    return { direction: line(raw.direction, 120), question: line(raw.question, 400), query, sourceTypes: SOURCE_TYPES.filter((t) => Array.isArray(raw.sourceTypes) && raw.sourceTypes.includes(t)), status: 'waiting', error: null, checkedAt: before?.checkedAt ?? null, found: before?.found ?? 0 }
  }

  /** The day the company gave the task, and the day it named the date of the meeting; neither can be ahead. */
  private trialDays({ ref, raw }: Entry, before: Trial | null, meetingAt: string): Pick<Trial, 'givenAt' | 'datedAt'> {
    const today = dayIn(this.store.now(), this.store.campaign(ref).watch.timezone)
    const day = (value: unknown, known: string | undefined): string => {
      const said = date(value) || (known ?? '')
      if (said && dayIn(said.length === 10 ? `${said}T12:00:00Z` : said) > today) throw new ApiError('invalid_input', 'This day has not come yet. Write down the day the company told you.')
      return said
    }
    // An older record has no such days: they stay open and the day of the record stands for them.
    const givenAt = day(raw.givenAt, before ? before.givenAt : today), datedAt = meetingAt ? day(raw.datedAt, before?.meetingAt ? before.datedAt : today) : ''
    return { ...(givenAt ? { givenAt } : {}), ...(datedAt ? { datedAt } : {}) }
  }
  private trial(entry: Entry): Trial {
    const { ref, raw, companyId } = entry, before = entry.old as Trial | null, meetingAt = date(raw.meetingAt)
    requireCompany(entry)
    const days = this.trialDays(entry, before, meetingAt), move = moveOf(before, meetingAt, raw), moved = before?.moved ?? []
    const data: Trial = { basis: line(raw.basis, 600), executor: line(raw.executor, 160), project: line(raw.project, 300), input: line(raw.input, 600), action: line(raw.action, 600), expected: line(raw.expected, 600), limits: line(raw.limits, 600), meetingAt, moved: move ? [...moved, { ...move, at: this.store.now() }] : moved, confirmed: raw.confirmed === true, unclear: raw.unclear === true, ...days }
    if (!data.action) throw new ApiError('invalid_input', 'Say which one action the client should be able to do.')
    if (move) this.store.addRecord(ref.campaignId, 'step', { kind: 'moved', at: this.store.now(), note: move.reason, source: '' }, companyId)
    return data
  }
  private step(entry: Entry): Step {
    const { raw } = entry
    requireCompany(entry)
    const at = date(raw.at), source = line(raw.source, 500), what = pick(raw.kind, STEP_KINDS, 'unknown')
    if (!at || !source) throw new ApiError('invalid_input', 'Say when it happened and how you know.')
    // A showing is something that happened: a date ahead is a plan, not a showing.
    if (what === 'shown' && Date.parse(at) > this.base.core.clock.now().getTime()) throw new ApiError('invalid_input', 'This day has not come yet. Confirm the showing after it happened.')
    return { kind: what, at, note: line(raw.note, 600), source }
  }
  /** A payment belongs to the company of its order, whichever company the form named. */
  private payment({ ref, raw }: Entry): { data: Payment; companyId: Id | null } {
    const order = this.store.record(ref.campaignId, 'order', requireText(raw.orderId, 'The order')), amount = number(raw.amount)
    if (amount === null || amount <= 0 || !date(raw.at)) throw new ApiError('invalid_input', 'Enter the amount that arrived and the day.')
    const data: Payment = { orderId: order.id, amount, currency: line(raw.currency, 8).toUpperCase() || 'USD', at: date(raw.at), kind: pick(raw.kind, ['payment', 'trial_charge'] as const, 'payment') }
    return { data, companyId: order.companyId }
  }

  private read(kind: OwnerRecordKind, entry: Entry): Reading {
    const { companyId } = entry
    switch (kind) {
      case 'query': return { data: this.query(entry), companyId }
      case 'option': return { data: optionOf(entry), companyId }
      case 'trial': return { data: this.trial(entry), companyId }
      case 'step': return { data: this.step(entry), companyId }
      case 'order': return { data: orderOf(entry), companyId }
      case 'payment': return this.payment(entry)
      case 'cost': return { data: costOf(entry), companyId }
      default: throw new ApiError('invalid_input', 'This record cannot be written by hand.')
    }
  }
  saveRecord(ref: CampaignRef, kind: OwnerRecordKind, id: Id | null, rawCompany: Id | null, raw: Record<string, unknown>): void {
    this.base.editable(ref)
    const old = id ? this.store.record(ref.campaignId, kind as RecordKind, id) : null
    const ownCompany = rawCompany ? this.store.company(ref.campaignId, rawCompany).id : old?.companyId ?? null
    const { data, companyId } = this.read(kind, { ref, raw, old, companyId: ownCompany })
    if (id) this.store.setRecord(ref.campaignId, kind as RecordKind, id, data as never, companyId)
    else this.store.addRecord(ref.campaignId, kind as RecordKind, data as never, companyId)
    this.base.changed()
  }
  removeRecord(ref: CampaignRef, kind: OwnerRecordKind, id: Id): void {
    this.base.editable(ref)
    if (!['query', 'option', 'trial', 'step', 'order', 'payment', 'cost'].includes(kind)) throw new ApiError('invalid_input', 'This record cannot be removed by hand.')
    if (kind === 'order') for (const p of this.store.records(ref.campaignId, 'payment')) if (p.orderId === id) this.store.removeRecord(ref.campaignId, 'payment', p.id)
    this.store.removeRecord(ref.campaignId, kind, id)
    this.base.changed()
  }
}
