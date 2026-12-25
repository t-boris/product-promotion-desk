// What every answer of the quick helps (quick-help.ts) must pass before the owner is shown it: the checks every AI text passes, and what the platform's form or
// the picture asks of the words.

import { characterCount, formOf, platformLabel } from '../../shared/post-format'
import { captionLimit } from '../../shared/quick-ai'
import { CARD_HEADLINE_MAX } from '../../shared/quick-post'
import { plainText } from '../assist/kit'
import { aiTextProblems, forChecks } from './draft-help'
import type { QuickSubject } from './quick-subject'
import { linksIn } from './safety'

const MAX_WHY = 160

/** An answer that is not taken, with what the AI is told to put right. */
export const refused = (error: string): { ok: false; error: string } => ({ ok: false, error })

/** Plain text is what a caption is: the marks a Markdown renderer would act on would show as they are. */
const MARKDOWN_MARKS = /\*\*[^*\n]+\*\*|__[^_\n]+__|^[ \t]{0,3}#{1,6}[ \t]+\S|\]\([^)\n]*\)|<\/?[a-z][^>\n]*>/im

export interface Claimed {
  usedClaimIds: string[]
  statesProductFacts: boolean
}

/** What every answer says about the facts it rests on: the ids it cites and whether it states product facts the owner's own text does not. */
export function claimedBy(raw: Record<string, unknown>): Claimed | string {
  if (typeof raw.statesProductFacts !== 'boolean') return '"statesProductFacts" must be true or false'
  return { usedClaimIds: Array.isArray(raw.usedClaimIds) ? raw.usedClaimIds.filter((id): id is string => typeof id === 'string') : [], statesProductFacts: raw.statesProductFacts }
}

/** What stops a caption: the rules every AI text passes, and the platform's form (its limit, plain text, no link it does not show). Empty when it passes. */
export function captionProblems(caption: string, c: Claimed & { subject: QuickSubject; ownerCaption: string; mustCite: boolean }): string[] {
  const read = forChecks(caption)
  const problems = aiTextProblems({
    title: null,
    text: read,
    usedClaimIds: c.usedClaimIds,
    statesProductFacts: c.statesProductFacts,
    ownerText: c.ownerCaption,
    product: c.subject.product,
    approved: c.subject.approved,
    prohibited: c.subject.prohibited,
    mustCite: c.mustCite
  })
  const label = platformLabel(c.subject.platform)
  const limit = captionLimit(c.subject.platform)
  const count = characterCount(caption)
  if (count > limit) problems.push(`the caption is ${count} characters; ${label} takes at most ${limit}. Shorten it`)
  if (MARKDOWN_MARKS.test(caption)) problems.push('the caption holds Markdown or HTML marks; write plain text')
  // A platform that does not make a link in a post work is given none by the AI: the owner's own links stay.
  if (formOf(c.subject.platform).link === 'in_bio') {
    const own = new Set(linksIn(forChecks(c.ownerCaption)).hosts)
    const added = linksIn(read).hosts.filter((host) => !own.has(host))
    if (added.length > 0) problems.push(`it adds a link (${added[0]}), and ${label} does not make links in a post work: leave it out`)
  }
  return problems
}

export const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === 'string' && (list as readonly string[]).includes(value)

/** One short line of the AI's own words to the owner. */
export const why = (raw: unknown): string => (typeof raw === 'string' ? plainText(forChecks(raw), MAX_WHY) : '')

/** What the words on a picture are checked against: the facts the answer cites, the product, and the owner's text whose facts they may repeat. */
export type PictureWords = Claimed & { subject: QuickSubject; ownerText: string }

/** What stops the words of a card (they are shown on a picture: no link, no marks) or an illustration's description. Empty when they pass. */
export function pictureTextProblems(text: string, what: string, max: number, c: PictureWords): string[] {
  const read = forChecks(text)
  const problems = aiTextProblems({
    title: null,
    text: read,
    usedClaimIds: c.usedClaimIds,
    statesProductFacts: c.statesProductFacts,
    ownerText: c.ownerText,
    product: c.subject.product,
    approved: c.subject.approved,
    prohibited: c.subject.prohibited,
    mustCite: false
  })
  const count = characterCount(text)
  if (count > max) problems.push(`the ${what} is ${count} characters; at most ${max}. Shorten it`)
  if (MARKDOWN_MARKS.test(text)) problems.push(`the ${what} holds Markdown or HTML marks; write plain words`)
  return problems
}

/** What stops the one line a card shows. */
export function cardHeadlineProblems(headline: string, c: PictureWords): string[] {
  const problems = pictureTextProblems(headline, 'headline', CARD_HEADLINE_MAX, c)
  if (linksIn(forChecks(headline)).hosts.length > 0) problems.push('a card shows no link: take it out of the headline')
  return problems
}
