// Draft preparation and channel modes (I-5, REQ-003 criteria 2-5).
//
// For each 'discovered' reply opportunity the AI is asked (without tools) for a classification and a reply.
// Its answer is validated by hand and checked locally before anything is saved. Then the channel mode decides:
//   observe  - nothing happens, the event stays 'discovered';
//   draft    - the draft is saved (state 'draft');
//   approval - the draft joins the approval queue (state 'awaiting_approval');
//   auto     - only simple, enabled, fully supported categories get an automatic approval and go through the
//              very same SendGate as a manual send; everything else is queued for the owner.

import { ApiError } from '../../shared/api'
import type { Channel, Id, Opportunity, OpportunityState } from '../../shared/types'
import type { Core } from '../core'
import type { DraftingService } from '../services'
import { buildReplyContext, contextIsCurrent, loadKnowledge, type ReplyContext } from './context'
import { withRole } from './role'
import type { ReplyProposal } from './draft-prompt'
import { SendBlockedError } from './gate'
import { autoEligibility, TOOL_FREE_REQUIRED_REASON, type Eligibility } from './modes'
import { askForReply, checkReply, knowledgeChanged, preparedState, RESEARCH_THREAD_NEVER_AUTO_REASON, waitingReason } from './reply-proposal'
import { researchExcerpt } from '../research/scrub'
import type { ReviewFlow } from './review'
import type { SendingFlow } from './sending'
import { OTHER_LOGIN_SPEAKS_REASON, type DraftMeta, type FlowStore } from './store'
import { errorMessage } from './util'

/** Why a reply in a research-kept thread has no AI draft: what the other person wrote is not stored, only a marker of it. Shown as written. */
export const RESEARCH_TEXT_KEPT_OUT_REASON = 'The text of this conversation is kept out for research, so the AI wrote no draft. Write the reply yourself.'

export const NO_KNOWLEDGE_REASON = 'no approved product knowledge'

/** Opportunities handled per batch, and per call; the rest waits for the next check. */
const BATCH_SIZE = 5
const MAX_PER_PASS = 20
/** An automatic reply that has been waiting this long (limits, pause) is no longer sent without a fresh look. */
const AUTO_HOLD_MAX_MS = 24 * 60 * 60 * 1000

export type PrepareOutcome = 'prepared' | 'auto_sent' | 'needs_user' | 'no_reply' | 'skipped'

/** What one pass over a channel did. */
interface PassSummary {
  prepared: number
  autoSent: number
  needsUser: number
}

/** A proposal of the AI on its way to becoming a draft, with everything it was made from. */
interface ProposedReply {
  opp: Opportunity
  channel: Channel
  ctx: ReplyContext
  proposal: ReplyProposal
  /** The owner asked for the draft: then nothing is sent. */
  explicit: boolean
  engineToolFree: boolean
}

/** States from which the owner may ask the AI to (re)prepare a draft. */
const REDRAFTABLE: OpportunityState[] = ['discovered', 'needs_user', 'no_reply', 'error', 'deferred', 'draft', 'awaiting_approval']

export class DraftingFlow implements DraftingService {
  private readonly processing = new Set<string>()
  private readonly analyzing = new Set<string>()

  constructor(
    private readonly core: Core,
    private readonly store: FlowStore,
    private readonly review: ReviewFlow,
    private readonly sending: SendingFlow
  ) {}

  async processChannel(channelId: Id): Promise<PassSummary> {
    const summary: PassSummary = { prepared: 0, autoSent: 0, needsUser: 0 }
    if (this.processing.has(channelId)) return summary
    let channel: Channel
    try {
      channel = this.core.repos.channel(channelId)
    } catch {
      return summary
    }
    if (channel.status === 'paused') return summary

    this.processing.add(channelId)
    try {
      this.resetStale(channelId)
      await this.settleAutoApprovals(channel, summary)
      // Observation mode only shows events: no AI work and no drafts.
      if (channel.mode !== 'observe') await this.prepareDiscovered(channelId, summary)
      return summary
    } finally {
      this.processing.delete(channelId)
    }
  }

