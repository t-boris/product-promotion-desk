// The evidence of a campaign and the offer that rests on it (REQ-025, REQ-026): the queries, what they found, the options and the terms.
import { ApiError } from '../../shared/api'
import {
  EMPTY_OFFER, FACTS, OUTREACH_LIMITS, SOURCE_TYPES, type Campaign, type CampaignRef, type Fact, type Finding, type Kept, type OfferTerms
} from '../../shared/outreach'
import type { Id } from '../../shared/types'
import { tx } from '../db/database'
import { canonicalAddress, publicAddress } from '../research/intake'
import type { OutreachAi } from './ai'
import { line, long, pick, reasonOf, type OutreachBase } from './base'

type NewFinding = Omit<Finding, 'checkedAt' | 'excluded' | 'corrected'>

/** Why a finding is left out, or null when it counts again. */
function leftOut(reason: string | null): string | null {
  if (reason === null) return null
  const said = line(reason)
  if (!said) throw new ApiError('invalid_input', 'Say why it is left out.')
  return said
}

/** What the owner changed in a finding, as it is kept. */
function correction(old: Finding, input: Partial<Finding>): Partial<Finding> {
  const next: Partial<Finding> = {}
  for (const key of ['summary', 'about', 'task', 'difficulty', 'before', 'consequence', 'payer', 'region', 'authorRole', 'direction'] as const) if (typeof input[key] === 'string') next[key] = line(input[key], 600)
  if (input.stance) next.stance = pick(input.stance, ['for', 'against', 'unclear'] as const, old.stance)
  if (input.sourceType) next.sourceType = pick(input.sourceType, SOURCE_TYPES, old.sourceType)
  if (Array.isArray(input.facts)) next.facts = FACTS.filter((f): f is Fact => input.facts!.includes(f))
  if (next.facts?.length === 0) next.facts = ['unknown']
  if (input.excluded !== undefined) next.excluded = leftOut(input.excluded)
  return next
}

export class OutreachEvidence {
  constructor(private readonly base: OutreachBase, private readonly ai: OutreachAi) {}
  private get store(): OutreachBase['store'] { return this.base.store }

  // ───────────────────────────── evidence ─────────────────────────────

