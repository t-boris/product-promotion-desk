// A series of the Studio (DEC-103): several posts from one session laid on dates. The owner chooses the angles, the channels, the rhythm and the
// first day, sees every post with its time before anything is made, and then the AI writes them one after another as drafts. A planned time on a
// draft sends nothing: each draft waits for the owner's own approval in Posts, as every post does.
//
// What is plain arithmetic is here, so the window shows the preview and the core checks the same rows: where each post falls (`planSeries`), what
// is wrong with a row the owner moved (`seriesRowProblems`), and what an idea's posts brought (`resultsOf`).

import { formOf } from './post-format'
import { postTypeOfPlatform } from './quick-post'
import { SLOT_LEAD_MS, nextFreeSlot, type PostingSlot } from './schedule'
import { MAX_POST_ABOUT, postAbout, type AngleFormat, type AngleUse, type PostOrigin, type StudioMaterial } from './studio'
import { isVideoMime, type Id, type IsoTime, type OpportunityState } from './types'

export const SERIES_ANGLES_MIN = 2
export const SERIES_ANGLES_MAX = 10
/** The most posts one series makes: each is one call of the AI. */
export const SERIES_POSTS_MAX = 30

/** How far apart the posts of a channel are laid. */
export const SERIES_RHYTHMS = ['daily', 'every_2_days', 'twice_a_week', 'weekly'] as const
export type SeriesRhythm = (typeof SERIES_RHYTHMS)[number]
export const SERIES_RHYTHM_DEFAULT: SeriesRhythm = 'every_2_days'

/** The time of day a post takes on a channel that has no posting times of its own (minutes after midnight, local). */
export const SERIES_FALLBACK_MINUTE = 10 * 60
const EVERY_DAY: PostingSlot[] = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, minute: SERIES_FALLBACK_MINUTE }))

