// The AI's proposal for one reply: how it is asked for, and how it is judged before anything is saved (draft preparation, drafting.ts).

import type { Channel, OpportunityState } from '../../shared/types'
import type { Core } from '../core'
import { AiError } from '../ports'
import type { Knowledge, ReplyContext } from './context'
import { buildReplyPrompt, parseReplyProposal, REPLY_LABEL, REPLY_SYSTEM, type ReplyProposal } from './draft-prompt'
import { TOOL_FREE_REQUIRED_REASON, type Eligibility } from './modes'
import { NEW_POST_NEVER_AUTO_REASON } from './reply-target'
import { allowedHostsFor, checkDraftSafety, type SafetyReport } from './safety'
import { errorMessage } from './util'

const AI_TIMEOUT_MS = 180_000

/** Why a reply in a research thread waits for the owner. Shown as written. */
export const RESEARCH_THREAD_NEVER_AUTO_REASON = 'Automatic replies are disabled for research threads.'

/** What the AI proposed, with whether the engine that wrote it had no tools; or why there is no proposal, in words for the owner. */
export type ReplyAnswer = { proposal: ReplyProposal; engineToolFree: boolean } | { unavailable: string }

export async function askForReply(core: Core, ctx: ReplyContext): Promise<ReplyAnswer> {
  let raw: string
  let engineToolFree: boolean
  try {
    const engine = core.engines.require()
    engineToolFree = engine.toolFree
    raw = await engine.run({ label: REPLY_LABEL, system: REPLY_SYSTEM, prompt: buildReplyPrompt(ctx), timeoutMs: AI_TIMEOUT_MS })
  } catch (error) {
    const why = error instanceof AiError ? `${error.kind}: ${error.message}` : errorMessage(error)
    return { unavailable: `AI drafting is not available (${why}). Write the reply yourself or try again later.` }
  }
  try {
    return { proposal: parseReplyProposal(raw), engineToolFree }
  } catch (error) {
    return { unavailable: `The AI returned an unusable answer (${errorMessage(error)}). Write the reply yourself or try again.` }
  }
}

/** The knowledge the AI worked from is no longer current: another version, or a cited claim edited or withdrawn. */
export function knowledgeChanged(before: Knowledge, now: Knowledge, citedIds: string[]): boolean {
  if (before.versionId !== now.versionId) return true
  const current = new Map(now.approved.map((c) => [c.id, c]))
  return citedIds.some((id) => {
    const then = before.approved.find((c) => c.id === id)
    if (!then) return false // an unknown id is the safety checks' business
    const claim = current.get(id)
    return !claim || claim.text !== then.text || claim.lineageId !== then.lineageId
  })
}

/** What the safety checks say about a proposed reply: the claims it rests on, and everything that forbids saving it. */
export function checkReply(ctx: ReplyContext, proposal: ReplyProposal): Pick<SafetyReport, 'usedClaims' | 'violations'> {
  const { knowledge } = ctx
  const { usedClaims, violations } = checkDraftSafety({
    text: proposal.reply,
    usedClaimIds: proposal.usedClaimIds,
    approved: knowledge.approved,
    prohibited: knowledge.prohibited,
    allowedHosts: allowedHostsFor(ctx.product.website, knowledge.approved)
  })
  const aboutProduct = proposal.category === 'product_question' || proposal.category === 'purchase_interest'
  if (!aboutProduct || usedClaims.length > 0) return { usedClaims, violations }
  return { usedClaims, violations: [...violations, 'an answer about the product must cite at least one approved claim'] }
}

/**
 * Where a prepared reply goes. Safe defaults: a draft in 'draft' mode stays a draft (and in 'observe' mode, where only the owner can ask for one);
 * everything else waits for approval.
 */
export function preparedState(mode: Channel['mode'], explicit: boolean): OpportunityState {
  if (mode === 'draft' || (explicit && mode === 'observe')) return 'draft'
  return 'awaiting_approval'
}

/** Reasons that are whole sentences of their own. */
const VERBATIM_REASONS = [TOOL_FREE_REQUIRED_REASON, NEW_POST_NEVER_AUTO_REASON, RESEARCH_THREAD_NEVER_AUTO_REASON]

/** Why a reply was not sent automatically, as the owner reads it; '' when nothing has to be said (null: automatic sending was not in question). */
export function waitingReason(eligibility: Eligibility | null): string {
  if (!eligibility || eligibility.eligible) return ''
  if (VERBATIM_REASONS.includes(eligibility.why)) return eligibility.why
  return `Waiting for your approval, not sent automatically: ${eligibility.why}.`
}
