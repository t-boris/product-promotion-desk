// The SendGate (REQ-004): the single place that decides whether an outgoing action may happen.
//
// It re-checks everything at the moment of sending - approval vs. the CURRENT content, account and
// destination; availability and permissions; the live thread; the account's aggregate limits; and any earlier
// attempt - and only then issues a ticket. Connectors and the browser service refuse write actions without a
// ticket, so neither an AI instruction nor a buggy caller can publish around this gate.

import type { Account, Approval, Capability, Channel, Comment, Discussion, Draft, Id, Opportunity } from '../../shared/types'
import type { Core } from '../core'
import { newId } from '../db/database'
import { TakeoverError, type Connector, type ConnectorContext, type PublishRequest, type RemoteDiscussion, type SendTicket } from '../ports'
import { attachmentProblem } from './attachments'
import { judgedForFit, noConnectorProblem, renderForPlatform } from '../../shared/post-format'
import { scheduledByOwner, sendFitProblems, sendWays } from './send-ways'
import { commentBodyHash, contentHash, hashedIdentity } from './hash'
import { isPostTarget, NEW_POST_NEVER_AUTO_REASON, parentOf, postHash } from './reply-target'
import { autoCategoryOf, autoRuleId } from './modes'
import { PostPlaces } from './post-places'
import { buildPublishRequest, publishCapability } from './request'
import { OTHER_LOGIN_SPEAKS_REASON, type FlowStore } from './store'
import { errorMessage, normalizeIdentity } from './util'
import { CLOUD_WORDS } from '../cloud/words'

/**
 * hold   - not allowed now; nothing changes (limits, pause, account trouble). The item stays where it is.
 * review - the approval no longer applies; the item goes back to the owner.
 * cancel - the reply is pointless now (the owner already replied, the thread is gone or locked).
 */
export type GateEffect = 'hold' | 'review' | 'cancel'

export interface GateBlock {
  allowed: false
  effect: GateEffect
  code: string
  reasons: string[]
  /** The thread as read from the platform, when the block is about a changed comment. */
  thread?: RemoteDiscussion
}

export interface GateGrant {
  allowed: true
  actionId: Id
  ticket: SendTicket
  opportunity: Opportunity
  channel: Channel
  account: Account
  draft: Draft
  approval: Approval
  request: PublishRequest
  contentHash: string
  authorizationBasis: string
}

export type GateDecision = GateGrant | GateBlock

/** What a renewal answers: a fresh ticket for the attempt that is already running, or the reason it is not given. */
export type TicketRenewal = { allowed: true; ticket: SendTicket } | GateBlock

export class SendBlockedError extends Error {
  constructor(readonly block: GateBlock) {
    super(block.reasons.join(' '))
    this.name = 'SendBlockedError'
  }
}

export interface GateRequest {
  opportunityId: Id
  /** Initiated by a rule or the scheduler rather than by an explicit click; automatic sends obey the global pause. */
  automatic: boolean
  /** The post is being handed to its platform to be published at this time (DEC-077): the account's limits are counted at that time, not now. */
  publishAt?: string
}

interface Snapshot {
  opp: Opportunity
  channel: Channel
  account: Account
  draft: Draft | null
  comment: Comment | null
  /** The post a reply to a new post answers (DEC-039); null for any other opportunity. */
  post: Discussion | null
}

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

const block = (effect: GateEffect, code: string, ...reasons: string[]): GateBlock => ({ allowed: false, effect, code, reasons })
/** The block of a computer that does not hold the work (the cloud copy's one active computer). */
export const NOT_ACTIVE_COMPUTER_CODE = 'not_active_computer'

const FINDING_NEEDS_AI_BROWSER_CODE = 'no_ai_browser'
/** Why a capability that cannot be used stops a send, in words: which ability, what state, and what the channel's own record says about it. */
export const capabilityBlockReason = (capability: Pick<Capability, 'key' | 'status' | 'detail'>): string =>
  `${capability.key.replace('_', ' ')} is ${capability.status.replace('_', ' ')} on this channel${capability.detail ? `: ${capability.detail}` : '.'}`
