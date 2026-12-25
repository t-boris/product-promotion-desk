// Local safety checks applied to every AI draft before it is saved (REQ-003, SRC-001 section 4 step 5).
// They do not trust the model: a draft must not contain prohibited statements, must not mention prices,
// discounts or free access without an approved supporting claim, and must not rely on unapproved claims.
//
// The patterns are English and currency based; a draft in another language is still checked for amounts,
// links, prohibited claims and cited claim ids, and everything touching money goes to the owner in auto mode.

import type { ClaimView } from './context'

export interface SafetyInput {
  text: string
  title?: string | null
  link?: string | null
  /** Ids the AI cited as the basis of the draft. */
  usedClaimIds: string[]
  approved: ClaimView[]
  prohibited: string[]
  /** Hosts a link may point to (the product website and hosts named in approved claims). */
  allowedHosts: string[]
  /**
   * 'ai' (the default): an AI draft, which cites the approved facts it rests on; a price, a discount or "free" must be backed by a cited one.
   * 'owner': a text the owner wrote, which cites nothing: the rules about citing do not apply, and an amount, a discount or "free" is backed
   * when any approved fact says it.
   */
  mode?: 'ai' | 'owner'
}

/** Which rule a finding is about. */
export type FindingRule = 'unknown_claim' | 'unconfirmed' | 'prohibited' | 'price' | 'discount' | 'free' | 'link' | 'unsafe_link'

/** One thing a draft breaks, in words for the owner: the rule, the words it is about (or null), and why it is a problem. */
export interface SafetyFinding {
  rule: FindingRule
  title: string
  quote: string | null
  why: string
}

export interface SafetyReport {
  violations: string[]
  usedClaims: ClaimView[]
  /** The same problems as `violations`, one each, shaped for a screen. */
  findings: SafetyFinding[]
}

const AMOUNT = /(?:[$€£¥₽₹]\s?\d[\d.,]*|\d[\d.,]*\s?(?:[$€£¥₽₹]|(?:usd|eur|gbp|rub|dollars?|euros?|pounds?|bucks)\b))/gi
const DISCOUNT = /\b(?:discounts?|coupons?|promo(?:tional)?\s+codes?|vouchers?|cash\s?back|rebates?|\d{1,3}\s?%\s?off|percent\s+off|on\s+sale|special\s+offer|limited[- ]time\s+offer|price\s+drop)\b/i
const FREE = /(?<!\bfeel\s+)\bfree\b|\bfor\s+free\b|\bno\s+(?:cost|charge)\b|\bcomplimentary\b|\bgratis\b|\bfreemium\b|\bzero\s+cost\b|\bcosts?\s+nothing\b/i
// Where a draft can point to an address (REQ-003): a full address, a bare domain, a domain followed by a path, a "www." host, the target of a
// markdown link or of a reference-style link. Every one of them is a link that must lead to the product's own address; a short link such as
// "bit.ly/x" is no exception.
const SCHEME_URL = /\b[a-z][a-z0-9+.-]*:\/\/[^\s<>)\]]+/gi
const WWW_HOST = /\bwww\.[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi
const BARE_DOMAIN =
  /\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|app|ai|co|dev|me|ru|info|xyz|site|online|shop|store|de|fr|uk|us|nl|es|ly|gl|gd|gy|at|tv|biz|link|page|tech|cloud|live|club|top|vip|work|space|fun|click|world|news|blog|agency|digital|network|software|studio|design|email|team|zone)\b/gi
// A domain followed by a path, whatever its ending: "bit.ly/x", "evil.de/post". Endings that name a file are left out ("Node.js/Express").
const PATH_DOMAIN = /\b(?:[a-z0-9-]+\.)+([a-z]{2,24})(?=\/)/gi
const FILE_ENDINGS = new Set(
  'js jsx ts tsx mjs cjs py rb rs go md txt json yml yaml toml html htm css scss xml csv pdf png jpg jpeg gif svg webp zip tar gz sh bat exe dll so dylib java kt swift cpp hpp c h cs php sql log lock env conf cfg ini'.split(' ')
)
const MARKDOWN_TARGET = /\]\(\s*<?([^)\s>]+)/g
const REFERENCE_TARGET = /^[ \t]{0,3}\[[^\]\n]+\]:[ \t]*<?(\S+)/gm
const UNSAFE_SCHEME = /^(?:javascript|data|vbscript|file|blob):/i

