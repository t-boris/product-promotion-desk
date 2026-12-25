// Review and approval binding (REQ-004 criterion 1, REQ-001 invalidation).
//
// A draft is immutable: every edit inserts a NEW draft row and invalidates the approvals of the old content.
// An approval stores the hash of the exact content, account and destination it was given for; the SendGate
// recomputes that hash from the current records at send time.

import { ApiError, type DraftInput } from '../../shared/api'
import type { Approval, Channel, Draft, Id, Opportunity, OpportunityState } from '../../shared/types'
import { judgedForFit, noConnectorProblem, renderForPlatform } from '../../shared/post-format'
import type { PipelineHooks } from '../services'
import type { Core } from '../core'
import { hasInstagramMediaOptions } from '../../shared/instagram-media'
import { attachmentProblem } from './attachments'
import { assertInstagramMediaFits, assertQuickPlatformFits, assertTopicFits, assertVideoAsFits, inheritPostType, normalizeDraftInput } from './draft-input'
import { contentHash, hashedIdentity } from './hash'
import { sendFitProblems, sendWays, takesInstagramMedia, takesReel } from './send-ways'
import { OTHER_LOGIN_SPEAKS_REASON, SEND_LOCKED_STATES, SPEAKING_STATES, type DraftContent, type FlowStore } from './store'

export const FACTS_CHANGED_REASON = 'Product facts changed; review again'

/** States from which the owner may approve the latest draft. */
const APPROVABLE: OpportunityState[] = ['draft', 'awaiting_approval', 'ready', 'deferred', 'needs_user', 'error', 'no_reply']
/**
 * States holding content that may be waiting for a send and therefore depends on product facts. 'analyzing' is
 * included because the AI call in flight reads the old facts: its result is dropped and the item is prepared again.
 */
const FACT_DEPENDENT: OpportunityState[] = ['analyzing', 'draft', 'awaiting_approval', 'ready', 'deferred']

function assertApprovable(opp: Opportunity): void {
  if (!APPROVABLE.includes(opp.state)) throw new ApiError('invalid_state', `This item cannot be approved while it is "${opp.state}".`)
}

/** What only a post can have, and a reply was given all the same; null when it holds nothing of the kind. */
function postOnlyProblem(content: DraftContent): string | null {
  if (content.postType === 'quick') return 'A reply cannot be a picture post: only a post is.'
  if (content.topicTag) return 'A reply has no topic: only a post is filed under one.'
  if (content.videoAs) return 'A reply is not a Reel: only a post is.'
  if (content.videoCover) return 'A reply has no cover: only a post\'s video has one.'
  if (hasInstagramMediaOptions(content)) return 'A reply cannot use Instagram Story, alt text or people tags: only a post can.'
  return null
}

/** What an edit keeps of the draft it replaces: the AI's rationale and the facts it rests on. */
const basisOf = (previous: Draft | null): Pick<Draft, 'knowledgeVersionId' | 'usedClaimLineageIds' | 'rationale'> =>
  previous
    ? { knowledgeVersionId: previous.knowledgeVersionId, usedClaimLineageIds: previous.usedClaimLineageIds, rationale: previous.rationale }
    : { knowledgeVersionId: null, usedClaimLineageIds: [], rationale: '' }

export class ReviewFlow implements PipelineHooks {
  constructor(
    private readonly core: Core,
    private readonly store: FlowStore
  ) {}

  private assertEditable(opp: Opportunity, action: string): void {
    // Rejected and deleted are final: no edit, deferral or second rejection puts an item back in the queue.
    if (opp.state === 'cancelled') throw new ApiError('invalid_state', `Cannot ${action}: this item was rejected or deleted, and that cannot be undone.`)
    if (SEND_LOCKED_STATES.includes(opp.state)) {
      throw new ApiError('invalid_state', `Cannot ${action}: this item is ${opp.state === 'confirmed' ? 'already sent' : opp.state === 'sending' ? 'being sent' : 'waiting for its send result to be resolved'}.`)
    }
  }

