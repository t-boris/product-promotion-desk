// The one way a stranger's story becomes a research record (DEC-066, REQ-019, REQ-021).
//
//  - What a research reader fetched travels as a `ResearchRead`: an opaque value that prints, serialises and logs as a marker, that the generic
//    reader of channels refuses, and that only research code opens to extract from it.
//  - `minimize` takes what was extracted and keeps a fixed list of bounded, scrubbed fields. Nothing else of the input survives: there is no field a
//    full text could be stored in, and a summary that merely copies the source is refused.
//  - `canonicalAddress` is the identity of a source within a study: the same publication found twice is one record.

import { ApiError } from '../../shared/api'
import { EVIDENCE_FIELDS, EVIDENCE_LIMITS, EVIDENCE_ORIGINS, type EvidenceField, type EvidenceOrigin } from '../../shared/research'
import type { Id, IsoTime } from '../../shared/types'
import { holdsCredential, isRecord } from '../assist/kit'
import { childNames, scrubText, unresolvedCue } from './scrub'
import { cleanLabels, readLabels, type LabelInput } from './labels'

const MARK = '[research read]'

/** What a research reader fetched from a third party. It cannot be printed, serialised or stored by accident. */
export class ResearchRead<T = string> {
  readonly #value: T
  private constructor(value: T) {
    this.#value = value
  }
  static seal<T>(value: T): ResearchRead<T> {
    return new ResearchRead(value)
  }
  /** For research code only: the extractor that turns the source into a summary, and the intake that checks the summary against it. */
  static open<T>(read: ResearchRead<T>): T {
    return read.#value
  }
  toString(): string {
    return MARK
  }
  toJSON(): string {
    return MARK
  }
  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return MARK
  }
}

/** True when a value is, or directly holds, something read for research. */
export function holdsResearchRead(value: unknown): boolean {
  if (value instanceof ResearchRead) return true
  if (Array.isArray(value)) return value.some(holdsResearchRead)
  return isRecord(value) && Object.values(value).some((entry) => entry instanceof ResearchRead || (Array.isArray(entry) && entry.some((e) => e instanceof ResearchRead)))
}

/** The generic reader of channels stores full texts: nothing read for research may enter it (it goes through `minimize`). */
export function refuseResearchRead(...values: unknown[]): void {
  if (values.some(holdsResearchRead)) throw new ApiError('invalid_state', 'Research sources are kept only as summaries. They cannot be stored as channel discussions.')
}

const TRACKING = /^(?:utm_.+|fbclid|gclid|dclid|msclkid|igshid|mc_[ce]id|ref|ref_src|ref_source|share_id|rdt|context|sort|st|sh|si|feature|_hs.+)$/i
/** reddit.com and every subdomain of it (old, new, np, sh, a language such as de, amp, ...). */
const REDDIT_HOST = /^(?:[a-z0-9-]+\.)*reddit\.com$/
/** A thread, or one comment of it, whatever stands before `comments`: a community, a profile (`/user/<name>`, `/u/<name>`) or nothing. */
const REDDIT_THREAD = /^\/(?:(?:r|user|u)\/[^/]+\/)?comments\/([a-z0-9]+)(?:\/[^/]*(?:\/([a-z0-9]+))?)?\/?$/i
/** A cached copy served by an AMP cache names the original page in its path. */
const AMP_HOST = /^(?:(?:[a-z0-9-]+\.)*google\.[a-z.]{2,6}|(?:[a-z0-9-]+\.)*cdn\.ampproject\.org)$/
const AMP_PATH = /^\/(?:amp|c|v)\/(?:s\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)+\/.*)$/i

/** A site that routes by the fragment (`#/thread/5`, `#!topic/7`) names the publication there: that fragment is part of the address. */
function routedFragment(url: URL): string {
  return /^#[/!]./.test(url.hash) ? url.hash.replace(/\/+$/, '') : ''
}

/**
 * The identity of a source: https, a lower-case host without "www.", no credentials, no fragment (except one a site routes by), no tracking
 * parameters, the remaining parameters in a fixed order, no trailing slash. A Reddit thread or comment is known by its ids whatever the host, the
 * prefix of the path, the title in the address or its case. Null for anything that is not a public web page.
 */