  /** Prepares the oldest waiting replies, batch by batch; the list is read again for each, as items come and go meanwhile. */
  private async prepareDiscovered(channelId: Id, summary: PassSummary): Promise<void> {
    const seen = new Set<string>()
    while (seen.size < MAX_PER_PASS) {
      const batch = this.store
        .list({ channelId, kind: 'reply', states: ['discovered'], limit: 500 })
        .reverse()
        .filter((o) => !seen.has(o.id))
        .slice(0, Math.min(BATCH_SIZE, MAX_PER_PASS - seen.size))
      if (batch.length === 0) break
      for (const opp of batch) {
        seen.add(opp.id)
        const outcome = await this.prepareOne(opp.id, { explicit: false })
        if (outcome === 'prepared' || outcome === 'auto_sent') summary.prepared++
        if (outcome === 'needs_user') summary.needsUser++
        if (outcome === 'auto_sent') summary.autoSent++
      }
    }
  }

  /** Items left 'analyzing' by a stopped process would never be picked up again. */
  private resetStale(channelId: Id): void {
    for (const opp of this.store.list({ channelId, states: ['analyzing'], limit: 500 })) {
      if (this.analyzing.has(opp.id)) continue
      this.store.transition(opp.id, ['analyzing'], 'discovered', 'Drafting was interrupted; it will be prepared again.')
    }
  }

  /**
   * Automatic approvals that could not be used yet (limits, pause) are retried while they are fresh; ones that
   * no longer match the channel mode, or waited too long, go back to the owner.
   */
  private async settleAutoApprovals(channel: Channel, summary: { autoSent: number }): Promise<void> {
    for (const opp of this.store.list({ channelId: channel.id, kind: 'reply', states: ['ready'], limit: 200 })) {
      const draft = this.core.repos.latestDraft(opp.id)
      const approval = draft ? this.core.repos.activeApproval(draft.id) : null
      if (!approval || approval.approvedBy !== 'auto_rule') continue
      const reason = this.reviewAgainReason(channel, opp, approval.approvedAt)
      if (reason !== null) {
        this.review.returnToReview(opp.id, reason)
        continue
      }
      if ((await this.autoSend(opp.id)) === 'auto_sent') summary.autoSent++
    }
    this.store.notify()
  }

  /** Why an automatic approval no longer holds and the owner looks at the reply again; null while it may still be sent. */
  private reviewAgainReason(channel: Channel, opp: Opportunity, approvedAt: string): string | null {
    if (channel.mode !== 'auto') return 'The channel is no longer in automatic mode; review this reply.'
    if (!this.core.engines.selected()?.toolFree) return TOOL_FREE_REQUIRED_REASON
    if (this.isLinkedResearchOpportunity(opp) || this.isGuardedResearchOpportunity(opp)) return RESEARCH_THREAD_NEVER_AUTO_REASON
    if (this.core.clock.now().getTime() - Date.parse(approvedAt) > AUTO_HOLD_MAX_MS) return 'The automatic reply waited too long to be sent; review it again.'
    return null
  }

  private isLinkedResearchOpportunity(opp: Opportunity): boolean {
    if (!opp.discussionId) return false
    const discussion = this.store.discussion(opp.discussionId)
    return !!discussion && this.core.services.researchEvidence?.isLinkedThread(opp.channelId, discussion.externalId) === true
  }

  /**
   * True for a reply in a thread a research search keeps as a buyer story. The text of other people in such a thread is not stored (the
   * reply is drafted from a marker), so nothing there is approved or sent without the owner.
   */
  private isGuardedResearchOpportunity(opp: Opportunity): boolean {
    if (!opp.discussionId) return false
    const discussion = this.store.discussion(opp.discussionId)
    return !!discussion && this.core.services.researchEvidence?.guardsThread(opp.channelId, discussion.externalId) === true
  }

  /**
   * Prepares the draft for one reply opportunity. `explicit` is the owner asking for it: then it never sends
   * anything and can restart from most states.
   */
  async prepareOne(id: Id, options: { explicit: boolean }): Promise<PrepareOutcome> {
    const opp = this.store.requireOpportunity(id)
    if (opp.kind !== 'reply') throw new ApiError('invalid_state', 'Only replies are prepared from comments; standalone posts are suggested per channel.')
    if (!this.mayBePrepared(opp, options.explicit)) return 'skipped'
    const from: OpportunityState[] = options.explicit ? REDRAFTABLE : ['discovered']
    if (!this.store.transition(id, from, 'analyzing')) {
      if (options.explicit) throw new ApiError('invalid_state', `A draft cannot be prepared while the item is "${opp.state.replace('_', ' ')}".`)
      return 'skipped'
    }
    this.analyzing.add(id)
    this.store.notify()
    try {
      return await this.analyze(id, options.explicit)
    } catch (error) {
      this.core.log.error('drafting', `Unexpected drafting error: ${errorMessage(error)}`, opp.channelId)
      this.toNeedsUser(id, `Drafting failed unexpectedly: ${errorMessage(error)}`)
      return 'needs_user'
    } finally {
      this.analyzing.delete(id)
      this.store.notify()
    }
  }