  plan(ref: CampaignRef): void {
    const campaign = this.base.active(ref)
    this.base.start(ref, 'plan', 1, async ({ signal }) => {
      const queries = await this.ai.plan(campaign, signal)
      if (signal.aborted) return
      tx(this.base.core.db, () => {
        for (const q of this.store.records(ref.campaignId, 'query')) if (q.status === 'waiting') this.store.removeRecord(ref.campaignId, 'query', q.id)
        for (const q of queries) this.store.addRecord(ref.campaignId, 'query', { ...q, status: 'waiting', error: null, checkedAt: null, found: 0 })
      })
    })
  }
  search(ref: CampaignRef, only?: Id[]): void {
    const campaign = this.base.active(ref)
    const queries = this.store.records(ref.campaignId, 'query').filter((q) => (only?.length ? only.includes(q.id) : q.status !== 'done'))
    if (queries.length === 0) throw new ApiError('invalid_state', 'There is nothing left to search. Add a query or repeat one.')
    this.base.start(ref, 'market', queries.length, async ({ signal, step }) => {
      let failed: unknown = null
      for (const [index, q] of queries.entries()) {
        step(index, q.query)
        failed = (await this.ask(ref, campaign, q, signal)) ?? failed
        this.base.changed()
      }
      if (failed && queries.length === 1) throw failed
    })
  }
  /** Asks one query and keeps what it found. Gives back why it failed, so the queries after it still run; a stop ends them all. */
  private async ask(ref: CampaignRef, campaign: Campaign, q: Kept<'query'>, signal: AbortSignal): Promise<unknown> {
    this.store.setRecord(ref.campaignId, 'query', q.id, { status: 'running', error: null })
    try {
      const found = await this.ai.search(campaign, q, this.store.records(ref.campaignId, 'finding').map((f) => f.url), signal)
      const added = found.filter((f) => this.keepFinding(ref, { ...f, by: 'ai' })).length
      this.store.setRecord(ref.campaignId, 'query', q.id, { status: 'done', checkedAt: this.store.now(), found: added })
      return null
    } catch (error) {
      this.store.setRecord(ref.campaignId, 'query', q.id, { status: signal.aborted ? 'waiting' : 'failed', error: signal.aborted ? null : reasonOf(error), checkedAt: this.store.now() })
      if (signal.aborted) throw error
      return error
    }
  }
  /** One address is one finding. False when nothing was added. */
  private keepFinding(ref: CampaignRef, finding: NewFinding): boolean {
    const known = this.store.records(ref.campaignId, 'finding'), address = canonicalAddress(finding.url)
    const old = known.find((f) => canonicalAddress(f.url) === address)
    if (old) {
      this.seenAgain(ref, old, finding)
      return false
    }
    if (known.length >= OUTREACH_LIMITS.findings) return false
    this.store.addRecord(ref.campaignId, 'finding', { ...finding, checkedAt: this.store.now(), excluded: null, corrected: false })
    return true
  }
  /**
   * A page that would not open before and does now replaces its empty line; what the owner corrected stays. A page that speaks about another
   * direction as well stays one finding with both.
   */
  private seenAgain(ref: CampaignRef, old: Kept<'finding'>, finding: NewFinding): void {
    if (finding.read === 'unavailable') return
    if (finding.direction && finding.direction !== old.direction && !old.also?.some((a) => a.direction === finding.direction)) {
      this.store.setRecord(ref.campaignId, 'finding', old.id, { also: [...(old.also ?? []), { direction: finding.direction, stance: finding.stance }] })
    } else if (!old.corrected && old.read !== 'full') this.store.setRecord(ref.campaignId, 'finding', old.id, { ...finding, checkedAt: this.store.now() })
  }
  addLink(ref: CampaignRef, input: { url: string; direction: string }): void {
    const campaign = this.base.active(ref), url = publicAddress(input.url)
    if (!url) throw new ApiError('invalid_input', 'This is not a public web address.')
    const direction = line(input.direction, 120)
    this.base.start(ref, 'market', 1, async ({ signal, step }) => {
      step(0, url)
      const found = await this.ai.search(campaign, { direction, question: campaign.question, query: '', sourceTypes: [] }, [], signal, url)
      if (signal.aborted) return
      this.keepFinding(ref, { ...(found[0] ?? { url, title: new URL(url).hostname, sourceType: 'other', authorRole: '', publishedAt: '', summary: '', region: '', about: '', task: '', difficulty: '', before: '', consequence: '', payer: '', facts: ['unknown'], direction, stance: 'unclear', estimate: null, read: 'unavailable' }), by: 'owner' })
    })
  }
  correctFinding(ref: CampaignRef, id: Id, input: Partial<Finding>): void {
    this.base.editable(ref)
    const old = this.store.record(ref.campaignId, 'finding', id), next = correction(old, input)
    this.store.setRecord(ref.campaignId, 'finding', id, { ...next, corrected: old.corrected || Object.keys(next).some((k) => k !== 'excluded') })
    this.base.changed()
  }

  // ───────────────────────────── the offer ─────────────────────────────

  propose(ref: CampaignRef): void {
    const campaign = this.base.active(ref)
    this.base.start(ref, 'options', 1, async ({ signal }) => {
      const options = await this.ai.options(campaign, this.store.records(ref.campaignId, 'finding'), signal)
      if (signal.aborted) return
      tx(this.base.core.db, () => {
        const old = this.store.records(ref.campaignId, 'option'), chosen = old.find((o) => o.chosen)
        for (const o of old) if (!o.chosen) this.store.removeRecord(ref.campaignId, 'option', o.id)
        for (const o of options) if (o.name.toLowerCase() !== chosen?.name.toLowerCase()) this.store.addRecord(ref.campaignId, 'option', { ...o, chosen: false, reason: '' })
      })
    })
  }
  choose(ref: CampaignRef, id: Id, reason: string): void {
    this.base.editable(ref)
    const said = line(reason, 1000)
    if (!said) throw new ApiError('invalid_input', 'Say why you choose it.')
    this.store.record(ref.campaignId, 'option', id)
    for (const o of this.store.records(ref.campaignId, 'option')) this.store.setRecord(ref.campaignId, 'option', o.id, { chosen: o.id === id, ...(o.id === id ? { reason: said } : {}) })
    this.base.changed()
  }
  saveOffer(ref: CampaignRef, input: Partial<OfferTerms>): void {
    this.base.editable(ref)
    const last = this.store.records(ref.campaignId, 'offer').at(-1)
    const terms = Object.fromEntries((Object.keys(EMPTY_OFFER) as (keyof OfferTerms)[]).map((key) => [key, input[key] === undefined ? last?.[key] ?? '' : long(input[key], 1000)])) as unknown as OfferTerms
    if (!terms.promise || !terms.action) throw new ApiError('invalid_input', 'Say what you promise and which one action you ask for.')
    if (last && (Object.keys(EMPTY_OFFER) as (keyof OfferTerms)[]).every((key) => last[key] === terms[key])) return
    this.store.addRecord(ref.campaignId, 'offer', { ...terms, version: (last?.version ?? 0) + 1 })
    this.base.changed()
  }
}