export function canonicalAddress(raw: unknown): string | null {
  return canonical(raw, true)
}

function canonical(raw: unknown, unwrap: boolean): string | null {
  const url = webPage(raw)
  const host = url && publicHost(url)
  if (!url || !host) return null
  if (host === 'redd.it') return shortRedditAddress(url)
  if (REDDIT_HOST.test(host)) return redditAddress(url)
  const thread = unwrap && AMP_HOST.test(host) ? cachedRedditThread(url) : null
  if (thread) return thread
  const path = url.pathname.replace(/\/+$/, '')
  return `https://${host}${url.port ? `:${url.port}` : ''}${path}${keptQuery(url, false)}${routedFragment(url)}`
}

function webPage(raw: unknown): URL | null {
  if (typeof raw !== 'string' || raw.length > 2000) return null
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
}

/** The host without "www." and a closing dot; null for a number address or a name of a local network. */
function publicHost(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '')
  if (!host.includes('.') || /^\d+(?:\.\d+){3}$/.test(host) || host.endsWith('.local') || host.endsWith('.internal')) return null
  return host
}

function shortRedditAddress(url: URL): string | null {
  const id = url.pathname.replace(/^\/+|\/+$/g, '').toLowerCase()
  return /^[a-z0-9]+$/.test(id) ? `https://reddit.com/comments/${id}` : null
}

function redditAddress(url: URL): string | null {
  const thread = REDDIT_THREAD.exec(url.pathname)
  if (thread) return `https://reddit.com/comments/${thread[1]!.toLowerCase()}${thread[2] ? `/_/${thread[2].toLowerCase()}` : ''}`
  const path = url.pathname.replace(/\/+$/, '')
  return path === '' ? null : `https://reddit.com${path.toLowerCase()}`
}

/** Only a Reddit thread is taken out of the cache's address: it is known by its ids, so nothing of the wrapper is needed to open it. */
function cachedRedditThread(url: URL): string | null {
  const inner = AMP_PATH.exec(url.pathname)
  const original = inner ? canonical(`https://${inner[1]}`, false) : null
  return original && /^https:\/\/reddit\.com\/comments\//.test(original) ? original : null
}

/**
 * The parameters of an address without the tracking ones, in a fixed order. `asWritten` keeps a parameter that has no value as it was written
 * (`showthread.php?1234567-title`), for the link that is opened; the identity writes every parameter the same way.
 */
function keptQuery(url: URL, asWritten: boolean): string {
  const params = [...url.searchParams.entries()].filter(([key]) => !TRACKING.test(key)).sort(([a, x], [b, y]) => (a === b ? x.localeCompare(y) : a.localeCompare(b)))
  if (!params.length) return ''
  const valueless = new Set(asWritten ? url.search.slice(1).split('&').filter((part) => part !== '' && !part.includes('=')).map((part) => new URLSearchParams(part).keys().next().value) : [])
  return `?${params.map(([key, value]) => {
    const written = new URLSearchParams([[key, value]]).toString()
    return value === '' && valueless.has(key) ? written.replace(/=$/, '') : written
  }).join('&')}`
}

