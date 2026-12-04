// What the series panel, the list of series and the posts of an idea say and decide, apart from their components so that it is tested as text
// (src/main/studio-series-view.test.ts). The arithmetic of where posts fall is in shared/studio-series.ts; this file only words it for the owner.

import { shortCount } from '../../../../shared/post-numbers'
import type { StudioAngle, StudioSessionDetail } from '../../../../shared/studio'
import {
  SERIES_ANGLES_MAX,
  SERIES_ANGLES_MIN,
  SERIES_POSTS_MAX,
  seriesRowKey,
  type IdeaResults,
  type PostNumbers,
  type PostStanding,
  type SeriesChannel,
  type SeriesPostState,
  type SeriesRhythm,
  type SeriesRow,
  type SeriesRowProblem
} from '../../../../shared/studio-series'
import { postStateOf } from '../posts/posts-filter'

export const RHYTHM_OPTIONS: readonly { id: SeriesRhythm; label: string }[] = [
  { id: 'daily', label: 'Every day' },
  { id: 'every_2_days', label: 'Every 2 days' },
  { id: 'twice_a_week', label: 'Twice a week' },
  { id: 'weekly', label: 'Once a week' }
]
export const rhythmLabel = (rhythm: SeriesRhythm): string => RHYTHM_OPTIONS.find((option) => option.id === rhythm)?.label ?? rhythm

/** How a row of a series being written is named. */
export const SERIES_STATE_LABEL: Record<SeriesPostState, string> = {
  waiting: 'Waiting',
  writing: 'Writing…',
  done: 'Draft made',
  failed: 'Failed',
  stopped: 'Not made'
}
export const SERIES_STATE_TONE: Record<SeriesPostState, 'neutral' | 'info' | 'good' | 'bad' | 'warn'> = { waiting: 'neutral', writing: 'info', done: 'good', failed: 'bad', stopped: 'warn' }

/** What the panel says under its preview, in the words the "Send at" control uses: a planned time sends nothing by itself. */
export const SERIES_DRAFTS_NOTE = 'These are drafts. Nothing is approved and nothing is sent from here: each draft waits for you in Posts.'

/** The angles a series can be made of: every angle of the session the owner did not drop, the kept ones first. */
export function seriesAngles(session: Pick<StudioSessionDetail, 'angles'>): StudioAngle[] {
  const live = session.angles.filter((angle) => angle.status !== 'dropped')
  return [...live.filter((angle) => angle.status === 'kept'), ...live.filter((angle) => angle.status !== 'kept')]
}

/** The angles ticked when the panel opens: the kept ones, ten at most. */
export const defaultAngleIds = (session: Pick<StudioSessionDetail, 'angles'>): string[] =>
  session.angles
    .filter((angle) => angle.status === 'kept')
    .slice(0, SERIES_ANGLES_MAX)
    .map((angle) => angle.id)

/** The channels ticked when the panel opens: those on a platform one of the ticked angles names. */
export function defaultChannelIds(channels: readonly Pick<SeriesChannel, 'id' | 'platform'>[], angles: readonly Pick<StudioAngle, 'platforms'>[]): string[] {
  const named = new Set(angles.flatMap((angle) => angle.platforms))
  return channels.filter((channel) => named.has(channel.platform)).map((channel) => channel.id)
}

/** Why "Plan a series" cannot be pressed, or null. */
export function planOffReason(session: Pick<StudioSessionDetail, 'angles'>): string | null {
  return seriesAngles(session).length < SERIES_ANGLES_MIN ? 'A series needs at least two angles. Ask the AI for angles first.' : null
}

/** The rows of the preview: the plan, without the rows the owner removed and with the times the owner set. */
export function previewRows(plan: readonly SeriesRow[], edits: Readonly<Record<string, string>>, removed: readonly string[]): SeriesRow[] {
  return plan.filter((row) => !removed.includes(seriesRowKey(row))).map((row) => ({ ...row, at: edits[seriesRowKey(row)] ?? row.at }))
}

/** Why the drafts cannot be made yet, or null. `problems`: one entry per row (shared/studio-series.ts). */
export function makeOffReason(input: { angleCount: number; channelCount: number; rows: readonly SeriesRow[]; problems: readonly (SeriesRowProblem | null)[] }): string | null {
  if (input.angleCount < SERIES_ANGLES_MIN) return 'Tick at least two angles.'
  if (input.angleCount > SERIES_ANGLES_MAX) return 'Tick ten angles at most.'
  if (input.channelCount === 0) return 'Tick at least one channel.'
  if (input.rows.length > SERIES_POSTS_MAX) return 'A series makes at most 30 posts. Remove some rows, or untick a channel.'
  if (new Set(input.rows.map((row) => row.angleId)).size < SERIES_ANGLES_MIN) return 'The rows that are left are of one angle: a series is made of at least two.'
  if (input.problems.some((problem) => problem !== null)) return 'Fix the rows marked below first.'
  return null
}

export const makeLabel = (count: number): string => (count === 1 ? 'Make 1 draft' : `Make ${count} drafts`)
export const seriesTitle = (count: number): string => `Series (${count})`

const pad = (n: number): string => String(n).padStart(2, '0')

/** A time as a "date and time" field holds it, in the computer's own zone; empty for what is not a time. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** What a "date and time" field holds, as a time; what is not a time is kept as it is, so the row says "Set a date and a time". */
export function fromLocalInput(value: string): string {
  const d = new Date(value)
  return value === '' || Number.isNaN(d.getTime()) ? value : d.toISOString()
}

/** Where a post stands, in the words of the Posts screen; `at` is the time the words are about, shown after them. */
export function standingOf(standing: PostStanding): { label: string; at: string | null } {
  switch (postStateOf(standing.state, standing.scheduledAt)) {
    case 'sent':
      return { label: standing.sentAt ? 'Sent on' : 'Sent', at: standing.sentAt }
    case 'scheduled':
      return { label: 'Scheduled for', at: standing.scheduledAt }
    case 'approved':
      return { label: 'Approved', at: null }
    case 'deleted':
      return { label: 'Deleted', at: null }
    default:
      // A draft with a time is not scheduled: it goes out only once the owner approves it.
      return standing.scheduledAt ? { label: 'Draft, planned for', at: standing.scheduledAt } : { label: 'Draft', at: null }
  }
}

/** The numbers a site shows, one part each ("31 likes"); a number the site does not show is left out. */
export function numberParts(numbers: PostNumbers): string[] {
  const parts: string[] = []
  if (numbers.likes !== null) parts.push(`${shortCount(numbers.likes)} ${numbers.likes === 1 ? 'like' : 'likes'}`)
  if (numbers.comments !== null) parts.push(`${shortCount(numbers.comments)} ${numbers.comments === 1 ? 'comment' : 'comments'}`)
  if (numbers.views !== null) parts.push(`${shortCount(numbers.views)} ${numbers.views === 1 ? 'view' : 'views'}`)
  return parts
}

/** What the sent posts of an idea brought, one part each: "2 sent", "31 likes", "4 comments". */
export const resultParts = (results: IdeaResults): string[] => [`${results.sent} sent`, ...numberParts(results)]
