// The campaigns of a product (REQ-024, REQ-026, REQ-027, REQ-036, REQ-037): what the owner keeps in them by hand, the view of one campaign, the
// result with its snapshots, the closure, and the export without anything of a single company.
import { randomUUID } from 'node:crypto'
import { ApiError } from '../../shared/api'
import {
  BRIEF_FIELDS, CRITERION_EVENTS, EMPTY_BRIEF, EMPTY_OFFER, FACTS, KEEP_DAYS, OPTION_FIELDS, OUTREACH_LIMITS, SOURCE_TYPES, STEP_KINDS, TIME_PARTS, type Aggregate, type Amount, type Brand, type BrandInput, type CampaignBrief, type CampaignRef, type CampaignRow, type CampaignView, type Company, type CompanyInput,
  type Criterion, type Fact, type Finding, type Group, type InboxEvent, type OfferTerms, type OutreachDecision, type OutreachHome, type OwnerRecordKind, type RecordData, type RecordKind, type ResearchBasis, type ResultSnapshot
} from '../../shared/outreach'
import { closedLink } from '../../shared/outreach-letters'
import { answerOf, criterionOf, dayIn, fingerprintOf, nextOf, numbersOf, paidOrders, type Records } from '../../shared/outreach-metrics'
import type { Id } from '../../shared/types'
import { parseEmail } from '../channels/mailboxes'
import { requireText } from '../channels/errors'
import { tx } from '../db/database'
import { canonicalAddress, publicAddress } from '../research/intake'
import type { OutreachAi } from './ai'
import { line, long, pick, reasonOf, type OutreachBase } from './base'
import type { OutreachLetters } from './letters'
import type { OutreachMailbox } from './mailbox'
import { linkNames, withoutNames } from './names'
import { plainDomain, sharedHost } from './reading'
import { checkSite, type SiteProbe } from './site'
import { newWatch } from './store'

const DAY = 86_400_000
const date = (value: unknown): string => (typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value.trim() : '')
const number = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e12 ? value : null)

export class OutreachCampaigns {
  constructor(private readonly base: OutreachBase, private readonly ai: OutreachAi, private readonly mailbox: OutreachMailbox, private readonly letters: OutreachLetters, private readonly probe: SiteProbe | null) {}
  private get store(): OutreachBase['store'] { return this.base.store }

  // ───────────────────────────── the campaign ─────────────────────────────

  private brief(input: Partial<CampaignBrief>, before: CampaignBrief = EMPTY_BRIEF): CampaignBrief {
    const brief = Object.fromEntries((Object.keys(EMPTY_BRIEF) as (keyof CampaignBrief)[]).map((key) => [key, input[key] === undefined ? before[key] : line(input[key], key === 'title' ? 160 : 1000)])) as unknown as CampaignBrief
    for (const key of ['title', 'question', 'decision'] as const) if (!brief[key]) throw new ApiError('invalid_input', key === 'title' ? 'Give the campaign a name.' : key === 'question' ? 'Write the question. Without it the result cannot be judged.' : 'Say what decision you want to make.')
    return brief
  }
  private criterion(ref: CampaignRef | null, input: Partial<Criterion> | null | undefined): Criterion | null {
    if (!input) return null
    const { event, threshold, windowDays } = input
    if (!CRITERION_EVENTS.includes(event as never) || !Number.isInteger(threshold) || threshold! < 1 || threshold! > 1000 || !Number.isInteger(windowDays) || windowDays! < 1 || windowDays! > 365) throw new ApiError('invalid_input', 'Choose the action, how many companies must do it and in how many days.')
    return { event: event!, threshold: threshold!, windowDays: windowDays!, success: line(input.success, 500), weak: line(input.weak, 500), insufficient: line(input.insufficient, 500), setAt: this.store.now(), afterSending: ref !== null && this.store.sends(ref.campaignId).length > 0 }
  }
  /** Whether a letter had gone out before the criterion was set. Letters may be linked later, so it is asked of what is linked now. */
  private judged(ref: CampaignRef, campaign: ReturnType<OutreachBase['store']['campaign']>): ReturnType<OutreachBase['store']['campaign']> {
    const { criterion } = campaign
    if (!criterion || campaign.state === 'cleaned') return campaign
    return { ...campaign, criterion: { ...criterion, afterSending: this.store.sends(ref.campaignId).some((s) => s.sentAt < (s.sentAt.length === 10 ? criterion.setAt.slice(0, 10) : criterion.setAt)) } }
  }

  create(rawProduct: Id, input: Partial<CampaignBrief> & { studyId?: Id; criterion?: Partial<Criterion> | null }): CampaignView {
    const productId = this.base.product(rawProduct)
    this.base.cleanup.overdue()
    const brief = this.brief(input)
    const id = this.store.addCampaign(productId, { ...brief, research: input.studyId ? this.basis(productId, input.studyId) : null, researchKept: null, criterion: this.criterion(null, input.criterion), watch: newWatch(Intl.DateTimeFormat().resolvedOptions().timeZone || undefined), aggregate: null })
    this.base.changed()
    return this.view({ productId, campaignId: id })
  }
  update(ref: CampaignRef, input: Partial<CampaignBrief>): void {
    this.store.setCampaign(ref, this.brief(input, this.base.editable(ref)))
    this.base.changed()
  }
  setCriterion(ref: CampaignRef, input: Partial<Criterion>): void {
    this.base.editable(ref)
    this.store.setCampaign(ref, { criterion: this.criterion(ref, input) })
    this.base.changed()
  }