  /** The content hash for the latest draft as it stands now (used when approving and by the SendGate). */
  currentHash(opp: Opportunity, draft: Draft): { hash: string; accountId: Id; identity: string | null; destination: string } {
    const channel = this.store.requireChannel(opp.channelId)
    const account = this.core.repos.account(channel.accountId)
    const destination = this.store.resolveDestination(opp, channel)
    return { hash: contentHash(draft, account, destination, channel.platform), accountId: account.id, identity: hashedIdentity(account.identity), destination }
  }

  /**
   * Stores the owner's edit as a new draft and invalidates every approval of the previous content.
   * The AI rationale and fact lineage are carried over, so a later change to those facts still forces re-review. `author` is 'ai' only for a
   * text the AI wrote for the owner to read (a post group's adaptation); the owner's own edit is 'user'. `expectDraftId`: the edit is refused
   * (`conflict`) unless that draft is still the latest.
   */
  async saveDraft(id: Id, input: DraftInput, options: { author?: 'user' | 'ai'; expectDraftId?: Id } = {}): Promise<Opportunity> {
    const opp = this.store.requireOpportunity(id)
    this.assertEditable(opp, 'edit the draft')
    const content = await normalizeDraftInput(input, { productId: opp.productId, media: this.core.services.media! })
    if (opp.kind === 'reply' && !content.text) throw new ApiError('invalid_input', 'A reply needs text.')
    const channel = this.store.requireChannel(opp.channelId)
    const postOnly = opp.kind === 'reply' ? postOnlyProblem(content) : null
    if (postOnly) throw new ApiError('invalid_input', postOnly)
    this.assertChannelTakes(channel, content)

    this.core.db.transaction(() => {
      // Re-read inside the transaction: the state may have changed while attachments were being checked.
      const current = this.store.requireOpportunity(id)
      this.assertEditable(current, 'edit the draft')
      const previous = this.draftToReplace(current, options.expectDraftId)
      const nextContent = inheritPostType(content, previous)
      assertQuickPlatformFits(channel.platform, nextContent)
      this.store.insertDraft(id, nextContent, { ...basisOf(previous), author: options.author ?? 'user' })
      this.settleEdited(current, channel)
    })()
    this.store.notify()
    return this.store.requireOpportunity(id)
  }

  /** Refuses what the channel's platform has no place for. */
  private assertChannelTakes(channel: Channel, content: DraftContent): void {
    assertQuickPlatformFits(channel.platform, content)
    assertTopicFits(channel.platform, content)
    assertVideoAsFits(channel.platform, takesReel(this.core, channel), content)
    assertInstagramMediaFits(channel.platform, takesInstagramMedia(this.core, channel), content)
  }

  /**
   * The draft an edit replaces is the latest one NOW, not the one that was there when the call began; and a caller that wrote its text from
   * a draft it read earlier (the AI's adaptation) says which, so that it never replaces what was written in the meantime.
   */
  private draftToReplace(current: Opportunity, expectDraftId: Id | undefined): Draft | null {
    const previous = this.core.repos.latestDraft(current.id)
    if (expectDraftId !== undefined && previous?.id !== expectDraftId) throw new ApiError('conflict', 'The draft changed while this text was being written.')
    // A draft that is already in review keeps its place; one that is not must not start a second voice.
    if (!SPEAKING_STATES.includes(current.state) && this.store.otherLoginSpeakingFor(current)) throw new ApiError('invalid_state', OTHER_LOGIN_SPEAKS_REASON)
    return previous
  }

  /** After an edit no earlier approval holds; an item that was in review stays there, any other is a draft. */
  private settleEdited(current: Opportunity, channel: Channel): void {
    const hadApproval = this.store.invalidateApprovals(current.id, 'The draft was edited after approval') > 0
    const wasInReview = current.state === 'awaiting_approval' || current.state === 'ready'
    const next = wasInReview ? this.store.reviewState(current, channel) : 'draft'
    this.store.updateOpportunity(current.id, {
      state: next,
      reason: hadApproval ? 'Draft edited; the previous approval no longer applies. Approve again to send.' : ''
    })
  }

