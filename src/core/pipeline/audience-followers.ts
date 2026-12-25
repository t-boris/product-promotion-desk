// The followers of a channel's account, read by the AI on the account's own profile in the account's browser.
import { handleFromProfileUrl, handleKey } from '../../shared/people'
import { platformLabel } from '../../shared/post-format'
import type { Channel } from '../../shared/types'
import { FOLLOWERS_LIST_LABEL, FOLLOWERS_MAX, FOLLOWERS_MAX_CALLS, FOLLOWERS_PRESS_LABEL, type PeopleBatch, type PeopleSetup, type PersonRead } from '../browser-agent/audience'
import { FOLLOWERS_NOT_OPENED, FOLLOWERS_OPENED_BY_PRESS, FOLLOWERS_PRESS_REASON, type FollowersPressOutcome } from '../browser-agent/followers-press'
import { openProblem } from '../browser-agent/watch'
import { saveNotRun, startReading, verdictOf, type BrowserReading, type PeopleTask, type Verdict } from './audience-mission'
import { channelNameOf, followersAddress } from './audience-ways'
import type { PeopleBook } from './people-book'

/** The people of one reading, handed to the book as the AI records them. */
class FollowersSeen {
  private readonly people = new Map<string, PersonRead>()
  private end = false
  private over = false

  constructor(
    private readonly book: PeopleBook,
    private readonly channel: Channel,
    private readonly at: string
  ) {}

  get size(): number {
    return this.people.size
  }

  readonly record = (batch: PeopleBatch): { stored: number; refused?: string[] } => {
    const fresh: PersonRead[] = []
    for (const person of batch.people) {
      const key = handleKey(person.handle)
      if (this.people.has(key)) continue
      if (this.people.size >= FOLLOWERS_MAX) {
        this.over = true
        break
      }
      this.people.set(key, person)
      fresh.push(person)
    }
    // Kept as they come, so a reading that is cut short keeps what it read. Nobody is taken for gone here: that needs the whole list.
    if (fresh.length > 0) this.book.followers(this.channel, fresh, this.at, false)
    if (batch.end) this.end = true
    return { stored: fresh.length, ...(this.over ? { refused: [`This reading keeps at most ${FOLLOWERS_MAX} people and has them. Call report_result now.`] } : {}) }
  }

  /**
   * Tells the book when this was the whole list, and only then: somebody was read, the application saw the list's end, and the reading stayed under
   * its limit. A reading in which nobody was recorded is never the whole list: an empty one would take everybody for gone.
   */
  settle(): boolean {
    const complete = this.people.size > 0 && this.end && !this.over
    if (complete) this.book.followers(this.channel, [...this.people.values()], this.at, true)
    return complete
  }
}

type ListPress = NonNullable<PeopleSetup['listPress']>

/**
 * Where the list opens only by a press (Instagram), the one place is the account's own profile, and the application presses the count of followers
 * there itself, once: the profile is the page the own-page rule took for the owner's, and its handle is what the address must be. Undefined elsewhere.
 */
function listPressOf({ core, channel }: BrowserReading, profileUrl: string, pressed: (outcome: FollowersPressOutcome) => void): ListPress | undefined {
  const handle = FOLLOWERS_OPENED_BY_PRESS.has(channel.platform) ? handleFromProfileUrl(channel.platform, profileUrl) : null
  if (handle === null) return undefined
  return {
    place: 1,
    handle,
    done: (outcome) => {
      pressed(outcome)
      if (outcome.opened) core.log.info('people', `Opened the followers list on ${platformLabel(channel.platform)} for ${channelNameOf(channel)}.`, channel.id)
      else core.log.warn('people', `The followers list did not open on ${platformLabel(channel.platform)} for ${channelNameOf(channel)}: ${FOLLOWERS_PRESS_REASON[outcome.reason]}.`, channel.id)
    }
  }
}

/** The pages the AI may start from. */
function placesOf({ channel, how }: BrowserReading, profileUrl: string, byPress: boolean): PeopleTask['places'] {
  if (byPress) return [{ label: `${FOLLOWERS_PRESS_LABEL}, ${channelNameOf(channel)}`, url: profileUrl }]
  // Elsewhere: the list's own address first, where the application knows it; the profile after it, for the link that leads to the list.
  const direct = followersAddress(channel.platform, profileUrl)
  const profile = { label: `The account's own profile, ${channelNameOf(channel)}`, url: profileUrl }
  return direct && openProblem(direct, how.hosts ?? []) === null ? [{ label: FOLLOWERS_LIST_LABEL, url: direct }, profile] : [profile]
}

export async function readFollowersInBrowser(reading: BrowserReading): Promise<Verdict> {
  const book = reading.core.services.people?.book
  if (!book) return { tried: false, problem: '' }
  const release = book.hold()
  try {
    return await readList(reading, book)
  } finally {
    release()
  }
}

async function readList(reading: BrowserReading, book: PeopleBook): Promise<Verdict> {
  const { core, channel } = reading
  const at = core.clock.now().toISOString()
  const seen = new FollowersSeen(book, channel, at)
  const profileUrl = reading.how.profileUrl as string
  let pressFailed = false
  const listPress = listPressOf(reading, profileUrl, (outcome) => {
    pressFailed = !outcome.opened
  })
  const outcome = await startReading(reading, {
    places: placesOf(reading, profileUrl, listPress !== undefined),
    posts: [],
    maxCalls: FOLLOWERS_MAX_CALLS,
    people: { kind: 'followers', record: seen.record, ...(listPress ? { listPress } : {}) }
  })
  if ('tried' in outcome) {
    saveNotRun(reading, outcome, { followers_tried_at: at })
    return outcome
  }
  const said = verdictOf(channel, outcome, seen.size, 'followers')
  if (!said.tried) return said
  keepResult(reading, seen, at)
  // The application's press did not open the list and nobody was read: that is said in the application's own words, whatever the AI reported.
  // What the site itself stopped the reading with (a sign-in, a human check, "try later") is said first, as ever.
  return pressFailed && seen.size === 0 && said.blocks !== true ? { tried: true, problem: FOLLOWERS_NOT_OPENED } : said
}

/** What the row of the channel says of a reading that ran: who was seen, and whether that was the whole list. */
function keepResult({ core, rows, channel }: BrowserReading, seen: FollowersSeen, at: string): void {
  const complete = seen.settle()
  if (seen.size === 0) {
    rows.save(channel.id, { followers_tried_at: at, followers_complete: 0 })
    return
  }
  rows.save(channel.id, { followers_tried_at: at, followers_read_at: at, followers_seen: seen.size, followers_complete: complete ? 1 : 0 })
  core.log.info('people', `The AI read ${seen.size} follower(s) of ${channelNameOf(channel)}${complete ? '' : ' (not the whole list)'}.`, channel.id)
}