  pause(ref: CampaignRef, paused: boolean): void {
    const campaign = this.base.editable(ref)
    if (paused === (campaign.state === 'paused')) return
    this.store.setState(ref, paused ? 'paused' : 'active', null, null)
    if (paused) this.base.stop(ref.campaignId)
    // The time of the pause is made up for by one check from the last boundary.
    else if (campaign.watch.enabled) this.store.setWatch(ref, { nextAt: this.store.now() })
    this.base.changed()
  }
  async close(ref: CampaignRef): Promise<void> {
    this.base.editable(ref)
    this.base.stop(ref.campaignId)
    await this.base.jobs.get(ref.campaignId)?.done
    const now = this.base.core.clock.now().getTime()
    this.store.setWatch(ref, { enabled: false, nextAt: null })
    this.store.setState(ref, 'closed', new Date(now).toISOString(), new Date(now + KEEP_DAYS * DAY).toISOString())
    this.base.core.log.info('outreach', 'A campaign was closed. The data of its companies is deleted in 90 days.')
    this.base.changed()
  }
  reopen(ref: CampaignRef): void {
    if (this.base.campaign(ref).state !== 'closed') throw new ApiError('invalid_state', 'Only a closed campaign can be opened again.')
    this.store.setState(ref, 'active', null, null)
    this.base.changed()
  }
  /** The same cleanup before its day, by the owner's press. */
  async cleanNow(ref: CampaignRef): Promise<void> {
    const campaign = this.base.campaign(ref)
    if (campaign.state === 'closed') this.store.setState(ref, 'closed', campaign.closedAt, this.store.now())
    else if (campaign.state !== 'cleaned') throw new ApiError('invalid_state', 'Close the campaign first.')
    await this.base.cleanup.run(true)
    this.base.changed()
  }
  remove(ref: CampaignRef): void {
    const campaign = this.base.campaign(ref)
    if (this.base.jobs.has(ref.campaignId)) throw new ApiError('busy', 'Something is still running in this campaign. Wait or press Stop.')
    // Data of companies leaves only through the cleanup, which reaches every copy; what never had any may go at once.
    if (campaign.state === 'cleaned' ? !this.base.cleanup.of(ref.campaignId, campaign.cleanupAt)?.finishedAt : this.store.companies(ref.campaignId).length > 0) throw new ApiError('invalid_state', campaign.state === 'cleaned' ? 'The cleanup is not finished yet.' : 'This campaign has companies. Close it and delete the data: that reaches the copies as well.')
    this.store.removeCampaign(ref)
    this.base.changed()
  }

  releaseProduct(productId: Id): void {
    this.base.cleanup.overdue()
    const kept = this.store.campaigns(productId).filter((c) => (c.state === 'cleaned' ? !this.base.cleanup.of(c.id, c.cleanupAt)?.finishedAt : this.store.companies(c.id).length > 0))
    if (kept.length > 0) throw new ApiError('conflict', 'The product has campaigns with data of companies. Close them and delete their data first: that reaches the copies as well.')
    if (this.store.mailbox(productId).state !== 'none') this.mailbox.disconnect(productId)
  }

  // ───────────────────────────── the study it came from ─────────────────────────────