const FINDING_NEEDS_AI_BROWSER_REASON = 'This comment is put under the post by the AI in the account\'s browser, and that is not available now: choose an AI engine that can work the browser in Settings.'

export class SendGate {
  constructor(
    private readonly core: Core,
    private readonly store: FlowStore
  ) {}

  async authorize(req: GateRequest): Promise<GateDecision> {
    // One active computer (the cloud copy): nothing is sent from a computer that does not hold the work, nor while it hands the work over.
    if (!this.core.acceptsNewWork()) return block('hold', NOT_ACTIVE_COMPUTER_CODE, this.core.isActiveComputer() ? CLOUD_WORDS.handingOver : CLOUD_WORDS.notActive)
    const first = this.load(req.opportunityId)

    let pair: { connector: Connector; ctx: ConnectorContext }
    try {
      pair = this.core.connectorContext(first.channel.id)
    } catch (error) {
      return block('hold', 'connector_missing', errorMessage(error))
    }
    const { connector, ctx } = pair

    // Cheap local checks first, so the network is not touched for an item that cannot be sent anyway.
    const early = this.checkApproval(first, req) ?? this.checkSingleLogin(first) ?? this.checkAvailability(first, req, ctx) ?? this.checkOpenAction(first)
    if (early) return early

    // (c) content on disk and the live thread.
    const draft = first.draft as Draft
    // The frame chosen as the video's cover is sent too, so it is read again like every file of the post.
    const attachments = await attachmentProblem(draft.videoCover ? [...draft.attachments, draft.videoCover.picture] : draft.attachments)
    if (attachments) return block('review', 'attachment_changed', attachments)
    // The same fit check the approval made, asked again at the send: what a platform can show and what this application can send are decided
    // in code, and the code may have changed since the approval (a rule of the platform, a way of publishing the application no longer has).
    const platform = first.channel.platform
    const approvedBy = this.core.repos.activeApproval(draft.id)?.approvedBy ?? 'user'
    const ways = sendWays(this.core, { automatic: req.automatic ?? false, approvedBy, scheduled: scheduledByOwner(first.opp) }, first.channel)
    // The owner's own answer from a post of the Feed is put there by the AI in the account's browser and by nothing else: a connector would send it without
    // having read the page it answers.
    if (first.opp.findingId !== null && !ways.aiBrowser) return block('hold', FINDING_NEEDS_AI_BROWSER_CODE, FINDING_NEEDS_AI_BROWSER_REASON)
    if (judgedForFit(draft)) {
      const unfit = sendFitProblems(this.core, draft, platform, ways)
      if (unfit.length > 0) return block('review', 'post_does_not_fit', ...unfit)
    } else {
      // An older draft is judged by its connector, as before; but a channel with no connector has no other way than the AI browser, and why that
      // cannot carry this send (the engine, a send nobody presses) is told here, not as the connector's "no site profile". And a link added to the
      // end of the text (a platform with no link field, DEC-036) may have taken it over the limit, which the approval said as well.
      const overLimit = renderForPlatform(draft, platform).problems
      if (overLimit.length > 0) return block('review', 'post_does_not_fit', ...overLimit)
      const stopped = noConnectorProblem(ways)
      if (stopped) return block('review', 'post_does_not_fit', stopped)
    }
    // The owner's own answer from a post of the Feed is to a page the application cannot read (that is what made the post a Feed post): there is no thread to
    // ask the platform for. Everything else that stands between the owner and the send is checked as for any reply.
    if (first.opp.kind === 'reply' && first.opp.findingId === null) {
      const thread = await this.checkThread(first, ctx, connector)
      if (thread) return thread
    }

    // The owner may have edited or withdrawn the item while the thread was being read: decide on fresh state.
    const now = this.load(req.opportunityId)
    const late = this.checkApproval(now, req) ?? this.checkSingleLogin(now) ?? this.checkAvailability(now, req, ctx) ?? this.checkLimits(now, undefined, req.publishAt) ?? this.checkOpenAction(now)
    if (late) return late

    const { opp, channel, account } = now
    const draftNow = now.draft as Draft
    const approval = this.core.repos.activeApproval(draftNow.id) as Approval
    const destination = this.store.resolveDestination(opp, channel)
    const hash = contentHash(draftNow, account, destination, channel.platform)
    const actionId = newId()
    const ticket = this.core.tickets.issue({ actionId, contentHash: hash, accountId: account.id, destination })
    return {
      allowed: true,
      actionId,
      ticket,
      opportunity: opp,
      channel,
      account,
      draft: draftNow,
      approval,
      // The place is read now, at the send, from the channel, the product and Settings (DEC-002): never from the approval, and never a part of the hash.
      request: { ...buildPublishRequest(opp, draftNow, parentOf(now), destination, channel.platform), location: new PostPlaces(this.core).forSend(channel, opp.kind === 'standalone' ? 'post' : 'reply') },
      contentHash: hash,
      authorizationBasis: approval.approvedBy === 'user' ? `user approval ${approval.id}` : `auto rule ${approval.ruleId}`
    }
  }

