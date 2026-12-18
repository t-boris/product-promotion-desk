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
import { childNames, scrubText, withoutPersonalData } from './scrub'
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
const REDDIT_HOST = /^(?:(?:old|new|np|m|i|amp)\.)?reddit\.com$/

/**
 * The identity of a source: https, a lower-case host without "www.", no credentials, no fragment, no tracking parameters, the remaining parameters
 * in a fixed order, no trailing slash. A Reddit thread or comment is known by its ids whatever the host, the title in the address or its case.
 * Null for anything that is not a public web page.
 */
export function canonicalAddress(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 2000) return null
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '')
  if (!host.includes('.') || /^\d+(?:\.\d+){3}$/.test(host) || host.endsWith('.local') || host.endsWith('.internal')) return null
  if (host === 'redd.it') {
    const id = url.pathname.replace(/^\/+|\/+$/g, '').toLowerCase()
    return /^[a-z0-9]+$/.test(id) ? `https://reddit.com/comments/${id}` : null
  }
  if (REDDIT_HOST.test(host)) {
    const thread = /^\/(?:r\/[^/]+\/)?comments\/([a-z0-9]+)(?:\/[^/]*(?:\/([a-z0-9]+))?)?\/?$/i.exec(url.pathname)
    if (thread) return `https://reddit.com/comments/${thread[1]!.toLowerCase()}${thread[2] ? `/_/${thread[2].toLowerCase()}` : ''}`
    const path = url.pathname.replace(/\/+$/, '')
    return path === '' ? null : `https://reddit.com${path.toLowerCase()}`
  }
  const params = [...url.searchParams.entries()].filter(([key]) => !TRACKING.test(key)).sort(([a, x], [b, y]) => (a === b ? x.localeCompare(y) : a.localeCompare(b)))
  const query = params.length ? `?${new URLSearchParams(params).toString()}` : ''
  const path = url.pathname.replace(/\/+$/, '')
  return `https://${host}${url.port ? `:${url.port}` : ''}${path}${query}`
}

/** A public citation, without title slugs on Reddit, tracking, contacts or credentials. */
export function publicAddress(value: unknown, names: readonly string[] = []): string | null {
  const address = canonicalAddress(value)
  if (!address || typeof value !== 'string') return null
  const url = new URL(value)
  if (url.username || url.password || url.port || url.hostname.endsWith('.localhost')) return null
  if (/^https:\/\/reddit\.com\/comments\/[a-z0-9]+(?:\/_\/[a-z0-9]+)?$/.test(address)) return address
  try {
    const host = url.hostname.toLowerCase().replace(/^www\./, '')
    // A social profile can be a contact. Keep recognized publication addresses, with the same checks on their contents.
    const publication = (host === 'instagram.com' && /^\/(?:p|reel|tv)\/[a-z0-9_-]+\/?$/i.test(url.pathname)) ||
      (host === 'facebook.com' && /\/posts\/|\/permalink\.php$|\/watch\/?$/i.test(url.pathname)) ||
      (host === 't.me' && /^\/[a-z0-9_]+\/\d+\/?$/i.test(url.pathname))
    const canonical = new URL(address)
    // A standalone numeric resource ID in a path (or an explicitly named ID parameter) is source metadata.
    // Leave all other numbers, separated or embedded in slugs, subject to the contact check.
    const path = decodeURIComponent(canonical.pathname).replace(/(^|\/)\d{7,15}(?=\/|$)/g, '$1')
    const query = new URLSearchParams(canonical.search)
    for (const [key, entry] of query) {
      if (/^(?:id|[pt]|fbid|story_fbid|(?:post|thread|topic|story|message|comment|article|publication|video)(?:[_-]?id)?)$/i.test(key) && /^\d{7,15}$/.test(entry)) query.set(key, '')
    }
    const decoded = `${publication ? '' : host}${path}${query.size ? `?${decodeURIComponent(query.toString())}` : ''}`.replace(/[+_]/g, ' ')
    if (holdsCredential(decoded) || /[<>@\\]|(?:^|[?&])(?:key|token|auth|signature|session|password|phone|telephone|tel|email|contact|handle|username)=/i.test(decoded) ||
        withoutPersonalData(decoded, { names }) !== decoded) return null
  } catch {
    return null
  }
  // Keep the original public host and path for opening the citation, but strip tracking and fragments.
  url.hash = ''
  url.search = new URL(address).search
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

/** Context discovered in one part of the source protects every extracted value and retained owner correction. */
export function sourceNames(input: unknown): string[] {
  if (!isRecord(input)) return []
  const given = Array.isArray(input.names) ? input.names.filter((name): name is string => typeof name === 'string') : []
  const fields = ['title', 'channel', 'region', 'summary', 'relevance', ...EVIDENCE_FIELDS].map((field) => text(input[field]))
  const quote = text(Array.isArray(input.quote) ? input.quote[0] : input.quote)
  const theme = isRecord(input.labels) ? text(input.labels.theme) : ''
  const original = input.source instanceof ResearchRead ? String(ResearchRead.open(input.source)) : ''
  // Each field is a statement of its own: don't accidentally combine words from two fields into a name.
  return [...new Set([...given, ...[...fields, quote, theme, original].flatMap(childNames)])]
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
  const sourceWords = ` ${words(source)} `
  const passageWords = ` ${words(passage)} `
  if (complete.map(words).some((part) => part !== '' && passageWords.includes(` ${part} `))) return true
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

function publishedAt(value: unknown): IsoTime | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value.trim())) return null
  const iso = value.trim()
  const day = iso.slice(0, 10)
  const time = Date.parse(iso)
  if (Number.isNaN(time) || Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) return null
  // Keep day precision. Converting a publication day to midnight UTC moves it to yesterday for some readers.
  return iso === day ? day : new Date(time).toISOString()
}