/** How many days after the first day the post number `index` (from 0) is wanted. Twice a week alternates three and four days. */
export function rhythmOffset(rhythm: SeriesRhythm, index: number): number {
  if (rhythm === 'daily') return index
  if (rhythm === 'every_2_days') return index * 2
  if (rhythm === 'weekly') return index * 7
  return Math.floor(index / 2) * 7 + (index % 2) * 3
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** The local day of a moment, `YYYY-MM-DD`, in the computer's own time zone (the zone the posting times are kept in). */
export const dayKeyOf = (at: Date): string => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`

/** The start of a local day given as `YYYY-MM-DD`; null when it is not a day. */
export function dayStart(day: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof day === 'string' ? day.trim() : '')
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return dayKeyOf(date) === `${match[1]}-${match[2]}-${match[3]}` ? date : null
}

/** The day after `now`, the first day a new series is offered. */
export const tomorrowOf = (now: Date): string => dayKeyOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))

/** A channel a series can be laid on: its posting times, and the planned times its unsent items already hold. */
export interface SeriesChannel {
  id: Id
  name: string
  platform: string
  /** The language its posts are written in, as the channel's settings say it. */
  language: string
  slots: PostingSlot[]
  taken: IsoTime[]
}

/** One post of a series before it is made: an angle on a channel at a time. */
export interface SeriesRow {
  angleId: Id
  channelId: Id
  at: IsoTime
}

export const seriesRowKey = (row: Pick<SeriesRow, 'angleId' | 'channelId'>): string => `${row.angleId}:${row.channelId}`

/**
 * Where the posts of a series fall: every angle on every channel, the angles one rhythm step apart. Each time is the channel's own next free
 * posting time on or after the wanted day (a channel without posting times takes 10:00), never a time an unsent item of the channel holds, and
 * never a second post of the series on one day of one channel: a channel that posts only on Mondays gets its posts on successive Mondays.
 * A time that cannot be found within a year leaves the post out. The rows come in the order they would go out.
 */
export function planSeries(input: { angleIds: readonly Id[]; channels: readonly SeriesChannel[]; rhythm: SeriesRhythm; firstDay: string; now: Date }): SeriesRow[] {
  const first = dayStart(input.firstDay)
  if (!first) return []
  const rows: SeriesRow[] = []
  for (const channel of input.channels) {
    const slots = channel.slots.length > 0 ? channel.slots : EVERY_DAY
    const held = [...channel.taken]
    let after: Date | null = null
    input.angleIds.forEach((angleId, index) => {
      const wanted = new Date(first.getFullYear(), first.getMonth(), first.getDate() + rhythmOffset(input.rhythm, index))
      const start: Date = after !== null && after.getTime() > wanted.getTime() ? after : wanted
      // The search starts a moment before the day does, so a posting time at midnight is not lost to the lead the search keeps from "now".
      const from = new Date(Math.max(input.now.getTime(), start.getTime() - SLOT_LEAD_MS))
      const at = nextFreeSlot(slots, held, from)
      if (!at) return
      held.push(at.toISOString())
      after = new Date(at.getFullYear(), at.getMonth(), at.getDate() + 1)
      rows.push({ angleId, channelId: channel.id, at: at.toISOString() })
    })
  }
  const order = new Map(input.channels.map((channel, index) => [channel.id, index]))
  return rows.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (order.get(a.channelId) ?? 0) - (order.get(b.channelId) ?? 0))
}

/**
 * What stops a row: its time is not a time, has passed, is held by another unsent item of the channel, or shares a day of the channel with another
 * row; or its channel makes picture posts and the session has no picture and no video to make one with.
 */
export type SeriesRowProblem = 'invalid' | 'past' | 'taken' | 'same_day' | 'no_media'

/**
 * The problem of each row, in the rows' order; null for a row that can be made as it is. `lacksMedia` says of a row that its post cannot be
 * made for want of a picture or a video (`seriesAttachments`); a time that is wrong is said first.
 */
export function seriesRowProblems(rows: readonly SeriesRow[], channels: readonly Pick<SeriesChannel, 'id' | 'taken'>[], now: Date, lacksMedia: (row: SeriesRow) => boolean = () => false): (SeriesRowProblem | null)[] {
  const taken = new Map(channels.map((channel) => [channel.id, new Set(channel.taken.map((at) => Date.parse(at)))]))
  const days = new Map<string, number>()
  const dayOf = (row: SeriesRow): string => `${row.channelId}|${dayKeyOf(new Date(row.at))}`
  for (const row of rows) if (!Number.isNaN(Date.parse(row.at))) days.set(dayOf(row), (days.get(dayOf(row)) ?? 0) + 1)
  return rows.map((row) => {
    const ms = Date.parse(row.at)
    if (Number.isNaN(ms)) return 'invalid'
    if (ms < now.getTime() + SLOT_LEAD_MS) return 'past'
    if (taken.get(row.channelId)?.has(ms)) return 'taken'
    if ((days.get(dayOf(row)) ?? 0) > 1) return 'same_day'
    return lacksMedia(row) ? 'no_media' : null
  })
}

/** The problem of a row in words, as the preview and the core's refusal say it. */
export const SERIES_PROBLEM_WORDS: Record<SeriesRowProblem, string> = {
  invalid: 'Set a date and a time.',
  past: 'This time has passed.',
  taken: 'Another post of this channel is planned for this time.',
  same_day: 'Two posts of the series are on one day in this channel.',
  no_media: 'A picture post needs one picture or one video, and the session has none. Add one to the material, or remove this row.'
}

// ───────────────────────────── the files a post of a series carries ─────────────────────────────

/** A picture or a video of the session's material that a post can carry. */
export interface SeriesFile {
  mediaId: Id
  name: string
  mime: string
}

type MaterialFile = Pick<StudioMaterial, 'id' | 'kind' | 'media'>
const fileOf = (item: MaterialFile): SeriesFile | null => (item.media && (item.kind === 'picture' || item.kind === 'video') ? { mediaId: item.media.id, name: item.media.name, mime: item.media.mime } : null)

/** The pictures and videos of a session, in its order (a recording, a note and a document are never a part of a post). */
export const sessionFiles = (materials: readonly MaterialFile[]): SeriesFile[] => materials.flatMap((item) => fileOf(item) ?? [])

/** The files an angle names that a post can carry, in the order the angle names them, each once. */
export function usedFiles(uses: readonly Pick<AngleUse, 'materialId'>[], materials: readonly MaterialFile[]): SeriesFile[] {
  const files: SeriesFile[] = []
  for (const use of uses) {
    const item = materials.find((material) => material.id === use.materialId)
    const file = item ? fileOf(item) : null
    if (file && !files.some((known) => known.mediaId === file.mediaId)) files.push(file)
  }
  return files
}

/** Whether a post on this platform cannot be saved without a picture or a video: a picture post is one of them and a caption. */
export const needsMedia = (platform: string): boolean => postTypeOfPlatform(platform) === 'quick'

/**
 * Which files go into the post of an angle on this platform, by the rules of the platform's form. A picture post is one picture or one video: the
 * first file the angle names, else what the post form itself starts such a post with (the session's first video, else its first picture), because
 * a picture post cannot be saved without one. An article takes only what its angle names: the pictures its platform takes, up to its limit; a
 * video goes alone, where the platform needs one or the angle names no picture.
 */
export function seriesAttachments(platform: string, used: readonly SeriesFile[], session: readonly SeriesFile[]): SeriesFile[] {
  if (needsMedia(platform)) {
    const one = used[0] ?? session.find((file) => isVideoMime(file.mime)) ?? session[0]
    return one ? [one] : []
  }
  const form = formOf(platform)
  const pictures = form.pictures === 'none' ? [] : used.filter((file) => !isVideoMime(file.mime)).slice(0, form.maxPictures)
  const video = form.videos === 'none' || form.maxVideos < 1 ? [] : used.filter((file) => isVideoMime(file.mime)).slice(0, 1)
  if (form.videos === 'required') return video
  return pictures.length > 0 ? pictures : video
}

/**
 * What a writer of the post form is told a post of a series is about: the idea and the angle (`postAbout`), and after them the other angles of the
 * series, so that the posts do not repeat each other. As many of the other angles as fit the writers' limit are named; the idea and the angle are
 * never cut for them.
 */
export function seriesAbout(origin: PostOrigin, others: readonly string[]): string {
  const base = postAbout(origin)
  let line = base
  const named: string[] = []
  for (const title of others.map((other) => other.trim()).filter((other) => other !== '')) {
    const next = `${base} This post is one of a series; the other posts of the series are about: ${[...named, title].join('; ')}. This post keeps to its own angle and does not retell theirs.`
    if (next.length > MAX_POST_ABOUT) break
    named.push(title)
    line = next
  }
  return line
}

// ───────────────────────────── a kept series ─────────────────────────────

/** Where a post of a series stands in the making: it waits its turn, the AI writes it, the draft is made, it failed, or the owner stopped the series before it. */
export const SERIES_POST_STATES = ['waiting', 'writing', 'done', 'failed', 'stopped'] as const
export type SeriesPostState = (typeof SERIES_POST_STATES)[number]

/** What became of a post after it was made, read from the post itself. */
export interface PostStanding {
  state: OpportunityState
  /** The planned time, while the post has one. */
  scheduledAt: IsoTime | null
  /** When it was published; null until then. */
  sentAt: IsoTime | null
}

export interface SeriesPost {
  id: Id
  angleId: Id | null
  angleTitle: string
  format: AngleFormat | null
  channelId: Id
  channel: string
  platform: string
  plannedAt: IsoTime
  state: SeriesPostState
  /** Why it failed, in words; null otherwise. */
  error: string | null
  /** The draft that was made, to find it in Posts; null until it is, and when it was deleted since. */
  opportunityId: Id | null
  standing: PostStanding | null
}

export interface StudioSeries {
  id: Id
  sessionId: Id
  rhythm: SeriesRhythm
  firstDay: string
  createdAt: IsoTime
  /** The AI is writing its posts now. */
  running: boolean
  posts: SeriesPost[]
}

/** What the panel of a new series is given besides the session: the channels of the product that can take posts. */
export interface SeriesOptions {
  channels: SeriesChannel[]
}

// ───────────────────────────── an idea's posts and what they brought ─────────────────────────────

export interface PostNumbers {
  likes: number | null
  comments: number | null
  views: number | null
}

/** One version of a post made from an idea: the post on one channel. */
export interface IdeaPostVersion extends PostStanding {
  opportunityId: Id
  channel: string
  /** The angle it was made from, when it was made from one that is still kept. */
  angle: string | null
  /** The latest numbers read from its site; null while none were read. */
  numbers: PostNumbers | null
}

/** What the sent posts of an idea brought together. A number is null when no sent post has it. */
export interface IdeaResults extends PostNumbers {
  sent: number
}

const sum = (values: (number | null)[]): number | null => {
  const known = values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
  return known.length > 0 ? known.reduce((total, value) => total + value, 0) : null
}

/** The summary of an idea's posts: how many versions were sent and what they brought; null while none was sent. */
export function resultsOf(posts: readonly { versions: readonly Pick<IdeaPostVersion, 'state' | 'numbers'>[] }[]): IdeaResults | null {
  const sent = posts.flatMap((post) => post.versions).filter((version) => version.state === 'confirmed')
  if (sent.length === 0) return null
  return { sent: sent.length, likes: sum(sent.map((v) => v.numbers?.likes ?? null)), comments: sum(sent.map((v) => v.numbers?.comments ?? null)), views: sum(sent.map((v) => v.numbers?.views ?? null)) }
}