  /** The owner approves the latest draft exactly as it is now. */
  async approve(id: Id): Promise<Opportunity> {
    const opp = this.store.requireOpportunity(id)
    assertApprovable(opp)
    const draft = this.core.repos.latestDraft(id)
    if (!draft) throw new ApiError('no_draft', 'There is no draft to approve. Write or prepare one first.')
    if (opp.kind === 'reply' && !draft.text.trim()) throw new ApiError('invalid_input', 'The reply is empty.')
    // The frame chosen as the video's cover is sent too, so it is read again like every file of the post.
    const problem = await attachmentProblem(draft.videoCover ? [...draft.attachments, draft.videoCover.picture] : draft.attachments)
    if (problem) throw new ApiError('invalid_attachment', problem)
    this.assertPostFits(opp, draft)

    this.core.db.transaction(() => this.approveChecked(id, draft.id))()
    this.store.notify()
    return this.store.requireOpportunity(id)
  }

  /** The approval of the draft that was checked. Runs inside a transaction and reads everything again: the files were checked in between. */
  private approveChecked(id: Id, checkedDraftId: Id): void {
    const current = this.store.requireOpportunity(id)
    assertApprovable(current)
    if (this.store.otherLoginSpeakingFor(current)) throw new ApiError('invalid_state', OTHER_LOGIN_SPEAKS_REASON)
    const latest = this.core.repos.latestDraft(id)
    if (!latest || latest.id !== checkedDraftId) throw new ApiError('conflict', 'The draft changed while you were approving. Review it again.')
    this.bindOwnerApproval(current, latest)
    // Approving never publishes by itself. A publication whose planned time is already behind us is not picked
    // up by the scheduler either (it only sends what was approved before its time): the owner presses Send.
    const lateSchedule = current.scheduledAt !== null && Date.parse(current.scheduledAt) <= this.core.clock.now().getTime()
    this.store.updateOpportunity(id, { state: 'ready', reason: lateSchedule ? 'The scheduled time has already passed; press Send to publish it now.' : '' })
  }

  /** Refuses the approval of what the platform cannot show or this application cannot send. */
  private assertPostFits(opp: Opportunity, draft: Draft): void {
    const channel = this.store.requireChannel(opp.channelId)
    // A post written in the post editor, and a quick post, is approved only when its platform can show it and this application can send it (DEC-030, DEC-044).
    if (judgedForFit(draft)) {
      const unfit = sendFitProblems(this.core, draft, channel.platform, sendWays(this.core, undefined, channel))
      if (unfit.length > 0) throw new ApiError('post_does_not_fit', unfit.join(' '))
      return
    }
    // An older draft is judged by its connector, as before; the one thing the render says of it is that a link added to the end of the text
    // (a platform with no link field, DEC-036) took it over the limit, which did not count while the link was a part of its own.
    const overLimit = renderForPlatform(draft, channel.platform).problems
    if (overLimit.length > 0) throw new ApiError('post_does_not_fit', overLimit.join(' '))
    if (opp.kind !== 'standalone') return
    // An older post (a suggestion of the AI, a mix draft) on a channel with no connector is carried by the AI browser or by nothing:
    // what stops that is said now, at the approval, and not as a connector's failure after the press.
    const stopped = noConnectorProblem(sendWays(this.core, undefined, channel))
    if (stopped) throw new ApiError('post_does_not_fit', stopped)
  }

  /** Records the owner's approval of exactly this content, account and destination; one that already says so is kept. */
  private bindOwnerApproval(opp: Opportunity, draft: Draft): void {
    const { hash, accountId, identity, destination } = this.currentHash(opp, draft)
    const existing = this.core.repos.activeApproval(draft.id)
    const reusable = existing && existing.approvedBy === 'user' && existing.contentHash === hash && existing.accountId === accountId && existing.destination === destination
    if (reusable) return
    if (existing) this.store.invalidateApprovals(opp.id, 'Superseded by a new approval')
    this.store.insertApproval({ draftId: draft.id, contentHash: hash, accountId, identity, destination, approvedBy: 'user', ruleId: null })
  }

