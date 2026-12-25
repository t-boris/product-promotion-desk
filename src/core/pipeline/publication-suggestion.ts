// A post about the product that the AI proposes from the approved knowledge and the channel. The owner edits and approves it.

import { ApiError } from '../../shared/api'
import type { Channel, Id, Opportunity, Product } from '../../shared/types'
import type { Core } from '../core'
import type { AiTask } from '../ports'
import { wordsForPrompt } from './audience-words'
import { loadKnowledge, postChannelView, roleView, type ClaimView, type Knowledge, type RoleView } from './context'
import { isHttpUrl } from './draft-input'
import { buildPublicationPrompt, parsePublicationProposal, PUBLICATION_LABEL, PUBLICATION_SYSTEM, type PublicationProposal } from './draft-prompt'
import { approvedPositioning } from './positioning'
import { AI_TIMEOUT_MS, askForPost, originPrefix, previousPosts, refuseUnsafe, saveProposedPost, type ProposalDesk } from './publication-ai'
import { allowedHostsFor, checkDraftSafety } from './safety'
import { activeStrategyBrief } from './strategy'
import { themeInForce } from './themes'
import { directionInForce } from './weekly-review'

/** What the post is written from. */
interface SuggestionBasis {
  channel: Channel
  product: Product
  knowledge: Knowledge
  role: RoleView | null
  previousPosts: string[]
  recentTitles: string[]
  focus: string | undefined
}

export async function suggestPost(desk: ProposalDesk, channelId: Id, options: { focus?: string; origin?: string }): Promise<Opportunity> {
  const { core, store } = desk
  const channel = store.requireChannel(channelId)
  const product = core.repos.product(channel.productId)
  const knowledge = loadKnowledge(core, channel.productId)
  const role = roleView(core.repos.account(channel.accountId))
  if (knowledge.approved.length === 0) {
    throw new ApiError('no_knowledge', 'There is no approved product knowledge yet. Approve claims in the product passport first.')
  }
  const basis: SuggestionBasis = { channel, product, knowledge, role, previousPosts: previousPosts(core, channelId), recentTitles: recentTitles(core, channelId), focus: options.focus }

  const proposal = await askForPost(core, {
    task: () => suggestionTask(core, basis),
    parse: parsePublicationProposal,
    unavailable: (why) => `The AI could not prepare a suggestion: ${why} You can write the publication yourself.`,
    unusable: (why) => `The AI returned an unusable suggestion (${why}). Try again or write it yourself.`
  })
  if (proposal.link && !isHttpUrl(proposal.link)) throw new ApiError('ai_invalid', 'The AI suggested a link that is not a valid address.')
  const usedClaims = checkSuggestion(proposal, product, knowledge)

  return saveProposedPost(desk, {
    channel,
    reason: `${originPrefix(options.origin)}Suggested topic: ${proposal.topic}`,
    content: proposal,
    rationale: proposal.rationale,
    role,
    knowledgeVersionId: knowledge.versionId,
    usedClaimLineageIds: [...new Set(usedClaims.map((c) => c.lineageId))]
  })
}

const recentTitles = (core: Core, channelId: Id): string[] =>
  (core.db.prepare('SELECT title FROM discussions WHERE channel_id = ? ORDER BY last_seen_at DESC LIMIT 10').all(channelId) as { title: string }[]).map((d) => d.title)

function suggestionTask(core: Core, { channel, product, knowledge, role, previousPosts, recentTitles, focus }: SuggestionBasis): AiTask {
  return {
    label: PUBLICATION_LABEL,
    system: PUBLICATION_SYSTEM,
    prompt: buildPublicationPrompt({
      channel: postChannelView(channel),
      product: { name: product.name, website: product.websiteUrl, description: product.description },
      role,
      approved: knowledge.approved,
      prohibited: knowledge.prohibited,
      previousPosts,
      recentTitles,
      focus,
      direction: directionInForce(core, channel.productId),
      theme: themeInForce(core, channel.productId),
      positioning: approvedPositioning(core, channel.productId),
      audienceWords: wordsForPrompt(core, channel.productId),
      strategy: activeStrategyBrief(core, channel.productId)
    }),
    timeoutMs: AI_TIMEOUT_MS
  }
}

/** Refuses an unsafe suggestion; returns the approved facts it rests on. */
function checkSuggestion(proposal: PublicationProposal, product: Product, knowledge: Knowledge): ClaimView[] {
  const report = checkDraftSafety({
    title: proposal.title,
    text: proposal.text,
    link: proposal.link,
    usedClaimIds: proposal.usedClaimIds,
    approved: knowledge.approved,
    prohibited: knowledge.prohibited,
    allowedHosts: allowedHostsFor(product.websiteUrl, knowledge.approved)
  })
  const violations = [...report.violations]
  if (report.usedClaims.length === 0) violations.push('a publication about the product must cite at least one approved claim')
  refuseUnsafe('The suggestion', violations)
  return report.usedClaims
}