/** Turns what was extracted from one source into the only record research may keep of it. Refuses instead of guessing. */
export function minimize(input: unknown): Minimized {
  if (!isRecord(input)) return { ok: false, reason: 'The source is not a record.' }
  const address = canonicalAddress(input.url)
  if (!address) return { ok: false, reason: 'The source has no public web address.' }
  const origin = EVIDENCE_ORIGINS.find((o) => o === input.origin)
  if (!origin) return { ok: false, reason: 'The source does not say where it was found.' }

  const raw = {
    title: text(input.title), channel: text(input.channel), region: text(input.region), summary: text(input.summary),
    relevance: text(input.relevance), quote: text(Array.isArray(input.quote) ? input.quote[0] : input.quote),
    ...Object.fromEntries(EVIDENCE_FIELDS.map((field) => [field, text(input[field])]))
  } as Record<'title' | 'channel' | 'region' | 'summary' | 'relevance' | 'quote' | EvidenceField, string>
  if (Object.values(raw).some(holdsCredential)) return { ok: false, reason: 'The source holds a password or a key.' }

  // A name given away in one field is removed from all of them.
  const theme = isRecord(input.labels) ? text(input.labels.theme) : ''
  const original = input.source instanceof ResearchRead ? String(ResearchRead.open(input.source)) : ''
  const names = sourceNames(input)
  const url = publicAddress(input.url, names)
  if (!url) return { ok: false, reason: 'Use a public thread link without personal data or credentials.' }
  const clean = (value: string, max: number): string => scrubText(value, max, { names })
  const record: MinimalEvidence = {
    address, url, origin,
    channelId: typeof input.channelId === 'string' && input.channelId !== '' ? input.channelId : null,
    channel: clean(raw.channel, EVIDENCE_LIMITS.channel), title: clean(raw.title, EVIDENCE_LIMITS.title),
    publishedAt: publishedAt(input.publishedAt), region: clean(raw.region, EVIDENCE_LIMITS.region),
    summary: clean(raw.summary, EVIDENCE_LIMITS.summary), relevance: clean(raw.relevance, EVIDENCE_LIMITS.field),
    quote: clean(raw.quote, EVIDENCE_LIMITS.quote),
    situation: clean(raw.situation, EVIDENCE_LIMITS.field), difficulty: clean(raw.difficulty, EVIDENCE_LIMITS.field),
    action: clean(raw.action, EVIDENCE_LIMITS.field), outcome: clean(raw.outcome, EVIDENCE_LIMITS.field), spending: clean(raw.spending, EVIDENCE_LIMITS.field)
  }
  if (record.summary === '') return { ok: false, reason: 'The source has no summary.' }

  if (original) {
    // The reader may have supplied a title, a short post and individual comments on separate lines. Compare both the
    // original and its scrubbed form, before the storage bounds remove part of a copied passage.
    const scrubbed = original.split('\n').map((part) => clean(part, 20_000)).join('\n')
    const copied = (['summary', 'relevance', 'region', ...EVIDENCE_FIELDS] as const).some((field) =>
      copiesSourceText(raw[field], original) || copiesSourceText(record[field], scrubbed)
    )
    if (copied) return { ok: false, reason: 'The summary copies the source text.' }
    if (quotesWholeSource(raw.quote, original) || quotesWholeSource(record.quote, scrubbed)) record.quote = ''
  }
  // Labels are parsed from the same extracted fields at this single persistence boundary.
  const labels = isRecord(input.labels) ? readLabels({ ...input.labels, ...Object.fromEntries(EVIDENCE_FIELDS.map((field) => [field, raw[field]])) }) : undefined
  if (labels) {
    record.labels = cleanLabels(labels, names, original || undefined)
    if (original && copiesSourceText(theme, original)) record.labels.theme = ''
  }
  return { ok: true, record }
}
