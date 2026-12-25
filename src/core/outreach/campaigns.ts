// The campaigns of a product (REQ-024, REQ-036): the question and the criterion, the pause, the closure and the cleanup, and the snapshots of the
// result.
import { ApiError } from '../../shared/api'
import { CRITERION_EVENTS, EMPTY_BRIEF, KEEP_DAYS, type CampaignBrief, type CampaignRef, type CampaignView, type Criterion } from '../../shared/outreach'
import { fingerprintOf } from '../../shared/outreach-metrics'
import type { Id } from '../../shared/types'
import { line, type OutreachBase } from './base'
import type { OutreachMailbox } from './mailbox'
import { decisionOf, snapshotOf, type DecisionInput } from './snapshot'
import { newWatch } from './store'
import type { OutreachStudy } from './study'
import type { OutreachViews } from './view'

const DAY = 86_400_000

export class OutreachCampaigns {
  constructor(private readonly base: OutreachBase, private readonly mailbox: OutreachMailbox, private readonly study: OutreachStudy, private readonly views: OutreachViews) {}
  private get store(): OutreachBase['store'] { return this.base.store }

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

  create(rawProduct: Id, input: Partial<CampaignBrief> & { studyId?: Id; criterion?: Partial<Criterion> | null }): CampaignView {
    const productId = this.base.product(rawProduct)
    this.base.cleanup.overdue()
    const brief = this.brief(input)
    const id = this.store.addCampaign(productId, { ...brief, research: input.studyId ? this.study.basis(productId, input.studyId) : null, researchKept: null, criterion: this.criterion(null, input.criterion), watch: newWatch(Intl.DateTimeFormat().resolvedOptions().timeZone || undefined), aggregate: null })
    this.base.changed()
    return this.views.view({ productId, campaignId: id })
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

  /** Freezes the answer as it is now; the owner's decision, when given, stays with what it was made on. */
  snapshot(ref: CampaignRef, decision?: DecisionInput): void {
    this.base.editable(ref)
    const kept = decision ? decisionOf(decision, this.store.now()) : null
    const view = this.views.view(ref)
    const fingerprint = fingerprintOf(this.views.records(ref.campaignId), view.offers.length, view.campaign.criterion)
    this.store.addRecord(ref.campaignId, 'snapshot', snapshotOf(view, fingerprint, kept))
    this.base.changed()
  }
}
