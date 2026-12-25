// A personal post for an individual human profile, which says nothing about the product: it keeps the profile alive between the posts that do.

import type { Id, Opportunity, Product } from '../../shared/types'
import { holdsCredential } from '../assist/kit'
import type { Core } from '../core'
import { loadKnowledge, postChannelView, roleView, type Knowledge } from './context'
import { buildPersonalPostPrompt, parsePersonalPostProposal, PERSONAL_POST_LABEL, PERSONAL_POST_SYSTEM, type PersonalPostInputs, type PersonalPostProposal } from './draft-prompt'
import { AI_TIMEOUT_MS, askForPost, originPrefix, previousPosts, refuseUnsafe, saveProposedPost, type ProposalDesk } from './publication-ai'
import { checkDraftSafety, hostOf, linksIn } from './safety'

export async function suggestPersonalPost(desk: ProposalDesk, channelId: Id, options: { origin?: string }): Promise<Opportunity> {
  const { core, store } = desk
  const channel = store.requireChannel(channelId)
  const product = core.repos.product(channel.productId)
  const account = core.repos.account(channel.accountId)
  const knowledge = loadKnowledge(core, channel.productId)
  const role = roleView(account)
  const persona = account.profileId ? personaOf(core, account.profileId) : null

  const inputs = (): PersonalPostInputs => ({
    channel: postChannelView(channel),
    avoidProduct: { name: product.name, website: product.websiteUrl },
    role,
    persona,
    prohibited: knowledge.prohibited,
    previousPosts: previousPosts(core, channelId),
    today: core.clock.now().toISOString().slice(0, 10)
  })
  const proposal = await askForPost(core, {
    task: () => ({ label: PERSONAL_POST_LABEL, system: PERSONAL_POST_SYSTEM, prompt: buildPersonalPostPrompt(inputs()), timeoutMs: AI_TIMEOUT_MS }),
    parse: parsePersonalPostProposal,
    unavailable: (why) => `The AI could not prepare a personal post: ${why} You can write one yourself.`,
    unusable: (why) => `The AI returned an unusable personal post (${why}). Try again or write one yourself.`
  })
  refuseUnsafe('The personal post', personalViolations(proposal, product, knowledge))

  return saveProposedPost(desk, {
    channel,
    reason: `${originPrefix(options.origin, 'Personal post (non-promotional). ')}Topic: ${proposal.topic}`,
    content: { ...proposal, link: null },
    rationale: proposal.rationale,
    role,
    knowledgeVersionId: knowledge.versionId,
    usedClaimLineageIds: []
  })
}

function personaOf(core: Core, profileId: Id): PersonalPostInputs['persona'] {
  const profile = core.db.prepare('SELECT display_name, label, place, about, purpose FROM profiles WHERE id = ?').get(profileId) as
    | { display_name: string; label: string; place: string; about: string; purpose: string }
    | undefined
  return profile ? { name: profile.display_name || profile.label, place: profile.place, about: profile.about, purpose: profile.purpose } : null
}

function personalViolations(proposal: PersonalPostProposal, product: Product, knowledge: Knowledge): string[] {
  const words = `${proposal.title}\n${proposal.text}`
  const report = checkDraftSafety({
    title: proposal.title,
    text: proposal.text,
    link: null,
    usedClaimIds: [],
    approved: knowledge.approved,
    prohibited: knowledge.prohibited,
    allowedHosts: []
  })
  const violations = [...report.violations]
  if (proposal.mentionsProduct) violations.push('a personal post must not promote or mention the product')
  violations.push(...productMentions(words, product))
  if (linksIn(words).hosts.length > 0 || /\bwww\.[a-z0-9.-]+\.[a-z]{2,}\b/i.test(words)) violations.push('a personal post must not include links')
  if (holdsCredential(words)) violations.push('it holds a credential')
  return violations
}

/** The product's name and the address of its site, where the text holds them. */
function productMentions(words: string, product: Product): string[] {
  const mentions: string[] = []
  const name = product.name.trim()
  if (name.length >= 3 && namesWhole(words, name)) mentions.push(`a personal post must not mention "${name}"`)
  const siteHost = product.websiteUrl ? hostOf(product.websiteUrl) : null
  if (siteHost && words.toLowerCase().includes(siteHost.toLowerCase())) mentions.push(`a personal post must not mention ${siteHost}`)
  return mentions
}

/** Whether the text holds the name as words of its own, not as a part of another word. */
const namesWhole = (words: string, name: string): boolean => new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(words)