  /**
   * A fresh single-use ticket for the attempt that is ALREADY running (B1: the AI browser mission). The 3-minute ticket of `authorize`
   * does not last a mission that opens a browser, composes and waits for the owner's CAPTCHA, and a longer-lived one would outlive the
   * owner's withdrawal of the approval. So the mission asks again at the moment it is about to submit, and this re-checks what can change
   * without leaving the page: the attempt is still this one and still open, the approval is still the very one the attempt was reserved
   * with and still matches the content, account and destination, the single-login rule, the account and channel, the
   * owner's hold on the browser and the account's limits (without counting this attempt against itself). The live thread is not read
   * again: that navigates away from the form the mission has filled. Fails closed on anything it cannot confirm.
   */
  renewTicket(grant: GateGrant, automatic: boolean): TicketRenewal {
    // The attempt in progress may finish during a hand-over (the hand-over waits for it), but not after another computer took the work.
    if (!this.core.isActiveComputer()) return block('hold', NOT_ACTIVE_COMPUTER_CODE, CLOUD_WORDS.notActive)
    const oppId = grant.opportunity.id
    const open = this.store.openAction(oppId)
    if (!open || open.id !== grant.actionId || open.state !== 'sending') {
      return block('hold', 'attempt_gone', 'This send is no longer the attempt in progress, so no further authorization is given.')
    }
    let pair: { connector: Connector; ctx: ConnectorContext }
    try {
      pair = this.core.connectorContext(grant.channel.id)
    } catch (error) {
      return block('hold', 'connector_missing', errorMessage(error))
    }
    const req = { opportunityId: oppId, automatic }
    const now = this.load(oppId)
    const problem = this.checkApproval(now, req) ?? this.checkSingleLogin(now) ?? this.checkAvailability(now, req, pair.ctx) ?? this.checkLimits(now, grant.actionId)
    if (problem) return problem

    const { opp, channel, account } = now
    const draft = now.draft as Draft
    const approval = this.core.repos.activeApproval(draft.id)
    const destination = this.store.resolveDestination(opp, channel)
    const hash = contentHash(draft, account, destination, channel.platform)
    // The approval, the draft and every bound value must be exactly the ones this attempt was authorized with.
    if (!approval || approval.id !== grant.approval.id || draft.id !== grant.draft.id || hash !== grant.contentHash || account.id !== grant.account.id || destination !== grant.request.destination) {
      return block('review', 'approval_stale', 'The approval, the content, the account or the destination is no longer the one this send was authorized for.')
    }
    return { allowed: true, ticket: this.core.tickets.issue({ actionId: grant.actionId, contentHash: hash, accountId: account.id, destination }) }
  }

