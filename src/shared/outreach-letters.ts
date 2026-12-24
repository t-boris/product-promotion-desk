// What a letter must have and must not have before it becomes a draft (REQ-028, REQ-029, REQ-031, DEC-107). The rule about the postal address and the
// wording of refusal is one for every country and every campaign and cannot be switched off. Passing says that they stand there, nothing about a law.
import type { Brand, Company, Contact, LetterFact, LetterProblem, LetterVersion, Offer, SiteCheck } from './outreach'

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
  for (const old of brand.earlier) if (old.trim() && old.trim() !== brand.postal.trim() && old.trim() !== brand.signature.trim() && text.includes(old.trim())) text = text.replace(old.trim(), '')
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

export function letterProblems(version: Pick<LetterVersion, 'subject' | 'body' | 'offerVersion'>, c: LetterContext): LetterProblem[] {
  const { body, subject } = version
  const whole = `${subject}\n${body}`
  const problems: LetterProblem[] = []
  const add = (code: LetterProblem['code'], text = ''): void => { if (!problems.some((p) => p.code === code && p.text === text)) problems.push({ code, text }) }

  if (c.noContact) add('no_contact')
  if (!c.brand.postal.trim()) add('no_postal')
  else if (!holds(body, c.brand.postal)) add('postal_missing')
  if (!holds(body, c.brand.optOut)) add('opt_out_missing')
  for (const old of c.brand.earlier) if (old.trim() && old.trim() !== c.brand.postal.trim() && old.trim() !== c.brand.signature.trim() && holds(body, old) && !holds(c.brand.postal, old) && !holds(c.brand.signature, old)) add('outdated', old.trim())
  if (!subject.trim() || /[\r\n]/.test(subject)) add('subject')
  if (!c.contact || !c.contact.email || !c.contact.confirmedAt) add('contact')

  for (const found of whole.match(VARIABLE) ?? []) add('variable', found)
  // The sender's own address and the refusal hold no promise of time or price; everything else must be said in the offer.
  const promised = c.facts.filter((f) => f.confirmed && f.source === 'owner').map((f) => f.text)
  const said = [c.offer?.confirmed, c.offer?.paid, ...promised].join('\n')
  const own = whole.replaceAll(c.brand.postal || '\u0000', '')
  for (const found of own.match(TERM) ?? []) if (!termSaid(said, found)) add('term', found)
  const prices = new Set((said.match(PRICE) ?? []).map(priceKey))
  for (const found of own.match(PRICE) ?? []) if (!prices.has(priceKey(found))) add('price', found.trim().replace(/[.,]+$/, ''))
  // A share is a claim about a result: it stands only where the owner's own words or a confirmed statement hold it.
  const known = [said, c.offer?.promise, c.offer?.includes, c.brand.description, c.company.signal, ...c.facts.filter((f) => f.confirmed).map((f) => f.text)].join('\n').replace(/\s+(?=%)/g, '')
  for (const found of own.match(PERCENT) ?? []) if (!new RegExp(`(?<![\\d.,])${/\d[\d.,]*/.exec(found)![0].replace(/[.,]+$/, '').replace(/\./g, '\\.')}\\s?(?:%|percent|процент)`, 'i').test(known)) add('fact', found)

  const allowed = new Map(c.brand.materials.map((m) => [site(m.url), m]))
  const simulation: string[] = []
  for (const raw of whole.match(URLS) ?? []) {
    const url = raw.replace(/[.,;:!?)]+$/, '')
    const material = allowed.get(site(url))
    if (closedLink(url)) add('link', url)
    else if (material?.kind === 'local') add('link', url)
    else if (!material && site(url).split('/')[0] !== site(c.brand.site).split('/')[0]) { if (site(url).split('/')[0] !== c.company.domain) add('link', url) }
    else {
      if (material?.kind === 'simulation') simulation.push(url)
      if (checkOf(c.brand, url, !material)?.result !== 'ok') add('link', url)
    }
  }
  for (const found of whole.match(LOCAL_PATH) ?? []) add('link', found.trim())
  for (const material of c.brand.materials) if (material.kind === 'local' && material.url && whole.includes(material.url)) add('link', material.url)
  // A promise of a working demo needs a link to something that works: a simulation or no link at all does not do.
  const works = c.brand.materials.some((m) => m.kind === 'working' && m.url && whole.toLowerCase().includes(site(m.url)))
  if (!works) for (const found of whole.matchAll(DEMO)) if (!OFFERED.test(whole.slice(0, found.index))) add('demo', found[0])
  if (simulation.length && !works) for (const found of whole.matchAll(new RegExp(READY, 'gi'))) if (!OFFERED.test(whole.slice(0, found.index))) add('demo', simulation[0]!)

  const plain = ` ${flat(whole).replace(/[^\p{L}\p{N}&]+/gu, ' ')} `
  const named = (name: string): boolean => name.trim().length > 2 && plain.includes(` ${flat(name).replace(/[^\p{L}\p{N}&]+/gu, ' ').trim()} `)
  for (const other of c.others) if (flat(other.name) !== flat(c.company.name) && !flat(c.company.name).includes(flat(other.name)) && named(other.name)) add('company', other.name)
  for (const fact of c.facts) if (!fact.confirmed && holds(whole, fact.text)) add('fact', fact.text)
  const greeted = GREETING.exec(body.trim())?.[1]?.trim() ?? ''
  if (greeted && c.contact && !/team|all|there|everyone|команд|коллег/i.test(greeted) && c.kind === 'first') {
    const words = flat(c.contact.name).split(' ').filter((w) => w.length > 1)
    const said = flat(greeted).replace(/\b(?:mr|ms|mrs|mx|dr)\.?\s/g, '').split(' ').filter((w) => w.length > 1)
    if (!said.some((w) => words.includes(w)) && flat(greeted) !== flat(c.company.name)) add('name', greeted)
    // A title states a gender nobody told the application: it stands only when the owner wrote it into the contact's name.
    const title = /\b(mr|ms|mrs)\b/i.exec(greeted)?.[1]
    if (title && !new RegExp(`\\b${title}\\b`, 'i').test(c.contact.name)) add('name', greeted)
  }
  return problems
}

/** Line by line: what stands in both texts, only in mine, only in the other. */
export function difference(mine: string, other: string): { kind: 'same' | 'mine' | 'other'; text: string }[] {
  const a = mine.trim().split(/\n+/).map((l) => l.trim()), b = other.trim().split(/\n+/).map((l) => l.trim())
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
  const lines: { kind: 'same' | 'mine' | 'other'; text: string }[] = []
  let i = 0, j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { lines.push({ kind: 'same', text: a[i]! }); i += 1; j += 1 }
    else if (i < a.length && (j >= b.length || table[i + 1]![j]! >= table[i]![j + 1]!)) { lines.push({ kind: 'mine', text: a[i]! }); i += 1 }
    else { lines.push({ kind: 'other', text: b[j]! }); j += 1 }
  }
  return lines
}

/** Two texts are one letter when only the breaks of lines and spaces differ (Gmail wraps long lines). */
export const sameLetter = (a: string, b: string): boolean => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()
