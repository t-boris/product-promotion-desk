// What a letter must have and must not have before it becomes a draft (REQ-028, REQ-029, REQ-031, DEC-107). The rule about the postal address and the
// wording of refusal is one for every country and every campaign and cannot be switched off. Passing says that they stand there, nothing about a law.
import type { Brand, Company, Contact, LetterFact, LetterProblem, LetterVersion, Material, Offer, SiteCheck } from './outreach'

const flat = (text: string): string => text.replace(/\s+/g, ' ').trim().toLowerCase()
export const holds = (body: string, part: string): boolean => part.trim() !== '' && flat(body).includes(flat(part))

export interface LetterContext {
  brand: Brand
  offer: Offer | null
  company: Company
  contact: Contact | null
  others: Pick<Company, 'name'>[]
  facts: LetterFact[]
  /** The address (or its company's domain) is on the product's do-not-contact list. */
  noContact: boolean
  kind: 'first' | 'reply'
}

const VARIABLE = /\{\{[^}]*\}\}|\{[a-z_ ]+\}|\[(?:your |first |last |company |agency |client )?(?:name|company|agency|title|date|link)\]|<(?:name|company|first_name)>|%[a-z_]+%/gi
const COUNT = '(?:\\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|a few|several|a couple of)'
const UNIT = '(?:business |working |calendar )?(?:minutes?|hours?|days?|weeks?|months?)'
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?'
const RU_MONTH = '(?:январ|феврал|март|апрел|ма[яй]|июн|июл|август|сентябр|октябр|ноябр|декабр)[а-я]*'
// A moment or a length of time somebody could hold the sender to.
const TERM = new RegExp([
  `\\b(?:within|in|under)\\s+(?:about |around |just |only )?${COUNT}\\s+${UNIT}\\b(?!\\s+(?:of|ago))`, '\\bwithin\\s+(?:the|this|next)\\s+(?:next\\s+)?(?:hour|day|week|month)\\b',
  `\\b\\d+[- ](?:minute|hour|day|week)s?[- ](?:turnaround|delivery|build|prototype|deadline|response)\\b`, '\\b(?:same|next)[- ]day\\b', '\\bovernight\\b',
  '\\b(?:by|before|until|no later than)\\s+(?:the\\s+)?(?:end of\\s+(?:the\\s+|this\\s+|next\\s+)?(?:day|week|month)|next\\s+(?:week|month)|tomorrow|(?:next\\s+)?(?:mon|tues|wednes|thurs|fri|satur|sun)day)\\b',
  `\\b(?:by|before|until|no later than)\\s+(?:the\\s+)?(?:${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}|\\d{4}-\\d\\d-\\d\\d|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?)`,
  '(?<![а-яё])(?:за|через)\\s+(?:\\d+\\s+|один\\s+|два\\s+|две\\s+|три\\s+|пару\\s+|несколько\\s+)?(?:минут|час|дн|день|сут|недел|месяц)[а-я]*', `(?<![а-яё])(?:до|к)\\s+(?:\\d{1,2}\\s+${RU_MONTH}|завтра|конц[ау] (?:дня|недели|месяца)|понедельник[а-я]*|вторник[а-я]*|сред[аеы]|четверг[а-я]*|пятниц[а-я]*)`
].join('|'), 'gi')
const PRICE = /(?:[$€£₽]|\b(?:usd|eur|gbp|cad|aud|rub)\b)\s?\d[\d,.]*(?:\s?k\b)?|(?<![\d.,])\d[\d,.]*(?:\s?k)?\s?(?:[$€£₽]|(?:usd|eur|gbp|cad|aud|rub|dollars?|euros?|pounds?)\b|руб[а-я.]*|доллар[а-я]*|евро)/gi
const PERCENT = /(?<![\d.,])\d[\d.,]*\s?(?:%|percent\b|процент[а-я]*)/gi
const URLS = /\b(?:https?:\/\/|www\.|file:\/\/)[^\s<>()[\]]+/gi
const LOCAL = /^(?:file:|(?:https?:\/\/)?(?:localhost\b|127\.|10\.\d|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[::1\]|[^/\s]+\.local(?:[/:]|$)))/i
const LOCAL_PATH = /(?:^|\s)(?:\/Users\/|~\/|[A-Z]:\\)[^\s]+/g
const SECRET_LINK = /[?&](?:token|key|secret|sig|signature|auth|password)=/i
const READY = '(?:\\b(?:working|live|finished|interactive|functioning)\\s+(?:demo|prototype|example|sample|version|tool|model)s?\\b|(?<![а-яё])(?:рабоч|работающ|действующ|готов)[а-яё]*\\s+(?:демо|прототип|пример|образец|инструмент)[а-яё]*)'
const DEMO = new RegExp(`${READY}[^.]*(?:\\b(?:here|link|below|at\\s+(?:https?:|www\\.))|(?<![а-яё])(?:здесь|тут|по ссылке|ниже))`, 'gi')
/** What the sender offers to build is a promise of work, not a demo that can be opened. */
const OFFERED = /\b(?:build|make|create|prepare|develop|put together|deliver)\b[^.!?\n]*$|(?:сдела|собра|подготов|созда|разработа)[а-яё]*[^.!?\n]*$/i
const GREETING = /^(?:dear|hello|hi|good (?:morning|afternoon)|здравствуйте|уважаем(?:ый|ая)|добрый день)[ ,]+([^,\n:!]*)/i

