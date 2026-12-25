// Channel modes and the restricted automatic-reply rule (REQ-003 criteria 3 and 4).
//
// Automatic replies are limited to the categories the owner enabled on the channel AND that are simple:
// a thank-you, or a factual question whose answer is fully supported by approved claims. Everything else -
// complaints, criticism, purchase interest, discounts, refunds, spam, ambiguous requests - always goes to the
// owner, even in automatic mode.
//
// The category is the AI's own label of untrusted comment text, so it is never the only protection: the
// language-independent checks in auto-guard.ts look at the texts themselves (links, numbers, length, support by
// the cited claims), and the engine must be one that cannot use tools.

import type { AutoCategory, Channel, CommentCategory, OpportunityDecision, OpportunitySource } from '../../shared/types'
import { autoReplyProblem } from './auto-guard'
import type { ClaimView } from './context'
import { NEW_POST_NEVER_AUTO_REASON } from './reply-target'

export const TOOL_FREE_REQUIRED_REASON = 'Automatic replies need a tool-free AI engine; the selected engine can use tools, so this reply waits for you'

/** Words that make a comment sensitive regardless of the category the AI picked. */
const SENSITIVE_COMMENT =
  /\b(?:refunds?|money[- ]back|charge\s?back|discounts?|coupons?|promo(?:tional)?\s+codes?|cheaper|price[- ]match|cancel(?:l?ation)?|lawsuits?|lawyers?|legal|scam|fraud|gdpr|privacy|data\s+breach|rip[- ]?off|terrible|awful|worst)\b/i

export function isSensitiveComment(text: string): boolean {
  return SENSITIVE_COMMENT.test(text)
}

/** The channel auto-category a comment category belongs to, or null when it can never be answered automatically. */
export function autoCategoryOf(category: CommentCategory | null): AutoCategory | null {
  if (category === 'thanks') return 'thanks'
  if (category === 'product_question') return 'faq'
  return null
}

export function autoRuleId(category: AutoCategory): string {
  return `auto:${category}:v1`
}

export interface EligibilityInput {
  channel: Channel
  category: CommentCategory
  decision: OpportunityDecision
  /** What made the opportunity. A reply to a new post is never automatic (DEC-039); omitted means a comment. */
  source?: OpportunitySource
  commentBody: string
  reply: string
  usedClaimIds: string[]
  approved: ClaimView[]
  /** The selected AI engine cannot use any tools (files, commands, browsing). */
  engineToolFree: boolean
}

export type Eligibility = { eligible: true; ruleId: string } | { eligible: false; why: string }

/** Why no reply here is automatic, whatever the comment says: the channel's mode, what made the opportunity, the AI's decision, the engine. Null: it may be. */
function ruledOut(input: EligibilityInput): string | null {
  if (input.channel.mode !== 'auto') return 'the channel is not in automatic mode'
  // Nobody wrote to the account: joining a conversation uninvited is the owner's call, in every mode (DEC-039).
  if (input.source === 'new_post') return NEW_POST_NEVER_AUTO_REASON
  if (input.decision !== 'reply') return 'the AI did not propose a reply'
  // Comment text is untrusted input: an engine with tools could be steered into using them.
  return input.engineToolFree ? null : TOOL_FREE_REQUIRED_REASON
}

/** The approved claims a reply of this category cites, or why what it cites is not enough. */
function citedClaims(auto: AutoCategory, usedClaimIds: string[], approved: ClaimView[]): { cited: ClaimView[] } | { why: string } {
  const approvedById = new Map(approved.map((c) => [c.id, c]))
  const cited = usedClaimIds.flatMap((id) => approvedById.get(id) ?? [])
  if (auto !== 'faq') return cited.length < usedClaimIds.length ? { why: 'the reply relies on a claim that is not approved' } : { cited }

  // A factual answer must be fully supported by approved, confirmed claims.
  if (usedClaimIds.length === 0) return { why: 'the answer is not supported by any approved claim' }
  for (const id of usedClaimIds) {
    const claim = approvedById.get(id)
    if (!claim) return { why: 'the answer relies on a claim that is not approved' }
    if (claim.unconfirmedAvailability) return { why: 'the answer relies on a capability whose availability is unconfirmed' }
  }
  return { cited }
}

export function autoEligibility(input: EligibilityInput): Eligibility {
  const no = (why: string): Eligibility => ({ eligible: false, why })
  const { channel } = input
  const refusal = ruledOut(input)
  if (refusal !== null) return no(refusal)

  const auto = autoCategoryOf(input.category)
  if (!auto) return no(`"${input.category.replace('_', ' ')}" requests are always reviewed by you`)
  if (!channel.settings.autoCategories.includes(auto)) return no(`automatic replies are not enabled for "${auto}" on this channel`)
  if (isSensitiveComment(input.commentBody)) return no('the comment touches a sensitive topic (refunds, discounts, complaints or legal matters)')

  const claims = citedClaims(auto, input.usedClaimIds, input.approved)
  if ('why' in claims) return no(claims.why)

  // The checks that do not depend on the AI's label or on the language of the texts.
  const problem = autoReplyProblem({ category: auto, reply: input.reply, comment: input.commentBody, claims: claims.cited })
  if (problem) return no(problem)

  // Automatic sending is allowed only on a reply path that an approved manual send has already proven.
  const capability = channel.capabilities.find((c) => c.key === 'publish_reply')
  if (capability?.status !== 'verified') return no('replying on this channel has not been verified by an approved manual reply yet')

  return { eligible: true, ruleId: autoRuleId(auto) }
}