  /**
   * Approval by an enabled automatic rule (restricted automatic replies). Same binding as a manual approval;
   * the rule id is recorded as the authorization basis. Only the drafting service calls this.
   */
  createAutoApproval(id: Id, draft: Draft, ruleId: string): Approval {
    return this.core.db.transaction(() => {
      const opp = this.store.requireOpportunity(id)
      const { hash, accountId, identity, destination } = this.currentHash(opp, draft)
      this.store.invalidateApprovals(id, 'Superseded by an automatic approval')
      const approval = this.store.insertApproval({ draftId: draft.id, contentHash: hash, accountId, identity, destination, approvedBy: 'auto_rule', ruleId })
      this.store.updateOpportunity(id, { state: 'ready', reason: `Approved automatically by rule ${ruleId}` })
      return approval
    })()
  }

  reject(id: Id, reason?: string): Opportunity {
    const opp = this.store.requireOpportunity(id)
    this.assertEditable(opp, 'reject')
    this.core.db.transaction(() => {
      this.store.invalidateApprovals(id, 'Rejected by the owner')
      this.store.updateOpportunity(id, { state: 'cancelled', reason: reason?.trim() || 'Rejected by the owner' })
    })()
    this.store.notify()
    return this.store.requireOpportunity(id)
  }

  /**
   * Deletes a deleted post for good (owner 2026-11-21: "Can't delete deleted posts"). Only a post of the owner's that was deleted and never went out:
   * a reply that was rejected, or a post a send was started for (it may be on a site, and its record is what says so), stays. Its drafts, approvals
   * and attempts that did not go out go with it; the notes it was written from are free again; a group left with no version goes too.
   */
  purge(id: Id): void {
    const opp = this.store.requireOpportunity(id)
    if (opp.kind !== 'standalone') throw new ApiError('invalid_state', 'Only a post of yours can be deleted for good. A rejected reply stays as the record of it.')
    if (opp.state !== 'cancelled') throw new ApiError('invalid_state', 'Delete the post first: only a deleted post can be deleted for good.')
    const db = this.core.db
    const started = db.prepare("SELECT COUNT(*) AS n FROM send_actions WHERE opportunity_id = ? AND state IN ('sending', 'unknown', 'confirmed')").get(id) as { n: number }
    if (started.n > 0) throw new ApiError('invalid_state', 'A send of this post was started, so the record of it stays.')
    db.transaction(() => {
      const group = db.prepare('SELECT group_id FROM opportunities WHERE id = ?').get(id) as { group_id: string | null } | undefined
      // The attempts that failed first: they hold the draft and the approval, which go with the post.
      db.prepare('DELETE FROM send_actions WHERE opportunity_id = ?').run(id)
      db.prepare('UPDATE product_updates SET used_in_opportunity_id = NULL WHERE used_in_opportunity_id = ?').run(id)
      db.prepare('DELETE FROM opportunities WHERE id = ?').run(id)
      if (group?.group_id) db.prepare('DELETE FROM post_groups WHERE id = ? AND NOT EXISTS (SELECT 1 FROM opportunities WHERE group_id = ?)').run(group.group_id, group.group_id)
    })()
    this.core.log.info('pipeline', 'A deleted post was deleted for good, with its drafts and approvals. Nothing of it had gone out.', opp.channelId)
    this.store.notify()
  }

  defer(id: Id): Opportunity {
    const opp = this.store.requireOpportunity(id)
    this.assertEditable(opp, 'defer')
    this.core.db.transaction(() => {
      // Deferring withdraws readiness: coming back to the item means approving it again.
      this.store.invalidateApprovals(id, 'Deferred by the owner')
      this.store.updateOpportunity(id, { state: 'deferred', reason: 'Deferred by the owner' })
    })()
    this.store.notify()
    return this.store.requireOpportunity(id)
  }