  private load(opportunityId: Id): Snapshot {
    const opp = this.store.requireOpportunity(opportunityId)
    const channel = this.store.requireChannel(opp.channelId)
    return {
      opp,
      channel,
      account: this.core.repos.account(channel.accountId),
      draft: this.core.repos.latestDraft(opp.id),
      comment: opp.commentId ? this.store.comment(opp.commentId) : null,
      post: this.store.postOf(opp)
    }
  }

  // ───────────── (a) approval vs. current content ─────────────

  private checkApproval(s: Snapshot, req: GateRequest): GateBlock | null {
    const { opp, channel, account, draft } = s
    // Only approved items are sent. Items already out or in flight fall through to the attempt check (e).
    if (!['ready', 'sending', 'unknown_result', 'confirmed'].includes(opp.state)) {
      return block('hold', 'not_ready', `This item is "${opp.state.replace('_', ' ')}" and cannot be sent. Only approved items can be sent.`)
    }
    if (!draft) return block('hold', 'no_draft', 'There is no draft to send.')
    if (isPostTarget(opp)) {
      if (!s.post) return block('cancel', 'post_gone', 'The post this reply answers is no longer stored.')
    } else if (opp.kind === 'reply' && !s.comment) return block('cancel', 'comment_gone', 'The comment this reply answers is no longer stored.')

    const approval = this.core.repos.activeApproval(draft.id)
    if (!approval) {
      return block(opp.state === 'ready' ? 'review' : 'hold', 'not_approved', 'The current draft has no valid approval. Approve it before sending.')
    }

    // The approval covers the exact content, account and destination; recompute all of it from the current records.
    const destination = this.store.resolveDestination(opp, channel)
    const hash = contentHash(draft, account, destination, channel.platform)
    if (approval.contentHash !== hash || approval.accountId !== account.id || approval.destination !== destination) {
      // Say WHY when the only difference is who is signed in: the owner approved a reply for another login.
      const approvedIdentity = this.store.approvalIdentity(approval.id)
      const sameAsApproved = approval.accountId === account.id && approval.destination === destination && approval.contentHash === contentHash(draft, { id: account.id, identity: approvedIdentity }, destination, channel.platform)
      if (sameAsApproved && hashedIdentity(approvedIdentity) !== hashedIdentity(account.identity)) {
        return block('review', 'identity_changed', 'Approval no longer applies: the signed-in identity changed; approve again.')
      }
      return block('review', 'approval_stale', 'The text, attachments, account or destination changed after approval. Review and approve again.')
    }

    if (approval.approvedBy === 'auto_rule') {
      // Automatic replies are disabled for research threads (REQ-021).
      const discussion = opp.discussionId ? this.store.discussion(opp.discussionId) : null
      // The same holds for a thread a research search keeps as a buyer story: other people's text there is not stored.
      const research = this.core.services.researchEvidence
      if (discussion && (research?.isLinkedThread(channel.id, discussion.externalId) || research?.guardsThread(channel.id, discussion.externalId))) {
        return block('review', 'auto_rule_refused', 'Automatic replies are disabled for research threads.')
      }
      // Whatever approved it, a reply to a new post is the owner's to send (DEC-039): an automatic approval of one is never honoured.
      if (opp.source === 'new_post') return block('review', 'auto_rule_refused', NEW_POST_NEVER_AUTO_REASON)
      if (opp.kind === 'standalone') return block('review', 'auto_rule_refused', 'Standalone publications always need your own approval; automatic approval is not allowed.')
      if (channel.mode !== 'auto') return block('review', 'auto_rule_refused', 'This channel is not in automatic mode, so an automatic approval is not valid.')
      const auto = autoCategoryOf(opp.category)
      if (!auto || approval.ruleId !== autoRuleId(auto) || !channel.settings.autoCategories.includes(auto)) {
        return block('review', 'auto_rule_refused', 'The automatic rule no longer allows this category of reply on this channel.')
      }
      const reply = channel.capabilities.find((c) => c.key === 'publish_reply')
      if (reply?.status !== 'verified') {
        return block('review', 'auto_rule_refused', 'Automatic replies need the reply capability to be verified by an approved manual reply first.')
      }
    } else if (req.automatic && opp.kind === 'reply' && !scheduledByOwner(opp)) {
      // A reply is only ever sent without a click when an enabled rule approved it, or when the owner put their own answer from the Feed on a schedule:
      // that is their press made ahead of time, on exactly this text (DEC-049).
      return block('hold', 'not_automatic', 'This reply was approved by you, so it is sent only when you press Send.')
    }
    return null
  }