const trimEnd = (address: string): string => address.replace(/[.,;:!?'"]+$/, '')

/**
 * The hosts a text points to, and the targets of its markdown links that are not addresses at all (a "javascript:" or "data:" link).
 * A relative link (a section, a path) leads nowhere else and is not a host.
 */
export function linksIn(text: string): { hosts: string[]; unsafe: string[] } {
  const hosts = new Set<string>()
  const unsafe: string[] = []
  // `named`: the address has a scheme or a domain ending, so a single word ("localhost") is still a host; a bare word in a link target ("docs") is not.
  const add = (address: string, named = true): void => {
    const host = hostOf(trimEnd(address))
    if (host && (named || host.includes('.'))) hosts.add(host)
  }
  for (const m of text.matchAll(SCHEME_URL)) add(m[0])
  for (const m of text.matchAll(WWW_HOST)) add(m[0])
  for (const m of text.matchAll(BARE_DOMAIN)) add(m[0])
  for (const m of text.matchAll(PATH_DOMAIN)) if (!FILE_ENDINGS.has(m[1].toLowerCase())) add(m[0])
  for (const m of [...text.matchAll(MARKDOWN_TARGET), ...text.matchAll(REFERENCE_TARGET)]) {
    const target = m[1]
    if (UNSAFE_SCHEME.test(target)) unsafe.push(target.slice(0, 20))
    else if (!/^(?:[#/.]|mailto:|tel:)/i.test(target)) add(target, /:\/\//.test(target))
  }
  return { hosts: [...hosts], unsafe }
}

const STOP_WORDS = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'are', 'you', 'your', 'our', 'can', 'from', 'has', 'have', 'not', 'but', 'all', 'any', 'its', 'was', 'were', 'will', 'one', 'use', 'get'])

const normalize = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const contentWords = (s: string): string[] => normalize(s).split(' ').filter((w) => w.length >= 3 && !STOP_WORDS.has(w))

function numbersIn(text: string): Set<string> {
  const numbers = new Set<string>()
  for (const m of text.matchAll(/\d[\d.,]*/g)) numbers.add(m[0].replace(/[.,]+$/, '').replace(',', '.'))
  return numbers
}

/** True when `text` states (or nearly restates) the prohibited claim. */
export function repeatsProhibitedClaim(text: string, claim: string): boolean {
  const normalizedClaim = normalize(claim)
  if (normalizedClaim.length >= 8 && normalize(text).includes(normalizedClaim)) return true
  const claimWords = new Set(contentWords(claim))
  if (claimWords.size < 3) return false
  return text.split(/[.!?\n]+/).some((sentence) => {
    const words = new Set(contentWords(sentence))
    let hits = 0
    for (const w of claimWords) if (words.has(w)) hits++
    return hits / claimWords.size >= 0.8
  })
}

export function hostOf(address: string): string | null {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:/i.test(address) ? address : `https://${address}`).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return null
  }
}

/** The hosts of the web addresses written in a text (an address with its scheme). */
export function hostsIn(text: string): string[] {
  const hosts: string[] = []
  for (const match of text.matchAll(/https?:\/\/[^\s)\]>"']+/gi)) {
    const host = hostOf(match[0])
    if (host) hosts.push(host)
  }
  return hosts
}

/** Hosts a draft may link to: the product website plus any host named inside an approved claim. */
export function allowedHostsFor(website: string | null, approved: ClaimView[]): string[] {
  const hosts = new Set<string>()
  const add = (address: string | null): void => {
    const host = address ? hostOf(address) : null
    if (host) hosts.add(host)
  }
  add(website)
  for (const claim of approved) {
    for (const host of linksIn(claim.text).hosts) add(host)
  }
  return [...hosts]
}

const hostAllowed = (host: string, allowed: string[]): boolean => allowed.some((a) => host === a || host.endsWith(`.${a}`))

const QUOTE_MAX = 90

/** A full stop, "!" or "?" ends a sentence only before a space or at the end; inside "$9.99", "evil.com" or "a.b/c?d" it does not. A line break always does. */
const endsSentence = (text: string, i: number): boolean => {
  const c = text[i]
  if (c === '\n') return true
  return (c === '.' || c === '!' || c === '?') && (i + 1 >= text.length || /\s/.test(text[i + 1]))
}

/**
 * The sentence or line a match sits in, for the owner to see the words instead of an offset. A long sentence is cut around the match, never away from it,
 * and by characters, so no emoji is split. `…` marks each cut.
 */
function clauseAround(text: string, match: { index: number; length: number }): string {
  let start = match.index
  while (start > 0 && !endsSentence(text, start - 1)) start--
  let end = match.index + match.length
  while (end < text.length && !endsSentence(text, end)) end++
  const squash = (part: string): string => part.replace(/\s+/g, ' ')
  const before = Array.from(squash(text.slice(start, match.index)).trimStart())
  const middle = Array.from(squash(text.slice(match.index, match.index + match.length)))
  const after = Array.from(squash(text.slice(match.index + match.length, end)).trimEnd())
  // What a rule matches is a word or an amount, far shorter than the room: the room is what is left around it.
  const room = Math.max(QUOTE_MAX - middle.length, 0)
  const takeAfter = Math.min(after.length, Math.ceil(room / 2))
  const takeBefore = Math.min(before.length, room - takeAfter)
  const takeAfterMore = Math.min(after.length, room - takeBefore)
  const head = takeBefore < before.length ? '…' : ''
  const tail = takeAfterMore < after.length ? '…' : ''
  return `${head}${before.slice(before.length - takeBefore).join('')}${middle.join('')}${after.slice(0, takeAfterMore).join('')}${tail}`.trim()
}

/**
 * The amounts, discount words and "free" words a text holds, as written (lower case, each once). A caller that changes a text the owner wrote uses it to tell what the owner
 * already said from what something else brought: the owner's own money talk is theirs, a new price is not.
 */
export function moneyTalkIn(text: string): string[] {
  const found = new Set<string>()
  for (const match of text.matchAll(AMOUNT)) found.add(match[0].trim().toLowerCase())
  for (const rule of [DISCOUNT, FREE]) {
    for (const match of text.matchAll(new RegExp(rule.source, `${rule.flags.replace('g', '')}g`))) found.add(match[0].trim().toLowerCase())
  }
  return [...found].filter((fragment) => fragment !== '')
}

/** One rule that was broken: in the words of `violations`, and shaped for a screen. */
interface BrokenRule {
  violation: string
  finding: SafetyFinding
}

/** What may back a price, a discount or "free": the text of the facts that count, and what they are called to the owner. */
interface Backing {
  text: string
  name: string
}

function unknownClaims(count: number): BrokenRule[] {
  if (count === 0) return []
  return [
    {
      violation: `it relies on facts that are not approved (${count} unknown claim id(s))`,
      finding: {
        rule: 'unknown_claim',
        title: 'A fact that is not approved',
        quote: null,
        why: 'The text rests on a fact that is not in the approved product knowledge.'
      }
    }
  ]
}

const unconfirmedClaims = (usedClaims: ClaimView[]): BrokenRule[] =>
  usedClaims
    .filter((claim) => claim.unconfirmedAvailability)
    .map((claim) => ({
      violation: `it relies on a capability whose availability is unconfirmed: "${claim.text.slice(0, 80)}"`,
      finding: {
        rule: 'unconfirmed',
        title: 'A capability that is not confirmed',
        quote: claim.text.slice(0, QUOTE_MAX),
        why: 'The approved fact it rests on says the availability is not confirmed yet.'
      }
    }))

const prohibitedStatements = (body: string, prohibited: string[]): BrokenRule[] =>
  prohibited
    .filter((statement) => repeatsProhibitedClaim(body, statement))
    .map((statement) => ({
      violation: `it repeats a prohibited statement: "${statement.slice(0, 80)}"`,
      finding: {
        rule: 'prohibited',
        title: 'A statement your product knowledge prohibits',
        quote: statement.replace(/\s+/g, ' ').trim().slice(0, QUOTE_MAX),
        why: 'The text repeats, or nearly repeats, a statement the product knowledge says must never be made.'
      }
    }))

/** The first amount whose numbers no backing fact names. */
function unsupportedPrice(body: string, backing: Backing): BrokenRule[] {
  const supported = numbersIn(backing.text)
  const amount = [...body.matchAll(AMOUNT)].find((m) => ![...numbersIn(m[0])].every((n) => supported.has(n)))
  if (!amount) return []
  const price = amount[0].trim()
  return [
    {
      violation: `it states a price (${price}) that no cited approved claim supports`,
      finding: {
        rule: 'price',
        title: 'A price no approved fact supports',
        quote: clauseAround(body, { index: amount.index ?? 0, length: amount[0].length }),
        why: `No ${backing.name} names ${price}.`
      }
    }
  ]
}

function unsupportedDiscount(body: string, backing: Backing): BrokenRule[] {
  const discount = DISCOUNT.exec(body)
  if (!discount || DISCOUNT.test(backing.text)) return []
  return [
    {
      violation: 'it mentions a discount or promotion that no cited approved claim supports',
      finding: {
        rule: 'discount',
        title: 'A discount or promotion no approved fact supports',
        quote: clauseAround(body, { index: discount.index, length: discount[0].length }),
        why: `No ${backing.name} mentions a discount or a promotion.`
      }
    }
  ]
}

function unsupportedFree(body: string, backing: Backing): BrokenRule[] {
  const free = FREE.exec(body)
  if (!free || FREE.test(backing.text)) return []
  return [
    {
      violation: 'it says something is free that no cited approved claim supports',
      finding: {
        rule: 'free',
        title: 'A free offer no approved fact states',
        quote: clauseAround(body, { index: free.index, length: free[0].length }),
        why: `No ${backing.name} says that anything is free, or for how long.`
      }
    }
  ]
}

const foreignLinks = (hosts: string[], allowedHosts: string[]): BrokenRule[] =>
  hosts
    .filter((host) => !hostAllowed(host, allowedHosts))
    .map((host) => ({
      violation: `it links to ${host}, which is not the product's own address`,
      finding: {
        rule: 'link',
        title: "A link that is not the product's own",
        quote: host,
        why: allowedHosts.length > 0 ? `Only ${allowedHosts.slice(0, 3).join(', ')} may be linked.` : 'The product has no website, and no approved fact names an address.'
      }
    }))

function unsafeLinks(unsafe: string[]): BrokenRule[] {
  if (unsafe.length === 0) return []
  return [
    {
      violation: `it holds a link that is not a web address (${unsafe[0]})`,
      finding: {
        rule: 'unsafe_link',
        title: 'A link that is not a web address',
        quote: unsafe[0],
        why: 'Only web addresses may be linked.'
      }
    }
  ]
}

/** Every full address, bare domain, short link and link target of the draft, and the address in its link field. */
function linkProblems(body: string, input: SafetyInput): BrokenRule[] {
  const { hosts, unsafe } = linksIn(body)
  const linkHost = input.link ? hostOf(input.link) : null
  const all = new Set(linkHost ? [...hosts, linkHost] : hosts)
  return [...foreignLinks([...all], input.allowedHosts), ...unsafeLinks(unsafe)]
}

export function checkDraftSafety(input: SafetyInput): SafetyReport {
  const owner = input.mode === 'owner'
  const body = [input.title ?? '', input.text, input.link ?? ''].join('\n')
  const approvedById = new Map(input.approved.map((c) => [c.id, c]))
  // An AI draft cites the facts it rests on; the owner's own text does not.
  const cited = (owner ? [] : input.usedClaimIds).map((id) => approvedById.get(id))
  const usedClaims = cited.filter((claim): claim is ClaimView => claim !== undefined)
  // Money talk needs an approved supporting claim: the cited ones for an AI draft, any approved one for the owner's own text.
  const backing: Backing = {
    text: (owner ? input.approved : usedClaims).map((c) => c.text).join('\n'),
    name: owner ? 'approved fact' : 'cited approved claim'
  }
  const broken = [
    // 1. Only approved facts may be cited.
    ...unknownClaims(cited.length - usedClaims.length),
    ...unconfirmedClaims(usedClaims),
    // 2. Prohibited statements must never appear.
    ...prohibitedStatements(body, input.prohibited),
    // 3. No price, discount or "free" without its backing.
    ...unsupportedPrice(body, backing),
    ...unsupportedDiscount(body, backing),
    ...unsupportedFree(body, backing),
    // 4. Links only to the product's own addresses.
    ...linkProblems(body, input)
  ]
  return { violations: broken.map((b) => b.violation), usedClaims, findings: broken.map((b) => b.finding) }
}