  /** False when no draft is prepared for the item, with the reason left on it; the owner who asked for one is told by an error instead. */
  private mayBePrepared(opp: Opportunity, explicit: boolean): boolean {
    if (this.isLinkedResearchOpportunity(opp)) {
      const reason = RESEARCH_THREAD_NEVER_AUTO_REASON
      if (explicit) throw new ApiError('invalid_state', reason)
      this.store.updateOpportunity(opp.id, { state: 'cancelled', reason })
      this.store.notify()
      return false
    }
    // One login of a product speaks per discussion (DEC-010). The item keeps its place and is picked up again once the
    // other login's item is rejected or deferred; the owner is told why nothing happens meanwhile.
    if (!this.store.otherLoginSpeakingFor(opp)) return true
    if (explicit) throw new ApiError('invalid_state', OTHER_LOGIN_SPEAKS_REASON)
    if (opp.reason !== OTHER_LOGIN_SPEAKS_REASON) {
      this.store.updateOpportunity(opp.id, { reason: OTHER_LOGIN_SPEAKS_REASON })
      this.store.notify()
    }
    return false
  }

  private toNeedsUser(id: Id, reason: string): PrepareOutcome {
    this.store.transition(id, ['analyzing'], 'needs_user', reason)
    return 'needs_user'
  }

  private async analyze(id: Id, explicit: boolean): Promise<PrepareOutcome> {
    const opp = this.store.requireOpportunity(id)
    const channel = this.store.requireChannel(opp.channelId)

    let ctx: ReplyContext
    try {
      ctx = buildReplyContext(this.core, this.store, opp)
    } catch (error) {
      return this.toNeedsUser(id, `The conversation is not available: ${errorMessage(error)}`)
    }
    // In a thread a research search keeps, other people's text is stored as a marker only. The AI is not asked to answer a marker.
    const marker = researchExcerpt('text')
    if (ctx.comment.body.includes(marker) && this.isGuardedResearchOpportunity(opp)) return this.toNeedsUser(id, RESEARCH_TEXT_KEPT_OUT_REASON)
    if (ctx.knowledge.approved.length === 0) return this.toNeedsUser(id, NO_KNOWLEDGE_REASON)

    const answer = await askForReply(this.core, ctx)
    if ('unavailable' in answer) return this.toNeedsUser(id, answer.unavailable)
    const { proposal, engineToolFree } = answer

    // The thread may have changed while the AI was working: a draft for the old text must not be saved.
    if (!contextIsCurrent(this.store, ctx)) {
      this.store.transition(id, ['analyzing'], 'discovered', `The ${ctx.source === 'new_post' ? 'post' : 'comment'} changed while the draft was being prepared; it will be prepared again.`)
      return 'skipped'
    }

    // The facts may have changed while the AI was working (a new passport version, a claim withdrawn): a draft built
    // on the old ones is dropped and prepared again, never saved or sent.
    const fresh = loadKnowledge(this.core, opp.productId)
    if (knowledgeChanged(ctx.knowledge, fresh, proposal.usedClaimIds)) {
      this.store.transition(id, ['analyzing'], 'discovered', 'Product knowledge changed while the draft was being prepared; it will be prepared again.')
      return 'skipped'
    }
    return this.followDecision({ opp, channel, ctx: { ...ctx, knowledge: fresh }, proposal, explicit, engineToolFree })
  }

