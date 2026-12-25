// An own update (DEC-033): one post the AI writes, as the channel's login, from one note of the owner and from nothing else.

import { ApiError } from '../../shared/api'
import type { Id, Opportunity, Product } from '../../shared/types'
import { holdsCredential } from '../assist/kit'
import type { Core } from '../core'
import { loadKnowledge, postChannelView, roleView, type Knowledge } from './context'
import { isHttpUrl } from './draft-input'
import { buildUpdatePrompt, parseUpdateProposal, UPDATE_LABEL, UPDATE_SYSTEM, type UpdateInputs, type UpdateProposal } from './draft-prompt'
import { AI_TIMEOUT_MS, askForPost, originPrefix, previousPosts, refuseUnsafe, saveProposedPost, type ProposalDesk } from './publication-ai'
import { allowedHostsFor, checkDraftSafety, hostOf, linksIn } from './safety'
import { addressesNotInNote, numbersNotInNote } from './update-check'

interface OwnerNote {
  id: Id
  text: string
}

export async function suggestUpdatePost(desk: ProposalDesk, channelId: Id, noteId: Id, options: { origin?: string }): Promise<Opportunity> {
  const { core, store } = desk
  const channel = store.requireChannel(channelId)
  const product = core.repos.product(channel.productId)
  const account = core.repos.account(channel.accountId)
  const note = unusedNote(core, noteId, channel.productId)
  const knowledge = loadKnowledge(core, channel.productId)
  const role = roleView(account)
  const persona = account.profileId ? approvedPersona(core, account.profileId) : null

  const inputs = (): UpdateInputs => ({
    channel: postChannelView(channel),
    product: { name: product.name, website: product.websiteUrl },
    role,
    persona,
    note: note.text,
    prohibited: knowledge.prohibited,
    previousPosts: previousPosts(core, channelId)
  })
  const proposal = await askForPost(core, {
    task: () => ({ label: UPDATE_LABEL, system: UPDATE_SYSTEM, prompt: buildUpdatePrompt(inputs()), timeoutMs: AI_TIMEOUT_MS }),
    parse: parseUpdateProposal,
    unavailable: (why) => `The AI could not write the post: ${why} You can write it yourself.`,
    unusable: (why) => `The AI returned an unusable post (${why}). Try again or write it yourself.`
  })
  if (proposal.link && !isHttpUrl(proposal.link)) throw new ApiError('ai_invalid', 'The AI wrote a link that is not a valid address.')
  refuseUnsafe('The post', updateViolations(proposal, note, product, knowledge))

  return saveProposedPost(desk, {
    channel,
    reason: `${originPrefix(options.origin)}Own update, from your note: "${note.text.replace(/\s+/g, ' ').slice(0, 80)}"`,
    content: proposal,
    rationale: proposal.rationale,
    role,
    knowledgeVersionId: knowledge.versionId,
    usedClaimLineageIds: [],
    onCreated: (opportunityId) => takeNote(core, note.id, opportunityId)
  })
}

const noteUsed = (): ApiError => new ApiError('invalid_state', 'This note was used for a post already.')

function unusedNote(core: Core, noteId: Id, productId: Id): OwnerNote {
  const note = core.db.prepare('SELECT id, product_id, text, used_in_opportunity_id FROM product_updates WHERE id = ?').get(noteId) as
    | { id: string; product_id: string; text: string; used_in_opportunity_id: string | null }
    | undefined
  if (!note || note.product_id !== productId) throw new ApiError('not_found', 'That note is not one of this product.')
  if (note.used_in_opportunity_id) throw noteUsed()
  return note
}

/** The note is used by this post and by no other: a note used meanwhile (a second press) stops this one. */
function takeNote(core: Core, noteId: Id, opportunityId: Id): void {
  const taken = core.db.prepare('UPDATE product_updates SET used_in_opportunity_id = ? WHERE id = ? AND used_in_opportunity_id IS NULL').run(opportunityId, noteId)
  if (taken.changes !== 1) throw noteUsed()
}

function approvedPersona(core: Core, profileId: Id): UpdateInputs['persona'] {
  const profile = core.db.prepare("SELECT display_name, about, purpose FROM profiles WHERE id = ? AND status = 'approved'").get(profileId) as
    | { display_name: string; about: string; purpose: string }
    | undefined
  return profile ? { name: profile.display_name, about: profile.about, purpose: profile.purpose } : null
}

/** What the post holds that the note does not, beside what no post may hold. */
function updateViolations(proposal: UpdateProposal, note: OwnerNote, product: Product, knowledge: Knowledge): string[] {
  // Only the note's own addresses (and the product's site) are allowed; no approved fact is cited, so none can back a price or a promise.
  const report = checkDraftSafety({
    title: proposal.title,
    text: proposal.text,
    link: proposal.link,
    usedClaimIds: [],
    approved: knowledge.approved,
    prohibited: knowledge.prohibited,
    allowedHosts: [...allowedHostsFor(product.websiteUrl, []), ...linksIn(note.text).hosts]
  })
  const violations = [...report.violations]
  const words = [proposal.title, proposal.text].join('\n')
  if (proposal.addsFactsBeyondNote) violations.push('the post says it contains something the note does not')
  // A note is free text and may hold a secret by mistake; a public post must not carry it.
  if (holdsCredential(words)) violations.push('it holds a credential')
  const strange = numbersNotInNote(words, note.text)
  if (strange.length > 0) violations.push(`it states ${strange.length === 1 ? 'a number' : 'numbers'} the note does not contain (${strange.slice(0, 3).join(', ')})`)
  const siteHost = product.websiteUrl ? hostOf(product.websiteUrl) : null
  const strayAddresses = addressesNotInNote([words, proposal.link ?? ''].join('\n'), note.text, siteHost)
  if (strayAddresses.length > 0) violations.push(`it links to ${strayAddresses.slice(0, 2).join(', ')}, which is not the address the note gives`)
  return violations
}