const site = (address: string): string => address.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/.,;:!?)]+$/, '')

/** Hosts whose pages open only for people they were shared with. */
const CLOSED_HOST = /^(?:(?:mail|docs|drive|calendar|meet)\.google\.com|(?:www\.)?dropbox\.com|onedrive\.live\.com|1drv\.ms|(?:www\.)?notion\.so|(?:[^/]+\.)?sharepoint\.com|app\.slack\.com)(?:[/:?#]|$)/i
export const closedLink = (url: string): boolean => { const plain = url.trim().replace(/^https?:\/\//i, ''); return LOCAL.test(url.trim()) || CLOSED_HOST.test(plain) || SECRET_LINK.test(url) }

const CURRENCY: [RegExp, string][] = [[/\$|usd|dollar|доллар/i, 'usd'], [/€|eur|евро/i, 'eur'], [/£|gbp|pound/i, 'gbp'], [/₽|rub|руб/i, 'rub'], [/cad/i, 'cad'], [/aud/i, 'aud']]
/** A price as currency and amount, so "$300." is "USD 300" and "$150" is not a part of "$1500". */
function priceKey(found: string): string {
  const amount = Number(/\d[\d,.]*/.exec(found)![0].replace(/[.,]+$/, '').replace(/,/g, '')) * (/\d\s?k\b/i.test(found) ? 1000 : 1)
  return `${(/\b(?:cad|aud)\b/i.exec(found)?.[0] ?? CURRENCY.find(([sign]) => sign.test(found))?.[1] ?? '').toLowerCase()} ${amount}`
}
const WORD_COUNTS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
/** The lengths of time a text names, however they are written: "24-hour", "within 24 hours". */
function lengths(text: string): string[] {
  return [...text.matchAll(new RegExp(`\\b(${COUNT})[- ](?:business |working |calendar )?(minute|hour|day|week|month)s?\\b`, 'gi'))].map((m) => {
    const count = m[1]!.toLowerCase(), n = WORD_COUNTS.indexOf(count)
    return `${n > 0 ? n : /^an?$/.test(count) ? 1 : count} ${m[2]!.toLowerCase()}`
  })
}
/** Whether the owner's own words say this time: the same length, or the same day in the same words. */
function termSaid(said: string, term: string): boolean {
  const [length] = lengths(term)
  if (length) return lengths(said).includes(length)
  const core = flat(term).replace(/^(?:within|in|under|by|before|until|no later than|за|через|до|к)\s+(?:the\s+)?/, '')
  return core !== '' && new RegExp(`(?<![\\p{L}\\p{N}])${core.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(flat(said))
}

/**
 * Whether what stands in the mailbox grew out of our text: the owner edited it. A draft of the owner's own in the same thread shares at most the
 * signature and the required end with ours, so those are left out before the comparison.
 */
export function grownFrom(ours: string, found: string, ends: string[]): boolean {
  const bare = (raw: string): string => ends.map(flat).filter(Boolean).reduce((text, end) => text.replaceAll(end, ' '), flat(raw)).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const threes = (text: string): string[] => { const words = text.split(' '); return words.slice(2).map((_, i) => words.slice(i, i + 3).join(' ')) }
  const mine = threes(bare(ours)), theirs = new Set(threes(bare(found)))
  return mine.length > 0 && mine.filter((t) => theirs.has(t)).length / mine.length >= 0.3
}

/** The end every new letter gets: the signature, the postal address once it is chosen, and the wording of refusal. */
export function letterEnd(brand: Brand): string {
  return [brand.signature.trim(), brand.postal.trim(), brand.optOut.trim()].filter(Boolean).join('\n\n')
}

/** Puts back what a letter lacks, and takes out an address or signature used before. */
export function withRequired(body: string, brand: Brand): string {
  let text = body
  for (const old of brand.earlier) if (isReplaced(old, brand) && text.includes(old.trim())) text = text.replace(old.trim(), '')
  text = text.replace(/\n{3,}/g, '\n\n').trim()
  for (const part of [brand.signature, brand.postal, brand.optOut]) if (part.trim() && !holds(text, part)) text = `${text}\n\n${part.trim()}`
  return text
}

/**
 * The newest check of a link. The address as it is written counts first: "www." may lead elsewhere. A page of the sender's own site that was not
 * opened by itself is judged by the site; an example is judged only by its own page.
 */
export function checkOf(brand: Pick<Brand, 'checks'>, url: string, bySite: boolean): SiteCheck | null {
  const exact = (raw: string): string => raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/.,;:!?)]+$/, '')
  const newest = (list: SiteCheck[]): SiteCheck | null => [...list].sort((a, b) => b.at.localeCompare(a.at))[0] ?? null
  return newest(brand.checks.filter((k) => exact(k.url) === exact(url))) ?? newest(brand.checks.filter((k) => site(k.url) === site(url))) ?? (bySite ? newest(brand.checks.filter((k) => exact(k.url).split('/')[0] === exact(url).split('/')[0])) : null)
}

/** A letter under the check: `whole` is its subject and its text. */
interface CheckedLetter {
  subject: string
  body: string
  whole: string
  c: LetterContext
}

/** Everything found in a letter, each once, in the order the checks stand here. */
export function letterProblems(version: Pick<LetterVersion, 'subject' | 'body' | 'offerVersion'>, c: LetterContext): LetterProblem[] {
  const { body, subject } = version
  const letter: CheckedLetter = { subject, body, whole: `${subject}\n${body}`, c }
  const found = [
    ...requiredParts(letter), ...variables(letter), ...unsaidPromises(letter), ...badLinks(letter), ...emptyDemos(letter),
    ...otherCompanies(letter), ...unconfirmedFacts(letter), ...wrongGreeting(letter)
  ]
  return found.filter((p, i) => found.findIndex((q) => q.code === p.code && q.text === p.text) === i)
}

const problem = (code: LetterProblem['code'], text = ''): LetterProblem => ({ code, text })

/** What every letter must have, and an address or a signature used before, which it must not. */
function requiredParts({ subject, body, c }: CheckedLetter): LetterProblem[] {
  const problems: LetterProblem[] = []
  if (c.noContact) problems.push(problem('no_contact'))
  if (!holds(body, c.brand.postal)) problems.push(problem(c.brand.postal.trim() ? 'postal_missing' : 'no_postal'))
  if (!holds(body, c.brand.optOut)) problems.push(problem('opt_out_missing'))
  for (const old of c.brand.earlier) if (standsOutdated(old, body, c.brand)) problems.push(problem('outdated', old.trim()))
  if (!subject.trim() || /[\r\n]/.test(subject)) problems.push(problem('subject'))
  if (!hasCheckedAddress(c.contact)) problems.push(problem('contact'))
  return problems
}

const hasCheckedAddress = (contact: Contact | null): boolean => Boolean(contact?.email && contact.confirmedAt)

/** Whether an address or a signature of before is one no more: not empty and not the one in use. */
const isReplaced = (old: string, brand: Brand): boolean => old.trim() !== '' && old.trim() !== brand.postal.trim() && old.trim() !== brand.signature.trim()
const standsOutdated = (old: string, body: string, brand: Brand): boolean =>
  isReplaced(old, brand) && holds(body, old) && !holds(brand.postal, old) && !holds(brand.signature, old)

const variables = ({ whole }: CheckedLetter): LetterProblem[] => (whole.match(VARIABLE) ?? []).map((found) => problem('variable', found))

/** A time, a price or a share the owner's own words do not hold. */
function unsaidPromises({ whole, c }: CheckedLetter): LetterProblem[] {
  // The sender's own address and the refusal hold no promise of time or price; everything else must be said in the offer.
  const promised = c.facts.filter((f) => f.confirmed && f.source === 'owner').map((f) => f.text)
  const said = [c.offer?.confirmed, c.offer?.paid, ...promised].join('\n')
  const own = whole.replaceAll(c.brand.postal || '\u0000', '')
  const prices = new Set((said.match(PRICE) ?? []).map(priceKey))
  // A share is a claim about a result: it stands only where the owner's own words or a confirmed statement hold it.
  const known = [said, c.offer?.promise, c.offer?.includes, c.brand.description, c.company.signal, ...c.facts.filter((f) => f.confirmed).map((f) => f.text)].join('\n').replace(/\s+(?=%)/g, '')
  return [
    ...(own.match(TERM) ?? []).filter((term) => !termSaid(said, term)).map((term) => problem('term', term)),
    ...(own.match(PRICE) ?? []).filter((price) => !prices.has(priceKey(price))).map((price) => problem('price', price.trim().replace(/[.,]+$/, ''))),
    ...(own.match(PERCENT) ?? []).filter((share) => !shareSaid(known, share)).map((share) => problem('fact', share))
  ]
}

function shareSaid(known: string, share: string): boolean {
  const amount = /\d[\d.,]*/.exec(share)![0].replace(/[.,]+$/, '').replace(/\./g, '\\.')
  return new RegExp(`(?<![\\d.,])${amount}\\s?(?:%|percent|процент)`, 'i').test(known)
}

/** The links of a letter, each with the sender's own material it leads to. */
function linksOf({ whole, c }: CheckedLetter): { url: string; material: Material | undefined }[] {
  const allowed = new Map(c.brand.materials.map((m) => [site(m.url), m]))
  return (whole.match(URLS) ?? []).map((raw) => {
    const url = raw.replace(/[.,;:!?)]+$/, '')
    return { url, material: allowed.get(site(url)) }
  })
}

/** Whether a link leads the reader nowhere, or to a place that is neither the sender's nor the reader's own. */
function isBadLink(url: string, material: Material | undefined, { brand, company }: LetterContext): boolean {
  if (closedLink(url) || material?.kind === 'local') return true
  const host = site(url).split('/')[0]
  if (!material && host !== site(brand.site).split('/')[0]) return host !== company.domain
  return checkOf(brand, url, !material)?.result !== 'ok'
}

function badLinks(letter: CheckedLetter): LetterProblem[] {
  const { whole, c } = letter
  const local = c.brand.materials.filter((m) => m.kind === 'local' && m.url && whole.includes(m.url))
  return [
    ...linksOf(letter).filter(({ url, material }) => isBadLink(url, material, c)).map(({ url }) => url),
    ...(whole.match(LOCAL_PATH) ?? []).map((path) => path.trim()),
    ...local.map((m) => m.url)
  ].map((place) => problem('link', place))
}

/** A promise of a working demo needs a link to something that works: a simulation or no link at all does not do. */
function emptyDemos(letter: CheckedLetter): LetterProblem[] {
  const { whole, c } = letter
  if (c.brand.materials.some((m) => m.kind === 'working' && m.url && whole.toLowerCase().includes(site(m.url)))) return []
  const claims = (pattern: RegExp): string[] => [...whole.matchAll(pattern)].filter((m) => !OFFERED.test(whole.slice(0, m.index))).map((m) => m[0])
  const problems = claims(DEMO).map((claim) => problem('demo', claim))
  const simulation = linksOf(letter).find(({ url, material }) => material?.kind === 'simulation' && !closedLink(url))
  if (simulation && claims(new RegExp(READY, 'gi')).length > 0) problems.push(problem('demo', simulation.url))
  return problems
}

/** The name of another company of the campaign. */
function otherCompanies({ whole, c }: CheckedLetter): LetterProblem[] {
  const words = (text: string): string => flat(text).replace(/[^\p{L}\p{N}&]+/gu, ' ')
  const plain = ` ${words(whole)} `
  const isNamed = (name: string): boolean => name.trim().length > 2 && plain.includes(` ${words(name).trim()} `)
  // The same company, or a name that is a part of this one's, is no other company.
  return c.others.filter((other) => !flat(c.company.name).includes(flat(other.name)) && isNamed(other.name)).map((other) => problem('company', other.name))
}

const unconfirmedFacts = ({ whole, c }: CheckedLetter): LetterProblem[] =>
  c.facts.filter((fact) => !fact.confirmed && holds(whole, fact.text)).map((fact) => problem('fact', fact.text))

/** Whether a greeting names the contact or the company. */
function greetsReader(greeted: string, contact: Contact, company: Company): boolean {
  const longWords = (text: string): string[] => text.split(' ').filter((w) => w.length > 1)
  const names = longWords(flat(contact.name))
  const said = longWords(flat(greeted).replace(/\b(?:mr|ms|mrs|mx|dr)\.?\s/g, ''))
  return said.some((w) => names.includes(w)) || flat(greeted) === flat(company.name)
}

/** A title states a gender nobody told the application: it stands only when the owner wrote it into the contact's name. */
function hasGuessedTitle(greeted: string, contact: Contact): boolean {
  const title = /\b(mr|ms|mrs)\b/i.exec(greeted)?.[1]
  return title !== undefined && !new RegExp(`\\b${title}\\b`, 'i').test(contact.name)
}

/** A first letter that greets somebody else than the contact it goes to, or with a title nobody confirmed. */
function wrongGreeting({ body, c }: CheckedLetter): LetterProblem[] {
  const greeted = GREETING.exec(body.trim())?.[1]?.trim() ?? ''
  if (!greeted || !c.contact || c.kind !== 'first' || /team|all|there|everyone|команд|коллег/i.test(greeted)) return []
  return greetsReader(greeted, c.contact, c.company) && !hasGuessedTitle(greeted, c.contact) ? [] : [problem('name', greeted)]
}

/** For every pair of places in two lists: how many lines the rest of both have in common, in order. */
function commonLines(a: string[], b: string[]): number[][] {
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
  return table
}

interface DifferenceLine {
  kind: 'same' | 'mine' | 'other'
  text: string
}

/** Line by line: what stands in both texts, only in mine, only in the other. */
export function difference(mine: string, other: string): DifferenceLine[] {
  const linesOf = (text: string): string[] => text.trim().split(/\n+/).map((l) => l.trim())
  const a = linesOf(mine), b = linesOf(other)
  const common = commonLines(a, b)
  const lines: DifferenceLine[] = []
  let i = 0, j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { lines.push({ kind: 'same', text: a[i]! }); i += 1; j += 1 }
    else if (common[i + 1]![j]! >= common[i]![j + 1]!) { lines.push({ kind: 'mine', text: a[i]! }); i += 1 }
    else { lines.push({ kind: 'other', text: b[j]! }); j += 1 }
  }
  const rest = (kind: DifferenceLine['kind'], left: string[]): DifferenceLine[] => left.map((text) => ({ kind, text }))
  return [...lines, ...rest('mine', a.slice(i)), ...rest('other', b.slice(j))]
}

/** Two texts are one letter when only the breaks of lines and spaces differ (Gmail wraps long lines). */
export const sameLetter = (a: string, b: string): boolean => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()