  /** The AI's decision is kept on the item and followed: nothing to answer, a question or a handover to the owner, or a reply. */
  private async followDecision(proposed: ProposedReply): Promise<PrepareOutcome> {
    const { proposal } = proposed
    const { id } = proposed.opp
    this.store.updateOpportunity(id, { category: proposal.category, decision: proposal.decision })
    switch (proposal.decision) {
      case 'ignore': {
        this.store.transition(id, ['analyzing'], 'no_reply', proposal.rationale || 'The AI found that no reply is needed.')
        return 'no_reply'
      }
      case 'ask_user':
        return this.toNeedsUser(id, `The AI needs your input: ${proposal.rationale || 'the available facts are not enough to answer.'}`)
      case 'handoff':
        return this.toNeedsUser(id, `Handed over to you without a draft: ${proposal.rationale || 'this needs your own answer.'}`)
      default:
        return this.applyReply(proposed)
    }
  }

  private async applyReply(proposed: ProposedReply): Promise<PrepareOutcome> {
    const { opp, channel, ctx, proposal, explicit } = proposed
    const { violations, usedClaims } = checkReply(ctx, proposal)
    if (violations.length > 0) return this.toNeedsUser(opp.id, `The draft was blocked by the safety checks: ${violations.join('; ')}.`)

    const eligibility = channel.mode === 'auto' && !explicit ? this.automaticSending(proposed) : null
    const saved = this.saveReply(opp, proposal.reply, { state: preparedState(channel.mode, explicit), reason: waitingReason(eligibility) }, {
      knowledgeVersionId: ctx.knowledge.versionId,
      usedClaimLineageIds: [...new Set(usedClaims.map((c) => c.lineageId))],
      rationale: withRole(proposal.rationale, ctx.role),
      author: 'ai'
    })
    if (!saved) return 'skipped'

    if (eligibility?.eligible) {
      this.review.createAutoApproval(opp.id, saved, eligibility.ruleId)
      return (await this.autoSend(opp.id)) === 'auto_sent' ? 'auto_sent' : 'prepared'
    }
    return 'prepared'
  }

  /** Whether the reply may be sent without the owner, or why not. */
  private automaticSending({ opp, channel, ctx, proposal, engineToolFree }: ProposedReply): Eligibility {
    if (this.isGuardedResearchOpportunity(opp)) return { eligible: false, why: RESEARCH_THREAD_NEVER_AUTO_REASON }
    return autoEligibility({
      channel,
      category: proposal.category,
      decision: proposal.decision,
      source: ctx.source,
      commentBody: ctx.comment.body,
      reply: proposal.reply,
      usedClaimIds: proposal.usedClaimIds,
      approved: ctx.knowledge.approved,
      engineToolFree
    })
  }

  /** Saves the draft and moves the item in one step; null when the item was taken meanwhile and nothing is saved. */
  private saveReply(opp: Opportunity, text: string, target: { state: OpportunityState; reason: string }, meta: DraftMeta): ReturnType<FlowStore['insertDraft']> | null {
    return this.core.db.transaction(() => {
      // Another login may have started speaking here while the AI was working: nothing is saved for this one.
      if (this.store.otherLoginSpeakingFor(opp)) {
        this.store.transition(opp.id, ['analyzing'], 'discovered', OTHER_LOGIN_SPEAKS_REASON)
        return null
      }
      if (!this.store.transition(opp.id, ['analyzing'], target.state, target.reason)) return null // the owner acted meanwhile
      this.store.invalidateApprovals(opp.id, 'A new draft was prepared')
      return this.store.insertDraft(opp.id, { title: null, text, link: null, attachments: [] }, meta)
    })()
  }

  /** Sends an automatically approved reply through the same path and gate as a manual send. */
  private async autoSend(opportunityId: Id): Promise<'auto_sent' | 'held'> {
    try {
      const action = await this.sending.send(opportunityId, { automatic: true })
      // A definite failure was not sent; the sender has already put the item where the owner will see it.
      return action.state === 'failed' ? 'held' : 'auto_sent'
    } catch (error) {
      if (!(error instanceof SendBlockedError)) {
        this.core.log.error('drafting', `Automatic send failed unexpectedly: ${errorMessage(error)}`)
        this.review.returnToReview(opportunityId, `The automatic send failed unexpectedly: ${errorMessage(error)}`)
        return 'held'
      }
      // 'hold': stays approved and is retried on the next pass. 'review'/'cancel' were applied by the sender.
      if (error.block.effect === 'hold' && this.store.requireOpportunity(opportunityId).state === 'ready') {
        this.store.updateOpportunity(opportunityId, { reason: `Automatic reply waiting: ${error.message}` })
      }
      return 'held'
    }
  }
}