  private basis(productId: Id, studyId: Id): ResearchBasis {
    const { research, researchAnalysis } = this.base.core.services
    if (!research || !researchAnalysis) throw new ApiError('unavailable', 'The studies are not available.')
    const study = research.get({ productId, studyId }), analysis = researchAnalysis.view({ productId, studyId })
    const decision = [...analysis.decisions].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
    const conclusion = [decision?.decision, decision?.conclusionCorrection, analysis.current.insights?.summary.join('\n')].filter(Boolean).join('\n\n')
    return { studyId, version: study.version, question: study.question, assumptions: analysis.current.assumptions.filter((a) => a.inCurrentQuestion).map((a) => a.statement), conclusion: conclusion.slice(0, 6000), takenAt: this.store.now() }
  }
  private static same = (a: ResearchBasis): string => JSON.stringify([a.studyId, a.version, a.question, a.assumptions, a.conclusion])
  private researchNow(ref: CampaignRef, taken: ResearchBasis | null, kept: string | null): ResearchBasis | null {
    if (!taken) return null
    try {
      const now = this.basis(ref.productId, taken.studyId), key = OutreachCampaigns.same(now)
      return key === OutreachCampaigns.same(taken) || key === kept ? null : now
    } catch {
      // The study was deleted: the campaign keeps what it took from it.
      return null
    }
  }
  research(ref: CampaignRef, choice: 'accept' | 'keep'): void {
    const campaign = this.base.editable(ref)
    const now = this.researchNow(ref, campaign.research, campaign.researchKept)
    // What was seen and sent until now rests on the version it was done with, so that one is kept.
    if (now) this.store.setCampaign(ref, choice === 'accept' ? { research: now, researchKept: null, researchHistory: [...(campaign.researchHistory ?? []), { ...campaign.research!, replacedAt: now.takenAt }] } : { researchKept: OutreachCampaigns.same(now) })
    this.base.changed()
  }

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
        this.store.setRecord(ref.campaignId, 'query', q.id, { status: 'running', error: null })
        try {
          const found = await this.ai.search(campaign, q, this.store.records(ref.campaignId, 'finding').map((f) => f.url), signal)
          const added = found.filter((f) => this.keepFinding(ref, { ...f, by: 'ai' })).length
          this.store.setRecord(ref.campaignId, 'query', q.id, { status: 'done', checkedAt: this.store.now(), found: added })
        } catch (error) {
          this.store.setRecord(ref.campaignId, 'query', q.id, { status: signal.aborted ? 'waiting' : 'failed', error: signal.aborted ? null : reasonOf(error), checkedAt: this.store.now() })
          if (signal.aborted) throw error
          failed = error
        }
        this.base.changed()
      }
      if (failed && queries.length === 1) throw failed
    })
  }
  /**
   * One address is one finding. A page that would not open before and does now replaces its empty line; what the owner
   * corrected stays. A page that speaks about another direction as well stays one finding with both.
   */
  private keepFinding(ref: CampaignRef, finding: Omit<Finding, 'checkedAt' | 'excluded' | 'corrected'>): boolean {
    const known = this.store.records(ref.campaignId, 'finding'), address = canonicalAddress(finding.url)
    const old = known.find((f) => canonicalAddress(f.url) === address)
    if (old) {
      if (finding.read !== 'unavailable' && finding.direction && finding.direction !== old.direction && !old.also?.some((a) => a.direction === finding.direction)) {
        this.store.setRecord(ref.campaignId, 'finding', old.id, { also: [...(old.also ?? []), { direction: finding.direction, stance: finding.stance }] })
        return false
      }
      if (!old.corrected && old.read !== 'full' && finding.read !== 'unavailable') this.store.setRecord(ref.campaignId, 'finding', old.id, { ...finding, checkedAt: this.store.now() })
      return false
    }
    if (known.length >= OUTREACH_LIMITS.findings) return false
    this.store.addRecord(ref.campaignId, 'finding', { ...finding, checkedAt: this.store.now(), excluded: null, corrected: false })
    return true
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
    const old = this.store.record(ref.campaignId, 'finding', id), next: Partial<Finding> = {}
    for (const key of ['summary', 'about', 'task', 'difficulty', 'before', 'consequence', 'payer', 'region', 'authorRole', 'direction'] as const) if (typeof input[key] === 'string') next[key] = line(input[key], 600)
    if (input.stance) next.stance = pick(input.stance, ['for', 'against', 'unclear'] as const, old.stance)
    if (input.sourceType) next.sourceType = pick(input.sourceType, SOURCE_TYPES, old.sourceType)
    if (Array.isArray(input.facts)) next.facts = FACTS.filter((f): f is Fact => input.facts!.includes(f))
    if (next.facts?.length === 0) next.facts = ['unknown']
    if (input.excluded !== undefined) {
      if (input.excluded !== null && !line(input.excluded)) throw new ApiError('invalid_input', 'Say why it is left out.')
      next.excluded = input.excluded === null ? null : line(input.excluded)
    }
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

  // ───────────────────────────── the brand ─────────────────────────────

  saveBrand(rawProduct: Id, input: BrandInput): Brand {
    const productId = this.base.product(rawProduct), old = this.store.brand(productId), next: Brand = { ...old }
    for (const key of ['publicName', 'founder', 'site', 'siteText', 'replyTested', 'language'] as const) if (input[key] !== undefined) next[key] = line(input[key], 300)
    for (const key of ['description', 'signature', 'postal', 'optOut', 'siteBrief'] as const) if (input[key] !== undefined) next[key] = long(input[key], 3000)
    if (input.brief) next.brief = Object.fromEntries(BRIEF_FIELDS.map((f) => [f, long(input.brief![f], 1000)])) as unknown as Brand['brief']
    if (next.description !== old.description) next.descriptionVersion = Math.max(old.descriptionVersion, old.description ? 1 : 0) + 1
    if (input.sender !== undefined) next.sender = input.sender.trim() ? parseEmail(input.sender, 'The sender address') : ''
    if (!/\p{L}{3}/u.test(next.optOut)) throw new ApiError('invalid_input', 'The wording of refusal is required in every letter.')
    if (input.materials) next.materials = input.materials.slice(0, 30).map((m) => ({ name: line(m.name, 160), kind: pick(m.kind, ['working', 'simulation', 'local'] as const, 'simulation'), url: line(m.url, 1000), note: line(m.note, 500) })).filter((m) => m.name)
    for (const m of next.materials) if (m.kind !== 'local' && m.url && !publicAddress(m.url)) throw new ApiError('invalid_input', `The address of "${m.name}" is not public. Mark it as local, or give its public address.`)
    if (input.domains) next.domains = input.domains.slice(0, 20).map((d) => ({ domain: plainDomain(String(d.domain)), state: pick(d.state, ['proposed', 'free', 'bought', 'connected', 'rejected'] as const, 'proposed'), risk: line(d.risk, 300), source: line(d.source, 300), firstYear: line(d.firstYear, 40), renewal: line(d.renewal, 40), checkedAt: date(d.checkedAt) })).filter((d) => d.domain)
    // A letter that still has the former address or signature is out of date, and checks of another site say nothing about this one.
    next.earlier = [...new Set([...old.earlier, ...(['postal', 'signature'] as const).filter((k) => old[k] && old[k] !== next[k]).map((k) => old[k])])].filter((t) => t !== next.postal && t !== next.signature).slice(-10)
    if (plainDomain(next.site) !== plainDomain(old.site)) Object.assign(next, { checks: [], dns: null })
    if (next.sender !== old.sender) Object.assign(next, { dns: null, replyTested: input.replyTested === undefined ? '' : next.replyTested })
    this.store.setBrand(productId, next)
    this.base.changed()
    return next
  }
  async checkSite(rawProduct: Id): Promise<Brand> {
    const productId = this.base.product(rawProduct)
    if (!this.probe) throw new ApiError('unavailable', 'The site cannot be checked from here.')
    const site = this.store.brand(productId).site
    const result = await checkSite(this.probe, this.store.brand(productId), this.store.now())
    const now = this.store.brand(productId)
    if (now.site === site) this.store.setBrand(productId, { ...now, ...result })
    this.base.changed()
    return this.store.brand(productId)
  }

  // ───────────────────────────── companies ─────────────────────────────

  findCompanies(ref: CampaignRef): void {
    const campaign = this.base.active(ref)
    this.base.start(ref, 'companies', 1, async ({ signal }) => {
      const known = this.store.companies(ref.campaignId)
      const found = await this.ai.companies(campaign, this.store.records(ref.campaignId, 'offer').at(-1) ?? null, known.flatMap((c) => [c.domain, ...c.otherDomains]).filter(Boolean), signal)
      if (signal.aborted) return
      const now = this.store.companies(ref.campaignId)
      for (const { company, contacts } of found) {
        if (now.length >= OUTREACH_LIMITS.companies || now.some((c) => [c.domain, ...c.otherDomains].includes(company.domain))) continue
        const people = contacts.map((c) => ({ ...c, id: randomUUID(), confirmedAt: null }))
        const free = people.filter((c) => !this.store.blocked(ref.productId, c.email))
        this.store.saveCompany(ref.campaignId, { ...company, group: 'proposed', excludeReason: '', contacts: people, contactId: free.length === 1 ? free[0]!.id : null, history: [{ at: this.store.now(), what: 'Found by the search', detail: '' }] })
      }
      if (found.length === 0) throw new ApiError('not_found', 'No new company was found. Change the type of company or the place and try again.')
    })
  }
  private change(ref: CampaignRef, id: Id, patch: Partial<Company>, what?: string, detail = ''): void {
    const company = this.store.company(ref.campaignId, id)
    this.store.saveCompany(ref.campaignId, { ...company, ...patch, id, createdAt: company.createdAt, history: what ? [...company.history, { at: this.store.now(), what, detail }] : company.history })
    this.base.changed()
  }
  saveCompany(ref: CampaignRef, id: Id | null, input: CompanyInput): Id {
    this.base.editable(ref)
    const domain = input.domain?.trim() ? plainDomain(input.domain) : ''
    const data = {
      name: line(input.name, 160), domain, otherDomains: [...new Set((input.otherDomains ?? []).map(plainDomain))].filter((d) => d && d !== domain), segment: line(input.segment), signal: line(input.signal, 600), signalUrl: input.signalUrl?.trim() ? publicAddress(input.signalUrl) ?? '' : '',
      feature: line(input.feature, 600), why: line(input.why, 600), unknown: line(input.unknown, 600), risk: line(input.risk, 600), conditions: line(input.conditions, 600),
      client: line(input.client, 160), project: line(input.project, 300)
    }
    if (!data.name) throw new ApiError('invalid_input', 'Enter the name of the company.')
    if (input.signalUrl?.trim() && !data.signalUrl) throw new ApiError('invalid_input', 'The page of the reason is not a public web address.')
    const mine = [domain, ...data.otherDomains].filter((d) => d && !sharedHost(d))
    const twin = this.store.companies(ref.campaignId).find((c) => c.id !== id && [c.domain, ...c.otherDomains].some((d) => mine.includes(d)))
    if (twin) throw new ApiError('conflict', `${twin.name} has this domain already. One company is counted once.`)
    if (id) {
      const old = this.store.company(ref.campaignId, id)
      this.change(ref, id, { ...data, sources: [...new Set([...old.sources, data.signalUrl].filter(Boolean))] }, 'Card corrected')
      return id
    }
    const made = this.store.saveCompany(ref.campaignId, { ...data, sources: data.signalUrl ? [data.signalUrl] : [], group: 'proposed', excludeReason: '', contacts: [], contactId: null, history: [{ at: this.store.now(), what: 'Added by you', detail: '' }] })
    this.base.changed()
    return made
  }
  decide(ref: CampaignRef, id: Id, group: Group, reason: string): void {
    this.base.editable(ref)
    const company = this.store.company(ref.campaignId, id), why = line(reason, 500)
    if (!['proposed', 'first', 'reserve', 'later', 'excluded'].includes(group)) throw new ApiError('invalid_input', 'Choose the group.')
    if (group === 'excluded' && !why) throw new ApiError('invalid_input', 'Say why it is left out.')
    const contact = company.contacts.find((c) => c.id === company.contactId)
    if ((group === 'first' || group === 'reserve') && contact && this.store.blocked(ref.productId, contact.email)) throw new ApiError('invalid_state', 'This person asked not to be written to. Choose another recipient of the company.')
    const chosen = group === 'first' || group === 'reserve', before = chosen && !company.again ? this.base.earlier(ref, company)[0] : undefined
    if (before && !why) throw new ApiError('invalid_state', before.refused ? 'This company said no in another campaign of the product. Say why you write again.' : 'Another campaign of the product wrote to this company already. Say why you write again.')
    this.change(ref, id, { group, excludeReason: group === 'excluded' ? why : '', ...(before ? { again: why } : {}) }, `Group: ${group}`, why)
  }
  removeCompany(ref: CampaignRef, id: Id): void {
    this.base.editable(ref)
    this.store.company(ref.campaignId, id)
    if (this.store.sends(ref.campaignId).some((s) => s.companyId === id && s.confirmedBy === 'provider')) throw new ApiError('invalid_state', 'A letter was sent to this company, so it stays in the counts. Exclude it instead.')
    if (this.store.letters(ref.campaignId).some((l) => l.companyId === id && l.draft && l.draft.state !== 'failed' && l.draft.state !== 'missing')) throw new ApiError('invalid_state', 'A draft for this company is in Gmail. Delete it there and check the drafts first.')
    this.store.removeCompany(ref.campaignId, id)
    this.base.changed()
  }
  saveContact(ref: CampaignRef, companyId: Id, input: { id?: Id; name: string; role: string; email: string; kind: 'personal' | 'shared'; source: string }): void {
    this.base.editable(ref)
    const company = this.store.company(ref.campaignId, companyId), email = parseEmail(input.email, 'The address')
    const taken = this.store.companies(ref.campaignId).find((c) => c.contacts.some((p) => p.email === email && (c.id !== companyId || p.id !== input.id)))
    if (taken) throw new ApiError('conflict', `This address is on the card of ${taken.name} already.`)
    const old = company.contacts.find((c) => c.id === input.id)
    const contact = { id: old?.id ?? randomUUID(), name: line(input.name, 160), role: line(input.role, 160), email, kind: pick(input.kind, ['personal', 'shared'] as const, 'personal'), source: line(input.source, 500), confirmedAt: old && old.email === email && old.source === line(input.source, 500) ? old.confirmedAt : null }
    this.change(ref, companyId, { contacts: old ? company.contacts.map((c) => (c.id === old.id ? contact : c)) : [...company.contacts, contact], contactId: company.contactId ?? (this.store.blocked(ref.productId, email) ? null : contact.id) }, old ? 'Contact corrected' : 'Contact added')
  }
  /** `confirm`: the owner compared the address with its source; `choose`: letters go to this person. */
  contact(ref: CampaignRef, companyId: Id, contactId: Id, action: 'confirm' | 'choose' | 'remove'): void {
    this.base.editable(ref)
    const company = this.store.company(ref.campaignId, companyId), contact = company.contacts.find((c) => c.id === contactId)
    if (!contact) throw new ApiError('not_found', 'This contact is no longer on the card.')
    if (action === 'confirm') {
      if (!contact.source) throw new ApiError('invalid_input', 'Say where the address is published first.')
      return this.change(ref, companyId, { contacts: company.contacts.map((c) => (c.id === contactId ? { ...c, confirmedAt: this.store.now() } : c)) }, 'Address checked by you')
    }
    if (action === 'choose') {
      if (this.store.blocked(ref.productId, contact.email)) throw new ApiError('invalid_state', 'This person asked not to be written to. Choose another recipient of the company.')
      return this.change(ref, companyId, { contactId }, 'Recipient chosen')
    }
    if (this.store.sends(ref.campaignId).some((s) => s.contactId === contactId) || this.store.letters(ref.campaignId).some((l) => l.contactId === contactId)) throw new ApiError('invalid_state', 'There is a letter to this person. Choose another recipient instead.')
    this.change(ref, companyId, { contacts: company.contacts.filter((c) => c.id !== contactId), contactId: company.contactId === contactId ? null : company.contactId }, 'Contact removed')
  }
  block(rawProduct: Id, address: string): void {
    const productId = this.base.product(rawProduct), raw = address.trim().toLowerCase()
    if (raw.startsWith('@')) {
      const domain = plainDomain(raw.slice(1))
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) || sharedHost(domain)) throw new ApiError('invalid_input', 'A whole company is written as @its-domain. A shared mail provider cannot be blocked as a whole.')
      this.store.addNoContact(productId, `@${domain}`, null)
    } else this.store.addNoContact(productId, parseEmail(raw, 'The address'), null)
    this.base.changed()
  }
  unblock(rawProduct: Id, id: Id): void {
    this.store.removeNoContact(this.base.product(rawProduct), { id })
    this.base.changed()
  }
  unlinkSend(ref: CampaignRef, id: Id): void {
    this.base.editable(ref)
    this.store.removeSend(ref.campaignId, id)
    this.base.changed()
  }

  // ───────────────────────────── trials, steps, orders, costs ─────────────────────────────

  saveRecord(ref: CampaignRef, kind: OwnerRecordKind, id: Id | null, rawCompany: Id | null, raw: Record<string, unknown>): void {
    this.base.editable(ref)
    const old = id ? this.store.record(ref.campaignId, kind as RecordKind, id) : null
    let companyId = rawCompany ? this.store.company(ref.campaignId, rawCompany).id : old?.companyId ?? null
    const needsCompany = (): Id => { if (!companyId) throw new ApiError('invalid_input', 'Choose the company.'); return companyId }
    let data: RecordData[OwnerRecordKind]
    if (kind === 'query') {
      const before = old as RecordData['query'] | null, query = line(raw.query, 300)
      if (!query) throw new ApiError('invalid_input', 'Write the query.')
      if (!before && this.store.records(ref.campaignId, 'query').length >= OUTREACH_LIMITS.queries) throw new ApiError('invalid_state', 'There are enough queries. Remove one first.')
      data = { direction: line(raw.direction, 120), question: line(raw.question, 400), query, sourceTypes: SOURCE_TYPES.filter((t) => Array.isArray(raw.sourceTypes) && raw.sourceTypes.includes(t)), status: 'waiting', error: null, checkedAt: before?.checkedAt ?? null, found: before?.found ?? 0 }
    } else if (kind === 'option') {
      const before = old as RecordData['option'] | null, values = (raw.values ?? {}) as Record<string, unknown>, name = line(raw.name, 160)
      if (!name) throw new ApiError('invalid_input', 'Name the option.')
      data = { name, values: Object.fromEntries(OPTION_FIELDS.map((f) => [f, line(values[f], 400)])) as RecordData['option']['values'], gaps: line(raw.gaps, 600), arguments: line(raw.arguments, 600), against: line(raw.against, 600), returnWhen: line(raw.returnWhen, 400), chosen: before?.chosen ?? false, reason: before?.reason ?? '' }
    } else if (kind === 'trial') {
      const before = old as RecordData['trial'] | null, meetingAt = date(raw.meetingAt)
      needsCompany()
      const today = dayIn(this.store.now(), this.store.campaign(ref).watch.timezone), day = (value: unknown, known: string | undefined): string => {
        const said = date(value) || (known ?? '')
        if (said && dayIn(said.length === 10 ? `${said}T12:00:00Z` : said) > today) throw new ApiError('invalid_input', 'This day has not come yet. Write down the day the company told you.')
        return said
      }
      // An older record has no such days: they stay open and the day of the record stands for them.
      const givenAt = day(raw.givenAt, before ? before.givenAt : today), datedAt = meetingAt ? day(raw.datedAt, before?.meetingAt ? before.datedAt : today) : ''
      const moved = before && before.meetingAt !== '' && meetingAt !== before.meetingAt, reason = line(raw.reason, 400)
      if (moved && !reason) throw new ApiError('invalid_input', 'Say why the meeting moved.')
      data = { basis: line(raw.basis, 600), executor: line(raw.executor, 160), project: line(raw.project, 300), input: line(raw.input, 600), action: line(raw.action, 600), expected: line(raw.expected, 600), limits: line(raw.limits, 600), meetingAt, moved: moved ? [...before.moved, { from: before.meetingAt, reason, at: this.store.now() }] : before?.moved ?? [], confirmed: raw.confirmed === true, unclear: raw.unclear === true, ...(givenAt ? { givenAt } : {}), ...(datedAt ? { datedAt } : {}) }
      if (!data.action) throw new ApiError('invalid_input', 'Say which one action the client should be able to do.')
      if (moved) this.store.addRecord(ref.campaignId, 'step', { kind: 'moved', at: this.store.now(), note: reason, source: '' }, companyId)
    } else if (kind === 'step') {
      needsCompany()
      const at = date(raw.at), source = line(raw.source, 500), what = pick(raw.kind, STEP_KINDS, 'unknown')
      if (!at || !source) throw new ApiError('invalid_input', 'Say when it happened and how you know.')
      // A showing is something that happened: a date ahead is a plan, not a showing.
      if (what === 'shown' && Date.parse(at) > this.base.core.clock.now().getTime()) throw new ApiError('invalid_input', 'This day has not come yet. Confirm the showing after it happened.')
      data = { kind: what, at, note: line(raw.note, 600), source }
    } else if (kind === 'order') {
      needsCompany()
      data = { title: line(raw.title, 200), payer: line(raw.payer, 200), project: line(raw.project, 200), kind: pick(raw.kind, ['paid', 'trial', 'own_fix', 'estimate'] as const, 'paid'), at: date(raw.at), deliveredAt: date(raw.deliveredAt) }
      if (!data.title || !data.payer || !data.at) throw new ApiError('invalid_input', 'Enter what was ordered, who pays and when.')
    } else if (kind === 'payment') {
      const order = this.store.record(ref.campaignId, 'order', requireText(raw.orderId, 'The order')), amount = number(raw.amount)
      if (amount === null || amount <= 0 || !date(raw.at)) throw new ApiError('invalid_input', 'Enter the amount that arrived and the day.')
      companyId = order.companyId
      data = { orderId: order.id, amount, currency: line(raw.currency, 8).toUpperCase() || 'USD', at: date(raw.at), kind: pick(raw.kind, ['payment', 'trial_charge'] as const, 'payment') }
    } else if (kind === 'cost') {
      const amount = (value: unknown): Amount => { const v = (value ?? {}) as Partial<Amount>, n = number(v.value), basis = pick(v.basis, ['fact', 'estimate', 'unknown'] as const, 'unknown'); return n === null || basis === 'unknown' ? { value: null, basis: 'unknown' } : { value: n, basis } }
      const minutes = (raw.minutes ?? {}) as Record<string, unknown>, task = line(raw.task, 200)
      if (!task) throw new ApiError('invalid_input', 'Name the task.')
      data = { task, currency: line(raw.currency, 8).toUpperCase() || 'USD', revenue: amount(raw.revenue), machine: amount(raw.machine), fixes: amount(raw.fixes), minutes: Object.fromEntries(TIME_PARTS.map((p) => [p, amount(minutes[p])])) as RecordData['cost']['minutes'], hourRate: number(raw.hourRate), human: raw.human !== false }
    } else throw new ApiError('invalid_input', 'This record cannot be written by hand.')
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

  // ───────────────────────────── the view and the result ─────────────────────────────

  private records(campaignId: Id): Records {
    const { store } = this
    return { companies: store.companies(campaignId), sends: store.sends(campaignId), events: store.events(campaignId), trials: store.records(campaignId, 'trial'), steps: store.records(campaignId, 'step'), orders: store.records(campaignId, 'order'), payments: store.records(campaignId, 'payment') }
  }
  private result(ref: CampaignRef, records: Records): Pick<CampaignView, 'numbers' | 'criterionResult' | 'answer' | 'next'> {
    const campaign = this.judged(ref, this.store.campaign(ref)), now = this.store.now(), { watch } = campaign
    const numbers = numbersOf(records, now)
    const first = records.sends.filter((s) => s.confirmedBy === 'provider').map((s) => s.sentAt).sort()[0]
    // Mail counts as read for the whole window only from the first letter on, and only when every area could be looked at.
    const complete = first !== undefined && watch.checkedFrom !== null && watch.checkedFrom <= first && this.store.mailbox(ref.productId).missing.length === 0
    const criterionResult = criterionOf(campaign.criterion, records, watch.checkedTo, complete, now)
    return { numbers, criterionResult, answer: answerOf(criterionResult, numbers, records.events), next: nextOf({ campaign, records, letters: this.letters.views(ref), mailbox: this.mailbox.view(ref.productId), result: criterionResult, numbers }) }
  }
  aggregate(ref: CampaignRef): Aggregate {
    const records = this.records(ref.campaignId), { numbers: n, criterionResult } = this.result(ref, records)
    return {
      companies: n.companies, letters: n.letters, replied: n.repliedOf.replied.length, humanMessages: n.humanMessages, autoReplies: n.autoReplies, bounced: n.bounced, tasks: n.tasks, shown: n.shown, paidCompanies: new Set(paidOrders(records).map((o) => o.companyId)).size,
      orders: n.orders, repeated: n.funnel.find((r) => r.stage === 'repeat')!.companies.length, criterion: criterionResult.state, decision: this.store.records(ref.campaignId, 'snapshot').findLast((s) => s.decision)?.decision?.kind ?? null
    }
  }

  view(ref: CampaignRef): CampaignView {
    const { researchKept, ...campaign } = this.judged(ref, this.base.campaign(ref))
    const { store } = this, id = ref.campaignId, records = this.records(id), offers = store.records(id, 'offer'), snapshots = store.records(id, 'snapshot'), last = snapshots.at(-1)
    return {
      campaign, researchNow: this.researchNow(ref, campaign.research, researchKept), ...records, events: records.events, letters: this.letters.views(ref), queries: store.records(id, 'query'), findings: store.records(id, 'finding'), options: store.records(id, 'option'),
      offers, costs: store.records(id, 'cost'), snapshots, brand: store.brand(ref.productId), mailbox: this.mailbox.view(ref.productId), noContact: store.noContact(ref.productId).map(({ eventId: _e, ...n }) => n),
      earlier: records.companies.flatMap((c) => this.base.earlier(ref, c)), notNow: records.companies.flatMap((c) => { const reason = this.letters.whyNot(ref, c.id, 'first'); return reason ? [{ companyId: c.id, reason }] : [] }), ...this.result(ref, records),
      stale: last !== undefined && last.fingerprint !== fingerprintOf(records, offers.length, campaign.criterion), job: this.base.jobs.get(id)?.job ?? null, jobError: this.base.errors.get(id) ?? null, cleanup: this.base.cleanup.of(id, campaign.cleanupAt), now: store.now()
    }
  }
  home(rawProduct: Id): OutreachHome {
    const productId = this.base.product(rawProduct)
    this.base.cleanup.overdue()
    return {
      mailbox: this.mailbox.view(productId),
      campaigns: this.store.campaigns(productId).map((c): CampaignRow => {
        const ref = { productId, campaignId: c.id }, { numbers, next, criterionResult } = this.result(ref, this.records(c.id))
        return { id: c.id, title: c.title, question: c.question, state: c.state, companies: c.aggregate?.companies ?? numbers.companies, replied: c.aggregate?.replied ?? numbers.repliedOf.replied.length, next, nextCheckAt: c.state === 'active' ? c.watch.nextAt : null, windowEndsAt: criterionResult.endsAt, cleanupAt: c.cleanupAt, cleanup: this.base.cleanup.of(c.id, c.cleanupAt) }
      })
    }
  }
  inbox(rawProduct: Id): InboxEvent[] {
    const productId = this.base.product(rawProduct)
    this.base.cleanup.overdue()
    const mailbox = this.store.mailbox(productId).connected
    return this.store.campaigns(productId).filter((c) => c.state !== 'cleaned').flatMap((c) => {
      const names = new Map(this.store.companies(c.id).map((x) => [x.id, x.name]))
      return this.store.events(c.id).filter((e) => e.link !== 'dismissed' && (e.seenAt === null || (e.link === 'review' && c.state !== 'closed'))).map((event) => ({ id: event.id, campaignId: c.id, campaign: c.title, company: event.companyId ? names.get(event.companyId) ?? null : null, mailbox, event }))
    }).sort((a, b) => b.event.receivedAt.localeCompare(a.event.receivedAt))
  }

  /** Freezes the answer as it is now; the owner's decision, when given, stays with what it was made on. */
  snapshot(ref: CampaignRef, decision?: Pick<OutreachDecision, 'kind' | 'grounds' | 'next' | 'factor' | 'group'>): void {
    this.base.editable(ref)
    let kept: OutreachDecision | null = null
    if (decision) {
      kept = { kind: pick(decision.kind, ['continue', 'change', 'stop', 'insufficient'] as const, 'insufficient'), grounds: long(decision.grounds, 2000), next: long(decision.next, 1000), factor: line(decision.factor, 200), group: line(decision.group, 300), at: this.store.now() }
      if (!kept.grounds || !kept.next) throw new ApiError('invalid_input', 'Write the grounds and what happens next, or why it ends here.')
      if (kept.kind === 'change' && !kept.factor) throw new ApiError('invalid_input', 'Choose the one thing to change in the next test.')
      if (kept.kind === 'change' && !kept.group) throw new ApiError('invalid_input', 'Say which companies the next test is compared with.')
    }
    const view = this.view(ref), { campaign, companies } = view, sent = view.sends.filter((s) => s.confirmedBy === 'provider')
    const data: ResultSnapshot = {
      answer: view.answer, next: view.next, criterion: campaign.criterion, criterionResult: view.criterionResult, numbers: view.numbers, checkedFrom: campaign.watch.checkedFrom, checkedTo: campaign.watch.checkedTo, missing: view.mailbox.missing,
      segment: [campaign.companyType, campaign.buyerRole, campaign.geography].filter(Boolean).join(', '), offerVersions: [...new Set(view.sends.map((s) => s.offerVersion).filter((v): v is number => v !== null))].sort((a, b) => a - b),
      groups: { first: companies.filter((c) => c.group === 'first').length, reserve: companies.filter((c) => c.group === 'reserve').length, excluded: companies.filter((c) => c.group === 'excluded').length },
      observations: view.findings.filter((f) => !f.excluded && f.read !== 'unavailable').map((f) => ({ text: f.summary, url: f.url, stance: f.stance })), fingerprint: fingerprintOf(this.records(ref.campaignId), view.offers.length, campaign.criterion), decision: kept,
      letters: { versions: [...new Set(sent.flatMap((s) => (s.letterVersion ? [s.letterVersion] : [])))].sort((a, b) => a - b), changed: sent.filter((s) => s.text === 'changed').length, none: sent.filter((s) => s.text === 'none').length },
      study: campaign.research && { version: campaign.research.version, takenAt: campaign.research.takenAt }
    }
    this.store.addRecord(ref.campaignId, 'snapshot', data)
    this.base.changed()
  }

  /**
   * The campaign as Markdown for a discussion: method, dates, figures, public links and the decision. Companies become numbers; people,
   * addresses, links in the owner's own words, ids of mail and end clients are taken out.
   */
  exportText(ref: CampaignRef): { name: string; text: string } {
    const v = this.view(ref), c = v.campaign, n = v.numbers, a = c.aggregate
    const decision = v.snapshots.findLast((s) => s.decision)?.decision
    const clean = withoutNames({ companies: v.companies, people: [v.brand.founder], clients: [...v.trials.map((t) => t.project), ...v.orders.flatMap((o) => [o.payer, o.project])], addresses: [v.brand.postal] })
    const domains = v.companies.flatMap((x) => [x.domain, ...x.otherDomains]).filter(Boolean)
    const day = (iso: string | null): string => (iso ? iso.slice(0, 10) : 'not known')
    const out = [`# ${clean(c.title)}`, '', `Date: ${day(v.now)}`, '', '## Question', '', clean(c.question), '', '## Figures', '']
    if (a) out.push(`- Companies: ${a.companies}`, `- Letters sent: ${a.letters}`, `- Companies that answered: ${a.replied}`, `- Messages of people: ${a.humanMessages}`, `- Automatic replies: ${a.autoReplies}`, `- Not delivered: ${a.bounced}`, `- Tasks: ${a.tasks}`, `- Showings: ${a.shown}`, `- Companies that paid: ${a.paidCompanies}`, `- Companies that came back: ${a.repeated}`, `- Criterion: ${a.criterion.replace('_', ' ')}`, ...(a.decision ? [`- Decision: ${a.decision}`] : []), '', 'The data of single companies was deleted. The history of orders and payments of single companies is gone for good, the conclusions can no longer be checked against their sources, and a late repeat order cannot be linked to this campaign.')
    else {
      out.push(...n.funnel.map((r) => `- ${{ sent: 'Sent, confirmed by the mailbox', replied: 'Answered', task: 'Gave a task and a date', shown: 'Shown to the client', paid: 'Paid', repeat: 'Came back with a new order' }[r.stage]}: ${r.companies.length} companies, ${r.records} records`),
        `- Not delivered: ${n.bounced}; automatic replies: ${n.autoReplies}; delivery of the rest is not known`, '', '## Method', '',
        `- Mail read from ${day(c.watch.checkedFrom)} to ${day(c.watch.checkedTo)}${v.mailbox.missing.length ? `; not read: ${v.mailbox.missing.join(', ')}` : ''}`,
        ...(c.criterion ? [`- Criterion: ${c.criterion.event.replaceAll('_', ' ')}, at least ${c.criterion.threshold} in ${c.criterion.windowDays} days${c.criterion.afterSending ? ' (set after the letters went out: a look back)' : ''}; now: ${v.criterionResult.state.replace('_', ' ')}`] : ['- No criterion was set']),
        '- One case shows no cause. Silence is not a refusal.')
      const links = v.findings.filter((f) => !f.excluded && f.read !== 'unavailable' && !closedLink(f.url) && !linkNames(f.url, clean) && !domains.some((d) => plainDomain(f.url) === d || plainDomain(f.url).endsWith(`.${d}`)))
      if (links.length) out.push('', '## Public observations', '', ...links.map((f) => `- (${f.stance}) ${clean(f.summary)} [${new URL(f.url).hostname}](${f.url})${f.read === 'partial' ? ' (read in part)' : ''}`))
      if (decision) out.push('', '## Decision', '', `${decision.kind}, ${day(decision.at)}`, '', clean(decision.grounds), '', `Next: ${clean(decision.next)}`, ...(decision.factor ? ['', `The one change: ${clean(decision.factor)}${decision.group ? `; compared with: ${clean(decision.group)}` : ''}`] : []))
    }
    return { name: `campaign-${day(v.now)}.md`, text: `${out.join('\n')}\n` }
  }
}
