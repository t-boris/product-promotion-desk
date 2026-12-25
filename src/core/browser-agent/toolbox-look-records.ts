// The record tools of the missions that only look: each checks what the AI handed over against what the pages showed, gives it to the flow, and says
// what was stored and what was refused. Nothing here sends anything, or opens an opportunity or a draft.

import type { McpToolResult } from '../mcp/protocol'
import { readPeopleItems, type PeopleBatch, type PeopleSetup } from './audience'
import { readNumberItems, type PostNumbersItem } from './post-numbers'
import { readResearchTopics } from './research'
import { counted, fail, ok } from './toolbox-answers'
import type { LookMemory } from './toolbox-look-memory'
import type { LookPages } from './toolbox-look-pages'
import type { MissionPage } from './toolbox-page'
import { canonicalWatchUrl, readWatchItems } from './watch'

export class LookRecords {
  constructor(
    private readonly mission: MissionPage,
    private readonly memory: LookMemory,
    private readonly pages: LookPages
  ) {}

  /** Stores the posts the AI judged, and says how many were stored, were known already or were refused (and why). Nothing here can open an opportunity or a draft. */
  posts(raw: unknown): McpToolResult {
    const watch = this.mission.deps.watch
    if (!watch) return fail('There is no tool called "watch_record" in this mission.')
    this.memory.recording()
    const room = watch.maxFindings - this.memory.recorded
    if (room <= 0) return fail(`This check has recorded all ${watch.maxFindings} posts it may. Call report_result now.`)
    const read = readWatchItems(raw, this.mission.deps.hosts, this.memory.picturesShown, this.memory.numbersShown, this.memory.bodiesShown)
    if ('error' in read) return fail(read.error)
    const items = read.items.slice(0, room)
    const done = items.length > 0 ? watch.record(items) : { stored: 0, known: 0 }
    const refused = [...read.refused, ...(done.refused ?? [])]
    return this.noted(done, refused, { one: 'post', left: read.items.length - items.length, limit: `${watch.maxFindings} posts for this check` })
  }

  /** Keeps the topics the AI saw for the owner's screen, and says how many were kept, were known already or were refused (and why). Nothing here stores or sends anything. */
  topics(raw: unknown): McpToolResult {
    const research = this.mission.deps.research
    if (!research) return fail('There is no tool called "research_record" in this mission.')
    this.memory.recording()
    const room = research.maxTopics - this.memory.recorded
    if (room <= 0) return fail(`This search has recorded all ${research.maxTopics} topics it may. Call report_result now.`)
    const read = readResearchTopics(raw, this.mission.deps.hosts)
    if ('error' in read) return fail(read.error)
    const topics = read.topics.slice(0, room)
    const done = topics.length > 0 ? research.record(topics) : { stored: 0, known: 0 }
    return this.noted(done, read.refused, { one: 'topic', left: read.topics.length - topics.length, limit: `${research.maxTopics} topics for this search` })
  }

  /** What came of a record of posts or topics. `left`: how many did not fit under the `limit` of the mission. */
  private noted(done: { stored: number; known: number }, refused: string[], what: { one: string; left: number; limit: string }): McpToolResult {
    this.memory.recorded += done.stored
    const lines = [`Recorded ${counted(done.stored, what.one)}${done.known > 0 ? `; ${done.known} already known` : ''}.`, ...refused]
    if (what.left > 0) lines.push(`${what.left} more not recorded: the limit of ${what.limit} was reached. Call report_result.`)
    const none = done.stored + done.known === 0
    if (!none) this.mission.deps.say(`Noted ${counted(done.stored, what.one)}`)
    return none && refused.length > 0 ? fail(lines.join('\n')) : ok(lines.join('\n'))
  }

  /** Hands the numbers the AI read under the owner's own posts to the flow, and says how many posts were recorded or refused (and why). */
  numbers(raw: unknown): McpToolResult {
    const numbers = this.mission.deps.watch?.numbers
    if (!numbers) return fail('There is no tool called "numbers_record" in this mission.')
    this.memory.recording()
    const read = readNumberItems(raw, this.mission.deps.hosts, numbers.posts, this.memory.bodiesShown)
    if ('error' in read) return fail(read.error)
    this.addressFromPage(read.items)
    const done = read.items.length > 0 ? numbers.record(read.items) : { stored: 0 }
    return this.readOff(done.stored, `the numbers of ${counted(done.stored, 'post')}`, [...read.refused, ...(done.refused ?? [])])
  }