  /**
   * Sends an item back to the owner: approvals are invalidated and it returns to the review queue (or to
   * 'discovered' when there is no draft to review yet). Items already out or in flight are never touched,
   * except by the sending service itself while it settles a failed attempt (`settlingAttempt`).
   */
  returnToReview(id: Id, reason: string, options: { settlingAttempt?: boolean } = {}): void {
    this.core.db.transaction(() => {
      const opp = this.store.requireOpportunity(id)
      if (SEND_LOCKED_STATES.includes(opp.state) && !options.settlingAttempt) return
      const channel = this.store.requireChannel(opp.channelId)
      this.store.invalidateApprovals(id, reason)
      const hasDraft = this.core.repos.latestDraft(id) !== null
      const state: OpportunityState = hasDraft ? this.store.reviewState(opp, channel) : opp.kind === 'reply' ? 'discovered' : 'draft'
      this.store.updateOpportunity(id, { state, reason })
    })()
  }

  /**
   * PipelineHooks: the channel's address changed. An approval covers one destination, so a post approved for the old address is not waited for at
   * the gate: it returns to review now, with words that say why. A reply is approved for its thread's address and keeps its approval. A post the
   * platform already holds for its time was handed over and goes out from there, so its record is left as it is.
   */
  reviewAgainForAddress(channelId: Id, oldAddress: string, reason: string): number {
    const channel = this.store.requireChannel(channelId)
    const rows = this.core.db
      .prepare(
        `SELECT o.id FROM opportunities o
          WHERE o.channel_id = ? AND o.state NOT IN ('sending', 'confirmed', 'unknown_result', 'cancelled')
            AND NOT EXISTS (SELECT 1 FROM platform_schedules p WHERE p.opportunity_id = o.id)
          ORDER BY o.rowid`
      )
      .all(channelId) as { id: string }[]
    const returned = this.core.db.transaction(() => {
      let count = 0
      for (const { id } of rows) {
        const opp = this.store.requireOpportunity(id)
        // A post that is not out names where it goes: the channel's address as it is now. What was sent keeps the address it went to.
        if (opp.kind === 'standalone' && opp.destination === oldAddress) this.store.updateOpportunity(id, { destination: channel.url })
        const draft = this.core.repos.latestDraft(id)
        const approval = draft ? this.core.repos.activeApproval(draft.id) : null
        if (!approval || approval.destination === this.store.resolveDestination(opp, channel)) continue
        this.returnToReview(id, reason)
        count++
      }
      return count
    })()
    if (returned > 0) {
      this.core.log.info('pipeline', `The address of ${channel.target} changed: ${returned} approved post(s) returned to review. Nothing was sent.`, channelId)
      this.store.notify()
    }
    return returned
  }

  /** PipelineHooks: product facts changed, so pending content built on them must be reviewed again. */
  invalidateForChangedFacts(productId: Id, changedLineageIds: Id[]): number {
    if (changedLineageIds.length === 0) return 0
    const changed = new Set(changedLineageIds)
    const affected = this.core.db.transaction(() => {
      let count = 0
      for (const opp of this.store.list({ states: FACT_DEPENDENT, limit: 10_000 })) {
        if (opp.productId !== productId) continue
        // The lineage of what an in-flight draft will cite is not known yet, so every analysis of the product restarts.
        if (opp.state !== 'analyzing') {
          const draft = this.core.repos.latestDraft(opp.id)
          if (!draft || !draft.usedClaimLineageIds.some((lineage) => changed.has(lineage))) continue
        }
        this.returnToReview(opp.id, FACTS_CHANGED_REASON)
        count++
      }
      return count
    })()
    if (affected > 0) {
      this.core.log.info('pipeline', `Product facts changed: ${affected} pending item(s) returned to review`)
      this.store.notify()
    }
    return affected
  }
}

