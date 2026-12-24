// What a letter must have and must not have before it becomes a draft (REQ-028, REQ-029, REQ-031, DEC-107). The rule about the postal address and the
// wording of refusal is one for every country and every campaign and cannot be switched off. Passing says that they stand there, nothing about a law.
import type { Brand, Company, Contact, LetterFact, LetterProblem, LetterVersion, Offer } from './outreach'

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
const TERM = /\b(?:within|in|under)\s+(?:\d+|one|two|three|a few)\s+(?:minutes?|hours?|days?|weeks?|business days?)\b|\bby\s+(?:tomorrow|monday|tuesday|wednesday|thursday|friday)\b|\bза\s+\d+\s+(?:час|дн|день|недел)[а-я]*/gi
const PRICE = /(?:[$€£]\s?\d[\d,.]*|\b\d[\d,.]*\s?(?:usd|eur|dollars|euros|₽|руб[а-я.]*))/gi
const URLS = /\b(?:https?:\/\/|www\.|file:\/\/)[^\s<>()[\]]+/gi
const LOCAL = /^(?:file:|https?:\/\/(?:localhost|127\.|10\.|192\.168\.|\[::1\]))/i
const LOCAL_PATH = /(?:^|\s)(?:\/Users\/|~\/|[A-Z]:\\)[^\s]+/g
const SECRET_LINK = /[?&](?:token|key|secret|sig|signature|auth|password)=/i
const DEMO = /\b(?:working|live|finished|interactive)\s+(?:demo|prototype|example)\b[^.]*\b(?:here|link|below|at\s+(?:https?:|www\.))/gi
const GREETING = /^(?:dear|hello|hi|good (?:morning|afternoon)|здравствуйте|уважаем(?:ый|ая)|добрый день)[ ,]+([^,\n:!]*)/i

const site = (address: string): string => address.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/.,;:!?)]+$/, '')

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
  const said = [c.offer?.confirmed, c.offer?.paid].join('\n')
  const own = whole.replaceAll(c.brand.postal || '\u0000', '')
  for (const found of own.match(TERM) ?? []) if (!holds(said, found)) add('term', found)
  for (const found of own.match(PRICE) ?? []) if (!holds(said, found)) add('price', found.trim())

  const allowed = new Map(c.brand.materials.map((m) => [site(m.url), m]))
  const simulation: string[] = []
  for (const raw of whole.match(URLS) ?? []) {
    const url = raw.replace(/[.,;:!?)]+$/, '')
    const material = allowed.get(site(url))
    const checks = c.brand.checks.filter((check) => site(check.url) === site(url) || site(check.url).split('/')[0] === site(url).split('/')[0])
    if (LOCAL.test(url) || SECRET_LINK.test(url)) add('link', url)
    else if (material?.kind === 'local') add('link', url)
    else if (material?.kind === 'simulation') simulation.push(url)
    else if (!material && site(url).split('/')[0] !== site(c.brand.site).split('/')[0] && site(url).split('/')[0] !== c.company.domain) add('link', url)
    else if (checks.some((check) => check.result !== 'ok')) add('link', url)
  }
  for (const found of whole.match(LOCAL_PATH) ?? []) add('link', found.trim())
  for (const material of c.brand.materials) if (material.kind === 'local' && material.url && whole.includes(material.url)) add('link', material.url)
  // A promise of a working demo needs a link to something that works: a simulation or no link at all does not do.
  const works = c.brand.materials.some((m) => m.kind === 'working' && m.url && whole.toLowerCase().includes(site(m.url)))
  for (const found of whole.match(DEMO) ?? []) if (!works) add('demo', found)
  if (simulation.length && /\b(?:working|live|finished)\s+(?:demo|prototype)\b/i.test(whole) && !works) add('demo', simulation[0]!)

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
