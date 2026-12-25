// What the AI answered in a search, checked. A model may describe a numbered post or return a public citation; everything else about a
// story (the channel, its address and date for connected posts, how it was found) is the program's.
import { EVIDENCE_FIELDS, type SearchSource } from '../../shared/research'
import { communityAddress } from '../../shared/search-places'
import type { Channel } from '../../shared/types'
import { isRecord, type Parsed } from '../assist/kit'
import { canonicalAddress, publicAddress, ResearchRead, type EvidenceInput } from './intake'
import { readLabels } from './labels'
import { childNames, scrubText } from './scrub'
import type { Candidate, Link, ReadIssue } from './search-job'
import { PAGE_LIMIT } from './search-prompts'

/** The stories one reading gave. */
export interface Batch {
  items: EvidenceInput[]
  issue?: ReadIssue
  /** The part of the site the page says it belongs to, when the plan excludes a part of that site. */
  community?: string | null
}

/** The addresses one search gave. */
export interface FoundLinks {
  links: Link[]
  issue?: ReadIssue
}

/** What was read, to check the answer against. */
export interface ReadingContext {
  source: SearchSource
  channel?: Channel
  posts?: Candidate[]
  found: boolean
}

/** A region the AI stated; its words for "not known" are no region. */
export function statedRegion(raw: unknown): string {
  return typeof raw === 'string' && !/^(unknown|not (?:stated|known)|n\/a|null|неизвестно)$/i.test(raw.trim()) ? raw.trim() : ''
}

/** The trouble the AI reports; words it was not given count as a failure. */
function statedIssue(issue: unknown): ReadIssue | undefined {
  if (issue === 'login' || issue === 'unreachable') return issue
  return issue ? 'failed' : undefined
}

function readLink(item: unknown): { address: string; link: Link } | null {
  const given = isRecord(item) ? item.url : item
  const url = publicAddress(given)
  const address = canonicalAddress(url)
  if (!url || !address) return null
  return { address, link: { url, given: String(given).trim(), community: isRecord(item) ? communityAddress(item.community, url) : null } }
}

export function readLinks(raw: unknown): Parsed<FoundLinks> {
  if (!isRecord(raw) || !Array.isArray(raw.links)) return { ok: false, error: 'Return an object with a links array.' }
  let issue = statedIssue(raw.issue)
  const links = new Map<string, Link>()
  for (const item of raw.links.slice(0, 50)) {
    const read = readLink(item)
    if (!read) issue ??= 'failed'
    else if (links.size < PAGE_LIMIT && !links.has(read.address)) links.set(read.address, read.link)
  }
  return { ok: true, value: { links: [...links.values()], issue } }
}

/** Where a story comes from: its address, date and text as they were read. */
interface Original extends Pick<EvidenceInput, 'origin' | 'publishedAt'> {
  url: unknown
  text: ResearchRead<string>
  names: string[]
}

/** For connected sources even the date comes from the reader. The model cannot fill in missing metadata. */
function suppliedPost(item: Record<string, unknown>, posts: Candidate[]): Original | null {
  const post = typeof item.index === 'number' && Number.isInteger(item.index) ? posts[item.index] : undefined
  return post ? { url: post.url, origin: 'community', publishedAt: post.postedAt, text: post.text, names: post.names } : null
}

function openedPage(item: Record<string, unknown>, found: boolean): Original | null {
  const { sourceText, publishedAt } = item
  if (typeof sourceText !== 'string' || !sourceText.trim() || sourceText.length > 10000) return null
  return {
    url: item.url, origin: found ? 'web_search' : 'owner_link', publishedAt: typeof publishedAt === 'string' ? publishedAt : null,
    text: ResearchRead.seal(sourceText), names: []
  }
}

const statedNames = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((name): name is string => typeof name === 'string' && name.length < 100).slice(0, 30) : []

type Described = Record<string, unknown> & { summary: string; relevance: string }

/** A find says what was told and why it answers the question; without either it is no story. */
function described(item: unknown): item is Described {
  return isRecord(item) && typeof item.summary === 'string' && typeof item.relevance === 'string' &&
    Boolean(scrubText(item.summary, 500) && scrubText(item.relevance, 240))
}

/** The address of a find; an answer about a link must be about that very link. */
function findAddress(url: unknown, source: SearchSource): { url: string; address: string } | null {
  const address = canonicalAddress(url)
  if (typeof url !== 'string' || !address) return null
  return source.kind === 'link' && address !== canonicalAddress(source.url) ? null : { url, address }
}

function readFind(item: unknown, { source, channel, posts, found }: ReadingContext): { address: string; story: EvidenceInput } | null {
  if (!described(item)) return null
  const original = posts ? suppliedPost(item, posts) : openedPage(item, found)
  const at = original && findAddress(original.url, source)
  if (!at) return null
  const labels = readLabels(item)
  return {
    address: at.address,
    story: {
      url: at.url, origin: original.origin,
      channelId: channel?.id, channel: channel?.target ?? new URL(at.url).hostname.replace(/^www\./, ''),
      publishedAt: original.publishedAt,
      summary: item.summary, relevance: item.relevance, region: statedRegion(item.region),
      names: [...statedNames(item.names), ...original.names, ...childNames(item.summary), ...childNames(item.relevance)], source: original.text,
      ...(labels ? Object.fromEntries(EVIDENCE_FIELDS.map((field) => [field, item[field]])) : {}),
      labels
    }
  }
}

/** The stories of an answer, one for each address. `complete` is false when a find was left out: it was unusable, or there were too many. */
function readFinds(finds: unknown[], context: ReadingContext): { items: EvidenceInput[]; complete: boolean } {
  const stories = new Map<string, EvidenceInput>()
  const limit = context.posts?.length ?? 12
  let complete = finds.length <= limit
  for (const item of finds.slice(0, 50)) {
    if (stories.size >= limit) break
    const read = readFind(item, context)
    if (read) stories.set(read.address, read.story)
    else complete = false
  }
  return { items: [...stories.values()], complete }
}

export function readBatch(raw: unknown, context: ReadingContext): Parsed<Batch> {
  if (!isRecord(raw) || !Array.isArray(raw.finds)) return { ok: false, error: 'Return an object with a finds array.' }
  const { source, posts, found } = context
  const { items, complete } = readFinds(raw.finds, context)
  // Access states for connected posts come only from the connector, never from the extractor.
  const stated = posts ? undefined : statedIssue(raw.issue)
  const community = found && source.kind === 'link' ? { community: communityAddress(raw.community, source.url) } : {}
  return { ok: true, value: { items, issue: stated ?? (complete ? undefined : 'failed'), ...community } }
}
