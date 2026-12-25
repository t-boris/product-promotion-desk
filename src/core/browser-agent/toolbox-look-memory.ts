// What a mission that only looks has been shown, and how much of it was saved. A record is checked against this, never against what the AI says.

import { renderPictures, type PageSnapshot } from './snapshot'
import { lookingAt, recordTool } from './toolbox-mode'
import { PeopleList } from './toolbox-people-list'
import type { ToolboxDeps } from './toolbox-types'
import { canonicalWatchUrl, postBodyText, type WatchStat } from './watch'

/** How many picture addresses a mission remembers it showed: a page shows a dozen, a look goes through a few hundred pages. */
const PICTURES_SHOWN_MAX = 400
const NUMBERS_SHOWN_MAX = 400
/** The most posts whose own text one mission keeps until it records them (each is at most `WATCH_BODY_MAX` characters). */
const BODIES_SHOWN_MAX = 60
/** A look that has taken this many snapshots without recording anything is reminded to save what it judged. */
const SNAPSHOTS_BEFORE_REMINDER = 3
/** When this few calls are left, a look is told so on every page it reads. */
const CALLS_LEFT_WARNING = 20

export class LookMemory {
  /** The picture addresses a snapshot listed for the AI: the only ones `watch_record` accepts as a post's pictures. */
  readonly picturesShown = new Set<string>()
  /** The numbers the pages showed for posts (comments, score), by the post's canonical address: what a recorded post is given, never what the AI says. */
  readonly numbersShown = new Map<string, { replies: number | null; score: number | null }>()
  /** The text of the posts whose own page was shown, by address: a post that is recorded after its page was seen keeps the text. */
  readonly bodiesShown = new Map<string, string>()
  readonly people: PeopleList
  /** How many findings were stored. */
  recorded = 0
  /** Snapshots a look has taken since it last recorded anything. */
  private snapshotsSinceRecord = 0

  constructor(private readonly deps: ToolboxDeps) {
    this.people = new PeopleList(deps)
  }

  /** Keeps what a snapshot shows the AI, and answers the pictures it is to be shown with it ('' for none). */
  keep(snapshot: PageSnapshot): string {
    this.snapshotsSinceRecord += 1
    const pictures = this.keepPictures(snapshot)
    this.keepNumbers(snapshot)
    this.keepBody(snapshot)
    this.people.keep(snapshot)
    return pictures
  }

  /** The AI called its record tool. */
  recording(): void {
    this.snapshotsSinceRecord = 0
  }

  /** A mission that looks at posts is also shown the pictures of the page, and only those addresses can be named in watch_record. */
  private keepPictures(snapshot: PageSnapshot): string {
    const pictures = lookingAt(this.deps) !== undefined && !this.deps.watch?.people ? renderPictures(snapshot) : ''
    if (pictures === '') return ''
    for (const picture of snapshot.pictures ?? []) if (this.picturesShown.size < PICTURES_SHOWN_MAX) this.picturesShown.add(picture.src)
    return pictures
  }

  /** Keeps the numbers a page shows for its posts, and hands them to the flow so the counts of posts it knows already are refreshed. Only a mission that looks at posts. */
  private keepNumbers(snapshot: PageSnapshot): void {
    if (lookingAt(this.deps) === undefined) return
    const fresh: WatchStat[] = []
    for (const { href, replies, score } of snapshot.stats ?? []) {
      const url = canonicalWatchUrl(href, this.deps.hosts)
      if (url === null) continue
      if (this.numbersShown.size < NUMBERS_SHOWN_MAX || this.numbersShown.has(url)) this.numbersShown.set(url, { replies, score })
      fresh.push({ url, replies, score })
    }
    if (fresh.length > 0) this.deps.watch?.recordStats?.(fresh)
  }

  /** Hands the text of the post this page is about to the flow, which keeps it only for the finding whose own address this page has. Only a mission that looks at posts. */
  private keepBody(snapshot: PageSnapshot): void {
    if (lookingAt(this.deps) === undefined || !snapshot.post) return
    const url = canonicalWatchUrl(snapshot.post.href, this.deps.hosts)
    if (url === null) return
    const text = postBodyText(snapshot.post.text)
    // A page that shows no text (it was not loaded yet) never wipes the text an earlier look at the same post gave.
    if (text !== '' || !this.bodiesShown.get(url)) {
      if (this.bodiesShown.size < BODIES_SHOWN_MAX || this.bodiesShown.has(url)) this.bodiesShown.set(url, text)
    }
    this.deps.watch?.recordBody?.({ url, text })
  }

  /** What a look is reminded of on the page it reads: to save what it judged, and how few calls are left. Nothing for a mission that does not only look. */
  reminders(callsLeft: number): string[] {
    if (!lookingAt(this.deps)) return []
    const record = recordTool(this.deps)
    const lines: string[] = []
    if (this.snapshotsSinceRecord >= SNAPSHOTS_BEFORE_REMINDER) lines.push(`You have looked at ${this.snapshotsSinceRecord} screens without recording anything. Call ${record} now with ${this.unsaved}`)
    if (callsLeft <= CALLS_LEFT_WARNING) {
      lines.push(`${callsLeft > 0 ? `Only ${callsLeft} tool call${callsLeft === 1 ? '' : 's'} left` : 'No tool call left'}: call ${record} with what you ${this.deps.watch?.people ? 'read' : 'judged'} and then report_result. After the last call nothing else works.`)
    }
    return lines
  }

  /** What the reminder asks to save, and what is lost otherwise, in the words of the look. */
  private get unsaved(): string {
    if (this.deps.watch?.people) return 'the people these screens listed, then go on: who is not recorded when the calls run out is lost.'
    if (this.deps.watch?.numbers) return 'the numbers you have read so far, then go on: what is not recorded when the calls run out is lost.'
    return 'what you judged so far (the irrelevant ones as "skip"), then go on: what is not recorded when the calls run out is lost.'
  }
}