  // ───────────── one login speaks per discussion (DEC-010) ─────────────

  /**
   * At most one login of a product speaks in a discussion. This is decided from the records at the moment of
   * sending, so an approval given earlier (or automatically) cannot carry a second login into a discussion that
   * another login has meanwhile taken. It is not switchable. The approval is withdrawn: after the other login's
   * item is rejected or deferred, this one is approved again.
   */
  private checkSingleLogin(s: Snapshot): GateBlock | null {
    const other = this.store.otherLoginSpeakingFor(s.opp)
    return other ? block('review', 'other_login_speaks', OTHER_LOGIN_SPEAKS_REASON) : null
  }

  // ───────────── (b) availability and permissions ─────────────

  private checkAvailability(s: Snapshot, req: GateRequest, ctx: ConnectorContext): GateBlock | null {
    const { opp, channel, account } = s
    const reasons: string[] = []
    if (account.status !== 'ready') reasons.push(`Account "${account.label}" is not available (${account.status.replace('_', ' ')}).`)
    if (channel.status === 'paused') reasons.push('The channel is paused.')
    if (channel.status === 'setup') reasons.push('The channel has not been activated yet.')
    const capability = channel.capabilities.find((c) => c.key === publishCapability(opp))
    // A channel the application does not read says "unavailable" about replying: no connector can reply there. The AI browser can, and it is the owner's press that asks for it.
    const unreachable = capability?.status === 'unavailable' && opp.findingId !== null
    if (capability && !unreachable && (capability.status === 'unavailable' || capability.status === 'restricted' || capability.status === 'needs_user')) {
      reasons.push(capabilityBlockReason(capability))
    }
    if (req.automatic && this.core.settings.getRaw('automation.paused', false)) {
      reasons.push('Automation is paused, so automatic sends are suspended. Sending manually is still possible.')
    }
    if (ctx.session.control().holder === 'user') {
      reasons.push('The account browser is under your control. Hand it back so the application can send.')
    }
    return reasons.length > 0 ? block('hold', 'unavailable', ...reasons) : null
  }

  // ───────────── (c) the live thread ─────────────

