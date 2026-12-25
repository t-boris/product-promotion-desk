// Who liked the posts the owner sent through the application, read by the AI from each post's own page in the account's browser.
import { handleKey } from '../../shared/people'
import type { Channel, SendAction } from '../../shared/types'
import { LIKERS_MAX_CALLS, LIKERS_MAX_PER_POST, LIKES_LIST_LABEL, type PeopleBatch, type PersonRead } from '../browser-agent/audience'
import { canonicalWatchUrl, openProblem } from '../browser-agent/watch'
import type { Core } from '../core'
import { saveNotRun, startReading, verdictOf, type BrowserReading, type PeopleTask, type Verdict } from './audience-mission'
import { channelNameOf, likersAddress } from './audience-ways'
import type { PeopleBook } from './people-book'

const letters = (text: string): string => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** A post whose likes are read. `n` is its number in the brief, from 1. */
interface LikedPost {
  n: number
  url: string
  sentAt: string
  /** The whole text that was sent. */
  sent: string
  /** What the post is called in the list of people. */
  title: string
  /** The first words, for the brief. */
  text: string
}

function likedPost(core: Core, action: SendAction, n: number): LikedPost {
  const draft = core.repos.draft(action.draftId)
  const words = (draft.title?.trim() || draft.text.trim().split('\n')[0] || '').trim()
  return {
    n,
    url: action.resultUrl as string,
    sentAt: action.completedAt as string,
    sent: draft.text,
    title: words.length > 90 ? `${words.slice(0, 89)}…` : words,
    text: [draft.title?.trim(), draft.text.trim()].filter(Boolean).join(' / ').slice(0, 260)
  }
}

/** The people of one reading by post, handed to the book as the AI records them. */
class LikersSeen {
  /** The people kept for each post, in the order of the brief. */
  private readonly kept: Set<string>[]
  total = 0

  constructor(
    private readonly book: PeopleBook,
    private readonly channel: Channel,
    private readonly posts: LikedPost[],
    private readonly hosts: string[],
    private readonly at: string
  ) {
    this.kept = posts.map(() => new Set<string>())
  }

  /** How many posts somebody was read for. */
  get postsRead(): number {
    return this.kept.filter((set) => set.size > 0).length
  }

  readonly record = (batch: PeopleBatch): { stored: number; refused?: string[] } => {
    const post = batch.post === null ? undefined : this.posts[batch.post - 1]
    if (!post) return { stored: 0, refused: ['post must be the number of a post of your brief.'] }
    if (!isPageOf(post, batch.pages, this.hosts)) {
      return { stored: 0, refused: [`Post ${post.n}: the application did not see that post on the page you are on, nor on the page you opened this one from, so these likes were not kept. Open the post with watch_open and its place number, open its list of likes from there, and record again.`] }
    }
    const { fresh, over } = this.newFor(post, batch.people)
    if (fresh.length > 0) this.book.liked(this.channel, { url: post.url, title: post.title }, fresh, this.at)
    this.total += fresh.length
    return { stored: fresh.length, ...(over ? { refused: [`Post ${post.n}: at most ${LIKERS_MAX_PER_POST} people are kept for one post, and they are. Go to the next post, or call report_result.`] } : {}) }
  }

  /** The people not kept for the post yet, up to its limit; `over`: there were more than the limit. */
  private newFor(post: LikedPost, people: PersonRead[]): { fresh: PersonRead[]; over: boolean } {
    const have = this.kept[post.n - 1] as Set<string>
    const fresh: PersonRead[] = []
    for (const person of people) {
      const key = handleKey(person.handle)
      if (have.has(key)) continue
      if (have.size >= LIKERS_MAX_PER_POST) return { fresh, over: true }
      have.add(key)
      fresh.push(person)
    }
    return { fresh, over: false }
  }
}

/** Each post's own page, then the address of its list of likes where the application can build it. */
function placesOf(platform: string, posts: LikedPost[], hosts: string[]): PeopleTask['places'] {
  return [
    ...posts.map((post) => ({ label: `Post ${post.n}`, url: post.url })),
    ...posts.flatMap((post) => {
      const list = likersAddress(platform, post.url)
      return list && openProblem(list, hosts) === null ? [{ label: `${LIKES_LIST_LABEL} ${post.n}`, url: list }] : []
    })
  ]
}

export async function readLikersInBrowser(reading: BrowserReading, actions: SendAction[]): Promise<Verdict> {
  const { core } = reading
  const book = core.services.people?.book
  if (!book) return { tried: false, problem: '' }
  const posts = actions.map((action, index) => likedPost(core, action, index + 1))
  const release = book.hold()
  try {
    return await readLists(reading, book, posts)
  } finally {
    release()
  }
}

async function readLists(reading: BrowserReading, book: PeopleBook, posts: LikedPost[]): Promise<Verdict> {
  const { core, rows, channel } = reading
  const at = core.clock.now().toISOString()
  const hosts = reading.how.hosts ?? []
  const seen = new LikersSeen(book, channel, posts, hosts, at)
  const outcome = await startReading(reading, {
    places: placesOf(channel.platform, posts, hosts),
    posts: posts.map(({ n, sentAt, text, url }) => ({ n, sentAt, text, url })),
    maxCalls: LIKERS_MAX_CALLS,
    people: { kind: 'likers', record: seen.record }
  })
  if ('tried' in outcome) {
    saveNotRun(reading, outcome, { likes_tried_at: at })
    return outcome
  }
  const verdict = verdictOf(channel, outcome, seen.total, 'likers')
  if (!verdict.tried) return verdict
  rows.save(channel.id, { likes_tried_at: at, ...(seen.total > 0 ? { likes_read_at: at } : {}) })
  if (seen.total > 0) core.log.info('people', `The AI read ${seen.total} like(s) under ${seen.postsRead} post(s) of ${channelNameOf(channel)}.`, channel.id)
  return verdict
}

/**
 * Whether one of the pages the application saw is the post: its address is the post's own (or a page under it, as a list of likes is), or the text
 * the application read there holds the first words of what was sent. An address that names its post in a query, and a sent text too short to tell
 * by, prove nothing.
 */
export function isPageOf(post: { url: string; sent: string }, pages: readonly { url: string; body: string | null }[], hosts: string[]): boolean {
  const own = canonicalWatchUrl(post.url, hosts)
  const named = own !== null && !/\.php$/i.test(own) && new URL(own).pathname.split('/').filter(Boolean).length >= 2
  const probe = letters(post.sent).slice(0, 24)
  return pages.some((page) => (named && (page.url === own || page.url.startsWith(`${own}/`))) || (probe.length >= 12 && page.body !== null && letters(page.body).includes(probe)))
}