/** Parameters whose value is a credential or a contact, whatever it looks like. */
const PRIVATE_PARAMETER = /^(?:(?:api|access|auth|id|refresh)?[_-]?(?:key|token)|auth|authorization|signature|session|password|passwd|pwd|secret|phone|telephone|tel|mobile|e-?mail|contact|handle|username)$/i
/** An e-mail address. A handle of a federated site (`/@name@host.social`) is not one. */
const ADDRESS_EMAIL = /(?<![@\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/u
/** A telephone number written as one: grouped (305-555-1234) or international (+13055551234). An id of a publication is a plain run of digits. */
const ADDRESS_PHONE = /(?<![\p{L}\p{N}])(?:\(\d{3}\)|\d{3})[ .-]\d{3}[ .-]\d{4}(?![\p{L}\p{N}])|(?:^|[/=?&\s])\+\d{8,15}(?!\d)/u
const SOCIAL_SITE = '(?:instagram\\.com|facebook\\.com|fb\\.com|t\\.me|telegram\\.me|tiktok\\.com|snapchat\\.com|discord\\.gg|discord\\.com|wa\\.me|x\\.com|twitter\\.com|linkedin\\.com|threads\\.net|threads\\.com)'
const SOCIAL_HOST = new RegExp(`^(?:[a-z0-9-]+\\.)*${SOCIAL_SITE}$`)
const SOCIAL_INSIDE = new RegExp(`(?<![\\p{L}\\p{N}@.-])${SOCIAL_SITE}/`, 'iu')
/** On a social site a profile is a way to contact a person; only an address of one publication is a source. */
const SOCIAL_PUBLICATION: [RegExp, RegExp][] = [
  [/(?:^|\.)instagram\.com$/, /^\/(?:[^/]+\/)?(?:p|reel|reels|tv)\/[a-z0-9_-]+\/?$/i],
  [/(?:^|\.)(?:facebook|fb)\.com$/, /\/(?:posts|permalink|videos)\/|^\/(?:permalink\.php|story\.php|watch\/?)$|^\/share\/[pvr]\//i],
  [/(?:^|\.)(?:t|telegram)\.me$/, /^\/(?:s\/)?[a-z0-9_]+\/\d+\/?$/i],
  [/(?:^|\.)(?:x|twitter)\.com$/, /^\/(?:[^/]+|i\/web)\/status(?:es)?\/\d+(?:\/.*)?$/i],
  [/(?:^|\.)tiktok\.com$/, /^\/@[^/]+\/(?:video|photo)\/\d+\/?$/i],
  [/(?:^|\.)linkedin\.com$/, /^\/(?:posts|pulse)\/[^/]+\/?$|^\/feed\/update\/[^/]+\/?$/i],
  [/(?:^|\.)threads\.(?:net|com)$/, /^\/(?:@[^/]+\/post|t)\/[a-z0-9_-]+\/?$/i]
]

function decoded(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/**
 * True when an address itself gives away a credential or a way to contact a person. It is judged as an address, by what its parts are: an id of a
 * publication, a slug or a handle that is part of a publication's address is source metadata, never a telephone number or a contact.
 */
function addressIsPrivate(url: URL, names: readonly string[]): boolean {
  const host = url.hostname.toLowerCase().replace(/^www\./, '')
  if (SOCIAL_HOST.test(host) && !SOCIAL_PUBLICATION.some(([site, publication]) => site.test(host) && publication.test(url.pathname))) return true
  if (REDDIT_HOST.test(host) && /^\/(?:user|u)\/[^/]+\/?$/i.test(url.pathname)) return true
  if ([...url.searchParams.keys()].some((key) => PRIVATE_PARAMETER.test(key))) return true
  const rest = `${decoded(url.pathname)}${url.search ? `?${decoded(url.search.slice(1).replace(/\+/g, ' '))}` : ''}${decoded(routedFragment(url))}`
  return holdsPrivateText(rest) || holdsName(rest, names)
}

function holdsPrivateText(rest: string): boolean {
  return /[<>\\]/.test(rest) || holdsCredential(rest.replace(/[+_]/g, ' ')) || ADDRESS_EMAIL.test(rest) || ADDRESS_PHONE.test(rest) || SOCIAL_INSIDE.test(rest)
}

/** A name the reader of the source flagged (a child's name) is never kept, also not as a word of the address. */
function holdsName(rest: string, names: readonly string[]): boolean {
  return names.some((raw) => {
    const name = raw.trim()
    return name.length >= 2 && new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(rest)
  })
}

/** A public citation, without title slugs on Reddit, tracking, contacts or credentials. */
export function publicAddress(value: unknown, names: readonly string[] = []): string | null {
  const address = canonicalAddress(value)
  if (!address || typeof value !== 'string') return null
  const url = new URL(value.trim())
  if (url.username || url.password || url.port || url.hostname.endsWith('.localhost')) return null
  if (/^https:\/\/reddit\.com\/comments\/[a-z0-9]+(?:\/_\/[a-z0-9]+)?$/.test(address)) return address
  // Keep the original public host and path for opening the citation, but strip tracking and fragments a site does not route by.
  url.hash = routedFragment(url)
  url.search = keptQuery(url, true)
  if (addressIsPrivate(url, names)) return null
  return url.toString()
}

/** What a reader hands over for one source. Only the fields named here are read; anything else on the object is ignored and never kept. */
export interface EvidenceInput extends Partial<Record<EvidenceField, string>> {
  url: string
  origin: EvidenceOrigin
  channelId?: Id | null
  /** The place as the owner reads it: a community or a site. */
  channel?: string
  title?: string
  /** When the source was published, if it says. Never the time it was found. */
  publishedAt?: string | null
  /** Where the story happened, if the source says. Left out when unknown. */
  region?: string
  summary: string
  relevance?: string
  /** At most one short quote. */
  quote?: string
  /** Names of children the reader noticed in the source. They are removed everywhere and never kept. */
  names?: string[]
  /** The source as it was read, so a summary that copies it can be refused. */
  source?: ResearchRead<string>
  labels?: LabelInput
}

export interface MinimalEvidence extends Record<EvidenceField, string> {
  address: string
  url: string
  origin: EvidenceOrigin
  channelId: Id | null
  channel: string
  title: string
  publishedAt: IsoTime | null
  region: string
  summary: string
  relevance: string
  quote: string
  labels?: LabelInput
}

export type Minimized = { ok: true; record: MinimalEvidence } | { ok: false; reason: string }

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const flat = (value: string): string => value.toLowerCase().replace(/\s+/g, ' ').trim()
const words = (value: string): string => flat(value.replace(/[^\p{L}\p{N}]+/gu, ' '))

const quoteOf = (input: Record<string, unknown>): string => text(Array.isArray(input.quote) ? input.quote[0] : input.quote)
const themeOf = (input: Record<string, unknown>): string => (isRecord(input.labels) ? text(input.labels.theme) : '')
/** The source as it was read; empty when the reader did not hand it over. */
const originalOf = (input: Record<string, unknown>): string => (input.source instanceof ResearchRead ? String(ResearchRead.open(input.source)) : '')

/** Context discovered in one part of the source protects every extracted value and retained owner correction. */
export function sourceNames(input: unknown): string[] {
  if (!isRecord(input)) return []
  const given = Array.isArray(input.names) ? input.names.filter((name): name is string => typeof name === 'string') : []
  const fields = ['title', 'channel', 'region', 'summary', 'relevance', ...EVIDENCE_FIELDS].map((field) => text(input[field]))
  // Each field is a statement of its own: don't accidentally combine words from two fields into a name.
  return [...new Set([...given, ...[...fields, quoteOf(input), themeOf(input), originalOf(input)].flatMap(childNames)])]
}

/** Detect source passages in a field, including a longer copied passage hidden in an otherwise new sentence. */
export function copiesSourceText(value: string, original: string): boolean {
  const passage = flat(value).replace(/…$/, '')
  if (!passage) return false
  const source = flat(original)
  const complete = original.split('\n').map(flat).filter(Boolean)
  if (complete.some((part) => part === passage || (part.length >= 32 && passage.includes(part)))) return true
  if (passage.length >= 32 && source.includes(passage)) return true

  // Comparison by words also detects copying with changed punctuation or whitespace. Brief factual labels such as
  // "Paid $250" may still use the source's terms, but extended passages belong exclusively in the single quote field.
  const passageWords = ` ${words(passage)} `
  return complete.map(words).some((part) => part !== '' && passageWords.includes(` ${part} `)) || sharesLongRun(passage, source)
}

/** True when the passage repeats a run of whole words of the source that is at least 32 characters long. */
function sharesLongRun(passage: string, source: string): boolean {
  const sourceWords = ` ${words(source)} `
  const tokens = words(passage).split(' ')
  for (let index = 0; index < tokens.length; index++) {
    let chunk = tokens[index]!
    for (let next = index + 1; chunk.length < 32 && next < tokens.length; next++) chunk += ` ${tokens[next]}`
    if (chunk.length >= 32 && sourceWords.includes(` ${chunk} `)) return true
  }
  return false
}

/** A quote may be a short excerpt, never an entire post or comment. */
function quotesWholeSource(quote: string, source: string): boolean {
  const quoted = words(quote)
  if (!quoted) return false
  const parts = [source, ...source.split('\n')].map(words).filter(Boolean)
  return parts.some((part) => ` ${quoted} `.includes(` ${part} `))
}

/** The largest part of the message it comes from that a quote may be: a quote is an excerpt, never most of what somebody wrote. */
export const QUOTE_SHARE = 0.5

/**
 * True when a quote takes more than `QUOTE_SHARE` of the message it comes from. The messages of the source stand on separate lines; the quote
 * comes from the one it shares its longest run of words with. A quote that shares no real run with the source is a paraphrase and is not judged.
 */
export function quotesTooMuch(quote: string, source: string): boolean {
  const quoted = words(quote).split(' ').filter(Boolean)
  const messages = source.split('\n').map((part) => words(part).split(' ').filter(Boolean)).filter((part) => part.length > 0)
  if (!quoted.length || !messages.length) return false
  const shared = messages.map((message) => {
    // The longest run of consecutive words the quote and the message have in common, in characters.
    let best = 0
    let previous = new Array<number>(message.length + 1).fill(0)
    for (const word of quoted) {
      const current = new Array<number>(message.length + 1).fill(0)
      for (let index = 1; index <= message.length; index++) {
        if (message[index - 1] !== word) continue
        current[index] = previous[index - 1]! + word.length + 1
        best = Math.max(best, current[index]!)
      }
      previous = current
    }
    return best
  })
  const longest = Math.max(...shared)
  if (longest < 12) return false
  return messages.some((message, index) => shared[index] === longest && longest / (message.join(' ').length + 1) > QUOTE_SHARE)
}

function publishedAt(value: unknown): IsoTime | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value.trim())) return null
  const iso = value.trim()
  const day = iso.slice(0, 10)
  const time = Date.parse(iso)
  if (Number.isNaN(time) || Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) return null
  // Keep day precision. Converting a publication day to midnight UTC moves it to yesterday for some readers.
  return iso === day ? day : new Date(time).toISOString()
}

type RawFields = Record<'title' | 'channel' | 'region' | 'summary' | 'relevance' | 'quote' | EvidenceField, string>

/** The kept texts of a source as the reader gave them, before anything is removed or shortened. */
function rawFields(input: Record<string, unknown>): RawFields {
  return {
    title: text(input.title), channel: text(input.channel), region: text(input.region), summary: text(input.summary),
    relevance: text(input.relevance), quote: quoteOf(input),
    ...Object.fromEntries(EVIDENCE_FIELDS.map((field) => [field, text(input[field])]))
  } as RawFields
}

type Clean = (value: string, max: number) => string

function cleanFields(raw: RawFields, clean: Clean): RawFields {
  return {
    channel: clean(raw.channel, EVIDENCE_LIMITS.channel), title: clean(raw.title, EVIDENCE_LIMITS.title), region: clean(raw.region, EVIDENCE_LIMITS.region),
    summary: clean(raw.summary, EVIDENCE_LIMITS.summary), relevance: clean(raw.relevance, EVIDENCE_LIMITS.field),
    quote: clean(raw.quote, EVIDENCE_LIMITS.quote),
    situation: clean(raw.situation, EVIDENCE_LIMITS.field), difficulty: clean(raw.difficulty, EVIDENCE_LIMITS.field),
    action: clean(raw.action, EVIDENCE_LIMITS.field), outcome: clean(raw.outcome, EVIDENCE_LIMITS.field), spending: clean(raw.spending, EVIDENCE_LIMITS.field)
  }
}

/** What was taken from a source, beside the source itself. */
interface SourceCheck {
  raw: RawFields
  record: MinimalEvidence
  original: string
  /** The original without personal data, as the texts of the record are. */
  scrubbed: string
}

function copiesSource({ raw, record, original, scrubbed }: SourceCheck): boolean {
  return (['summary', 'relevance', 'region', ...EVIDENCE_FIELDS] as const).some((field) =>
    copiesSourceText(raw[field], original) || copiesSourceText(record[field], scrubbed)
  )
}

function quoteIsTooLong({ raw, record, original, scrubbed }: SourceCheck): boolean {
  return quotesWholeSource(raw.quote, original) || quotesWholeSource(record.quote, scrubbed) ||
    quotesTooMuch(raw.quote, original) || quotesTooMuch(record.quote, scrubbed)
}

/** Empties every field but the summary that still announces a personal detail from which nothing could be removed. */
function dropUnresolved(record: MinimalEvidence): void {
  for (const field of ['relevance', 'region', ...EVIDENCE_FIELDS] as const) if (unresolvedCue(record[field], 'field')) record[field] = ''
  if (unresolvedCue(record.title, 'title')) record.title = ''
  if (unresolvedCue(record.quote, 'quote')) record.quote = ''
}

/** Labels are parsed from the same extracted fields at this single persistence boundary. */
function minimizedLabels(input: Record<string, unknown>, raw: RawFields, names: string[]): LabelInput | undefined {
  const labels = isRecord(input.labels) ? readLabels({ ...input.labels, ...Object.fromEntries(EVIDENCE_FIELDS.map((field) => [field, raw[field]])) }) : undefined
  if (!labels) return undefined
  const original = originalOf(input)
  const cleaned = cleanLabels(labels, names, original || undefined)
  return original && copiesSourceText(themeOf(input), original) ? { ...cleaned, theme: '' } : cleaned
}

const refused = (reason: string): Minimized => ({ ok: false, reason })

/** Turns what was extracted from one source into the only record research may keep of it. Refuses instead of guessing. */
export function minimize(input: unknown): Minimized {
  if (!isRecord(input)) return refused('The source is not a record.')
  const address = canonicalAddress(input.url)
  if (!address) return refused('The source has no public web address.')
  const origin = EVIDENCE_ORIGINS.find((o) => o === input.origin)
  if (!origin) return refused('The source does not say where it was found.')
  const raw = rawFields(input)
  if (Object.values(raw).some(holdsCredential)) return refused('The source holds a password or a key.')

  // A name given away in one field is removed from all of them.
  const names = sourceNames(input)
  const url = publicAddress(input.url, names)
  if (!url) return refused('Use a public thread link without personal data or credentials.')
  return minimizeTexts(input, { address, url, origin }, raw, names)
}

/** The texts of a source whose address may be kept: scrubbed, bounded and compared with the source they were taken from. */
function minimizeTexts(input: Record<string, unknown>, place: Pick<MinimalEvidence, 'address' | 'url' | 'origin'>, raw: RawFields, names: string[]): Minimized {
  const clean: Clean = (value, max) => scrubText(value, max, { names })
  const record: MinimalEvidence = {
    ...place, channelId: typeof input.channelId === 'string' && input.channelId !== '' ? input.channelId : null,
    publishedAt: publishedAt(input.publishedAt), ...cleanFields(raw, clean)
  }
  if (record.summary === '') return refused('The source has no summary.')
  const original = originalOf(input)
  if (original) {
    // The reader may have supplied a title, a short post and individual comments on separate lines. Compare both the
    // original and its scrubbed form, before the storage bounds remove part of a copied passage.
    const check: SourceCheck = { raw, record, original, scrubbed: original.split('\n').map((part) => clean(part, 20_000)).join('\n') }
    if (copiesSource(check)) return refused('The summary copies the source text.')
    if (quoteIsTooLong(check)) record.quote = ''
  }
  // What still announces a contact, a birthday or a child's name from which nothing could be removed is not kept: the rules do not guess.
  if (unresolvedCue(record.summary, 'field')) return refused('The summary still gives personal details that could not be removed.')
  dropUnresolved(record)
  const labels = minimizedLabels(input, raw, names)
  if (labels) record.labels = labels
  return { ok: true, record }
}