  private async checkThread(s: Snapshot, ctx: ConnectorContext, connector: Connector): Promise<GateBlock | null> {
    // A reply to a new post answers the post itself: its parent is the post, and it is the post (not a comment) whose change matters.
    const post = isPostTarget(s.opp) ? s.post : null
    const comment = post ? null : (s.comment as Comment)
    const discussion = post ?? this.core.repos.discussion((comment as Comment).discussionId)
    const parentExternalId = post ? post.externalId : (comment as Comment).externalId

    let remote: RemoteDiscussion | null
    try {
      remote = await connector.fetchThread(ctx, discussion.externalId)
    } catch (error) {
      if (error instanceof TakeoverError) return block('hold', 'unavailable', 'The account browser is under your control. Hand it back so the application can send.')
      // If the thread cannot be read, its state cannot be verified, so nothing is sent.
      return block('hold', 'thread_unreadable', `The current thread could not be read, so the reply was not sent: ${errorMessage(error)}`)
    }
    if (!remote) return block('cancel', 'thread_unavailable', 'The discussion is no longer available on the platform.')
    if (remote.locked === true || remote.archived === true) {
      return block('cancel', 'thread_locked', `The discussion is ${remote.locked ? 'locked' : 'archived'}; new replies are not possible.`)
    }

    const target = comment ? remote.comments.find((c) => c.externalId === comment.externalId) : null

    // A reply by this account under the comment - including one the owner typed by hand - means the job is done.
    // Evidence of a reply is conclusive even in a partial snapshot; only the ABSENCE of one is not.
    const identity = normalizeIdentity(s.account.identity)
    const remoteReply = identity !== '' && remote.comments.some((c) => c.parentExternalId === parentExternalId && normalizeIdentity(c.author) === identity)
    if (remoteReply || this.store.ownReplyUnder(s.channel.id, parentExternalId)) {
      return block('cancel', 'already_replied', `You already replied to this ${post ? 'post' : 'comment'} (found under it on the platform), so the application did not send another reply.`)
    }

    // The connector could not read the whole thread (collapsed "load more" parts): "no reply found" proves nothing.
    if (remote.incomplete === true) {
      return block('hold', 'thread_incomplete', 'The thread is too large to check for an existing reply, so the reply was not sent. Check the thread yourself and send it manually if no reply exists.')
    }
    if (post) {
      // The post as it is now, against the post the draft was prepared from.
      if (postHash(remote) !== postHash(post)) {
        return { ...block('review', 'post_changed', 'The post changed after the draft was prepared. Review the reply against the new text.'), thread: remote }
      }
      return null
    }
    if (!target) return block('cancel', 'comment_gone', 'The comment you are replying to was removed from the discussion.')

    if (commentBodyHash(target.body) !== (comment as Comment).contentHash) {
      return { ...block('review', 'comment_changed', 'The comment changed after the draft was prepared. Review the reply against the new text.'), thread: remote }
    }
    return null
  }

  // ───────────── (d) limits, aggregated per account ─────────────

  /**
   * A channel's perHour/perDay is the budget of the ACCOUNT it posts with, not of the channel alone: this
   * channel's limit is compared with the number of sends made by the account across ALL its channels. Channels
   * that share an account therefore share one budget, and each channel's own limit is the ceiling it is
   * measured against. That keeps one real login within the platform's tolerance.
   */
  private checkLimits(s: Snapshot, exceptActionId?: Id, at?: string): GateBlock | null {
    const { channel, account } = s
    // A post handed to its platform goes out at its own time: the window is counted back from then, with what the platform already holds for it.
    const now = at ? Date.parse(at) : this.core.clock.now().getTime()
    const { perHour, perDay } = channel.settings.limits
    const windows = [
      { label: 'hourly', code: 'limit_hour', ms: HOUR_MS, max: perHour },
      { label: 'daily', code: 'limit_day', ms: DAY_MS, max: perDay }
    ]
    for (const w of windows) {
      const since = new Date(now - w.ms).toISOString()
      const sent = this.store.countActions(account.id, since, exceptActionId)
      const oldest = sent.oldest
      const count = sent.count + this.store.countKept(account.id, since, new Date(now).toISOString(), s.opp.id)
      if (count >= w.max) {
        // All of the account's channels share one allowance: count what was sent anywhere with this account.
        const next = oldest ? new Date(new Date(oldest).getTime() + w.ms).toISOString() : null
        return block(
          'hold',
          w.code,
          `The ${w.label} limit of ${w.max} is reached for account "${account.label}" (${count} send(s) across all its channels).${next ? ` Try again after ${next}.` : ''}`
        )
      }
    }
    return null
  }

  // ───────────── (e) earlier attempts ─────────────

  private checkOpenAction(s: Snapshot): GateBlock | null {
    const open = this.store.openAction(s.opp.id)
    if (!open) return null
    if (open.state === 'confirmed') return block('hold', 'already_sent', 'This item was already sent.')
    if (open.state === 'unknown') {
      return block('hold', 'unknown_pending', 'An earlier attempt has an unknown result. It must be reconciled with the platform before anything can be sent again.')
    }
    return block('hold', 'in_flight', 'A send for this item is already in progress.')
  }
}