  /** What came of a record of numbers or people. `end`: what is said about the end of a list, and whether it was taken (then the call did something even with nobody stored). */
  private readOff(stored: number, what: string, refused: string[], end?: { line: string; taken: boolean }): McpToolResult {
    this.memory.recorded += stored
    const text = [`Recorded ${what}.`, ...refused, ...(end ? [end.line] : [])].join('\n')
    if (stored > 0) this.mission.deps.say(`Read ${what}`)
    return stored === 0 && !end?.taken && refused.length > 0 ? fail(text) : ok(text)
  }

  /**
   * One post recorded with no address while the AI is on the page of a post: it is that page's post, so the flow can check the page's own text
   * against what was sent and keep the address (the first live look recorded a post it had opened without naming its address).
   */
  private addressFromPage(items: PostNumbersItem[]): void {
    const only = items.length === 1 ? items[0] : undefined
    const here = this.here
    if (!only || only.url !== null || here === null || !this.memory.bodiesShown.has(here)) return
    only.url = here
    only.body = this.memory.bodiesShown.get(here) ?? null
  }

  /** The address of the page of the last look, as posts are known by it. */
  private get here(): string | null {
    return canonicalWatchUrl(this.mission.last?.url, this.mission.deps.hosts)
  }

  /**
   * Hands the people of a list to the flow. Each is taken by the link of their profile, and only a link a snapshot of this mission listed. `end` is the
   * AI's word and counts only when the application saw the end of the list itself (`PeopleList.keep`). Likes carry the pages the list can belong to, so the
   * flow gives them to a post only when the application saw that post there.
   */
  people(raw: unknown, post: number | null, end: boolean): McpToolResult {
    const people = this.mission.deps.watch?.people
    if (!people) return fail('There is no tool called "people_record" in this mission.')
    this.memory.recording()
    if (people.kind === 'likers' && !isPostOfBrief(post, people)) return fail(`post must be the number of a post of your brief, from 1 to ${people.posts}.`)
    const list = this.memory.people
    const read = readPeopleItems(raw, list.profilesShown, people.platform, this.mission.deps.hosts)
    if ('error' in read) return fail(read.error)
    const seenEnd = end && list.endSeen
    if (read.people.length > 0) list.recorded()
    const done = this.handOver(people, { people: read.people, post, end: seenEnd })
    return this.readOff(done.stored, counted(done.stored, 'person', 'people'), [...read.refused, ...(done.refused ?? [])], end ? { line: this.aboutTheEnd(seenEnd), taken: seenEnd } : undefined)
  }

  /** Nothing is handed over when nobody was read and the list did not end. Likes go with the post they are of and the pages they were seen on; followers are of the account, so they go with neither. */
  private handOver(setup: PeopleSetup, read: Omit<PeopleBatch, 'pages'>): { stored: number; refused?: string[] } {
    if (read.people.length === 0 && !read.end) return { stored: 0 }
    return setup.record(setup.kind === 'likers' ? { ...read, pages: this.pagesOfLikes() } : { ...read, post: null, pages: [] })
  }

  /** The page of the last look and the one it was opened from, each with the text of its post when it was shown. */
  private pagesOfLikes(): { url: string; body: string | null }[] {
    return [this.here, this.pages.openedFrom].filter((url): url is string => url !== null).map((url) => ({ url, body: this.memory.bodiesShown.get(url) ?? null }))
  }

  /** The answer to the AI's word that the list ended. */
  private aboutTheEnd(seen: boolean): string {
    if (seen) return 'The end of the list is noted.'
    return this.memory.people.screenSkipped
      ? 'The end of the list was not taken: a screen that listed new people was scrolled past with nobody recorded from it, so what was recorded is not the whole list. Go on; the list is kept as a part.'
      : 'The end of the list was not taken: it counts only when your last browser_scroll down did not move the list and the browser_snapshot after it listed nobody new. Scroll down, look again, and then say end.'
  }
}

const isPostOfBrief = (post: number | null, people: PeopleSetup): boolean => post !== null && Number.isInteger(post) && post >= 1 && post <= people.posts
