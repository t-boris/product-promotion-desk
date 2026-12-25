// The checks every AI text passes before the owner is shown it, whichever help wrote it: cited facts approved, nothing prohibited, no price or
// promotion without a claim, links only to the product's own addresses. Also how a text is cleaned, and how the checks read it.

import type { ClaimView, Knowledge, ProductView } from './context'
import { allowedHostsFor, checkDraftSafety, hostsIn } from './safety'

/**
 * What the AI was given and what the checks read, as one comparable string: if it differs when the answer arrives, the checks ran against
 * facts that are gone (a fact withdrawn, a statement prohibited, the product renamed or moved to another website).
 */
export const knowledgeKey = (k: Knowledge, product: { name: string; websiteUrl: string | null }): string =>
  JSON.stringify([k.versionId, k.approved.map((c) => [c.id, c.text, c.unconfirmedAvailability]), k.prohibited, product.name, product.websiteUrl])

/**
 * The text as the checks read it: invisible characters (zero-width, soft hyphen, bidi marks, variation selectors, tags) taken out and
 * look-alike forms folded (NFKC), so "fr\u200Bee", "$\u200B9" or "evil\u200B.com" are what they say. The draft itself is not changed:
 * a text that only passes with its invisible characters in is blocked, not cleaned.
 */
export function forChecks(text: string): string {
  // Format characters (zero-width, soft hyphen, bidi marks, tags), variation selectors, the combining grapheme joiner and the line separators.
  return text.normalize('NFKC').replace(/\p{Cf}|\p{Variation_Selector}|\u034f|[\u2028\u2029]/gu, '')
}

/** A draft text: markdown and links stay; carriage returns and control characters go. */
export function cleanDraft(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ').trim()
}

/** What an AI text is judged on, as the checks read it (invisible characters taken out, look-alike forms folded: see `forChecks`). */
export interface AiTextCheck {
  /** What the AI wrote: its title (null when it wrote none) and its text. */
  title: string | null
  text: string
  usedClaimIds: string[]
  /** The AI says the text states facts about the product that the owner's own text does not state. */
  statesProductFacts: boolean
  /** The owner's own text beside the AI's: the links in it are the owner's, not the AI's. */
  ownerText: string
  product: ProductView
  approved: ClaimView[]
  prohibited: string[]
  /** The text is written from nothing: it stands on approved facts and must cite at least one. */
  mustCite: boolean
}

/**
 * Every rule an AI text passes before the owner is shown it, in one place for every AI help that writes: the cited facts are approved, nothing prohibited
 * is repeated, no price, discount or free offer lacks an approved claim, links go only to the product's own addresses (and the owner's own), a text that
 * states facts cites them. The problems, in words, to hand back to the engine; empty when it passes.
 */
export function aiTextProblems(check: AiTextCheck): string[] {
  const report = checkDraftSafety({
    text: check.text,
    title: check.title,
    link: null,
    usedClaimIds: check.usedClaimIds,
    approved: check.approved,
    prohibited: check.prohibited,
    // Improving the owner's text keeps the owner's own links: a link they wrote is not one the AI invented.
    allowedHosts: [...allowedHostsFor(check.product.website, check.approved), ...hostsIn(check.ownerText)]
  })
  const problems = [...report.violations]
  if (report.usedClaims.length === 0) {
    if (check.mustCite) problems.push('a post written from nothing must cite at least one approved fact')
    else if (check.statesProductFacts) problems.push("the text states facts about the product that the owner's draft does not state, but cites no approved fact")
  }
  return problems
}
