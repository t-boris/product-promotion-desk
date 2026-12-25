// A series of the Studio (DEC-103): several posts from one session laid on dates. The owner chose the angles, the channels and the times in the
// window (the preview is `planSeries`, shared with it); here the rows are checked again, kept, and written one after another.
//
// Decisions kept here:
//  - Every post is made through the handlers the post form itself calls: the caption writer for a picture channel, the post writer for the
//    others, then `publications.create` and `publications.schedule`. So a post of a series is a draft like any other: it is not approved, and its
//    planned time sends nothing until the owner approves it in Posts before that time.
//  - One call of the AI per post, one post at a time. A post that fails says why and the next one is written all the same.
//  - Stop lets the post being written finish (its words are already paid for) and leaves the rest unmade. What was made stays.
//  - A picture or a video goes into a post when its angle names it (`uses`). A picture post cannot be saved without one, so an angle that names
//    none gets what the post form itself starts such a post with (the session's first video, else its first picture); with no picture and no
//    video in the session it gets the card of the post form, with the headline the writer gave, drawn by the window (`CardRequests`).
//  - No draft is made empty (owner, 2026-12-04): every post has its text, its title or its card's headline where its channel has one, and the
//    AI's line about which picture or video would suit it, kept with the draft. A row that fails says why and can be written again alone.
//  - The series is kept with what became of each row, so the workbench shows it again. A run does not outlive the application: rows that were
//    still to be written when it closed are shown as stopped.

import { ApiError, type DraftInput } from '../../shared/api'
import { channelDisplayName } from '../../shared/channel-name'
import { DEFAULT_CARD, postTypeOfPlatform } from '../../shared/quick-post'
import { ANGLE_FORMATS, type PostOrigin, type StudioAngle, type StudioSessionDetail } from '../../shared/studio'
import {
  SERIES_ANGLES_MAX,
  SERIES_ANGLES_MIN,
  SERIES_POSTS_MAX,
  SERIES_POST_STATES,
  SERIES_PROBLEM_WORDS,
  SERIES_RHYTHMS,
  dayStart,
  seriesAbout,
  seriesAttachments,
  seriesRowKey,
  seriesRowProblems,
  sessionFiles,
  usedFiles,
  type SeriesChannel,
  type SeriesOptions,
  type SeriesPost,
  type SeriesRhythm,
  type SeriesRow,
  type StudioSeries as Series
} from '../../shared/studio-series'
import { isVideoMime, type Attachment, type Channel, type Id, type OpportunityState } from '../../shared/types'
import { readyEngine } from '../assist/gate'
import { channelLanguage } from '../assist/kit'
import { requireText } from '../channels/errors'
import type { Core } from '../core'
import { newId } from '../db/database'
import { loadKnowledge } from '../pipeline/context'
import { isCommunity, ownPlace } from '../pipeline/own-place'
import { errorMessage } from '../pipeline/util'
import type { CardRequests } from './card-requests'
import type { StudioMaterials } from './session-material'
import type { StudioSessions } from './sessions'

type Row = Record<string, unknown>

const NOT_PUBLISHABLE = ['unavailable', 'restricted']

interface Run {
  sessionId: Id
  stop: boolean
  done: Promise<void>
}

const momentOf = (at: unknown): string => {
  const ms = typeof at === 'string' ? Date.parse(at) : Number.NaN
  return Number.isNaN(ms) ? '' : new Date(ms).toISOString()
}

/** The rows the owner planned, each tied to an angle of the session and a channel that takes posts; no angle goes twice to one channel. */
function knownRows(rows: readonly SeriesRow[], angles: ReadonlyMap<Id, StudioAngle>, channels: readonly SeriesChannel[]): SeriesRow[] {
  const seen = new Set<string>()
  return rows.map((row) => {
    const angle = typeof row?.angleId === 'string' ? angles.get(row.angleId) : undefined
    if (!angle) throw new ApiError('invalid_input', 'A post of the series names an angle that is not an angle of this session any more.')
    const channel = channels.find((known) => known.id === row.channelId)
    if (!channel) throw new ApiError('invalid_input', 'A post of the series names a channel that cannot take posts.')
    if (seen.has(seriesRowKey(row))) throw new ApiError('invalid_input', `“${angle.title}” is planned for ${channel.name} twice.`)
    seen.add(seriesRowKey(row))
    return { angleId: angle.id, channelId: channel.id, at: momentOf(row.at) }
  })
}

/** The checks of the preview, made again: how many angles the series is made of, and what is wrong with a row. */
function requireSoundPlan(rows: readonly SeriesRow[], angles: ReadonlyMap<Id, StudioAngle>, channels: readonly SeriesChannel[], now: Date): void {
  const chosen = new Set(rows.map((row) => row.angleId)).size
  if (chosen < SERIES_ANGLES_MIN || chosen > SERIES_ANGLES_MAX) throw new ApiError('invalid_input', `A series is made of ${SERIES_ANGLES_MIN} to ${SERIES_ANGLES_MAX} angles.`)
  // A picture post of a session with no picture and no video is not refused: it gets the card (see the top of this file).
  const problems = seriesRowProblems(rows, channels, now)
  const wrong = problems.findIndex((problem) => problem !== null)
  if (wrong < 0) return
  const row = rows[wrong]!
  throw new ApiError('invalid_input', `“${angles.get(row.angleId)?.title ?? ''}” on ${channels.find((channel) => channel.id === row.channelId)?.name ?? ''}: ${SERIES_PROBLEM_WORDS[problems[wrong]!]}`)
}

export class StudioSeries {
  /** The series being written now, by its id. */
  private readonly runs = new Map<Id, Run>()

  constructor(
    private readonly core: Core,
    private readonly sessions: StudioSessions,
    private readonly materials: StudioMaterials,
    private readonly cards: CardRequests
  ) {
    // A run ends with the application: what was still to be written when it closed was not, and says so.
    core.db.prepare("UPDATE studio_series_posts SET state = 'stopped' WHERE state IN ('waiting', 'writing')").run()
  }

  // ───────────── reading ─────────────

  /**
   * A place the owner posts to: it can take a post at all, and it is the owner's own page or a community everybody writes in. Somebody else's
   * page that the product only watches is never a place of a series.
   */
  private canPublish(channel: Channel): boolean {
    const publish = channel.capabilities.find((capability) => capability.key === 'publish_post')
    if (publish && NOT_PUBLISHABLE.includes(publish.status)) return false
    return isCommunity(channel) || ownPlace(this.core, channel)
  }

  private channelsOf(productId: Id): SeriesChannel[] {
    const held = this.core.db.prepare("SELECT scheduled_at AS at FROM opportunities WHERE channel_id = ? AND scheduled_at IS NOT NULL AND state NOT IN ('cancelled', 'confirmed', 'failed')")
    return this.core.repos
      .listChannels()
      .filter((channel) => channel.productId === productId && this.canPublish(channel))
      .map((channel) => ({
        id: channel.id,
        name: channelDisplayName(channel),
        platform: channel.platform,
        language: channelLanguage(channel.settings.languages),
        slots: channel.settings.postingSlots,
        // The same items `publications.enqueue` steps over: the planned times of the channel's unsent ones.
        taken: (held.all(channel.id) as { at: string }[]).map((row) => row.at)
      }))
  }

  /** What the panel of a new series needs besides the session: the product's channels that can take posts, with their times. */
  options(args: { sessionId: Id }): SeriesOptions {
    const session = this.sessions.get({ id: args?.sessionId })
    return { channels: this.channelsOf(session.productId) }
  }

  private posts(seriesId: Id): SeriesPost[] {
    const rows = this.core.db
      .prepare(
        `SELECT p.*, a.title AS angle_title, a.format AS angle_format, o.id AS post_id, o.state AS post_state, o.scheduled_at AS post_at,
           (SELECT x.completed_at FROM send_actions x WHERE x.opportunity_id = o.id AND x.state = 'confirmed' ORDER BY x.completed_at DESC LIMIT 1) AS sent_at
         FROM studio_series_posts p LEFT JOIN studio_angles a ON a.id = p.angle_id LEFT JOIN opportunities o ON o.id = p.opportunity_id AND o.state <> 'cancelled'
         WHERE p.series_id = ? ORDER BY p.position`
      )
      .all(seriesId) as Row[]
    const channels = new Map(this.core.repos.listChannels().map((channel) => [channel.id, channel]))
    return rows.map((r) => {
      const channel = channels.get(r.channel_id as string)
      return {
        id: r.id as string,
        angleId: (r.angle_id as string | null) ?? null,
        angleTitle: (r.angle_title as string | null) ?? '',
        format: ANGLE_FORMATS.find((format) => format === r.angle_format) ?? null,
        channelId: r.channel_id as string,
        channel: channel ? channelDisplayName(channel) : '',
        platform: channel?.platform ?? '',
        plannedAt: r.planned_at as string,
        state: SERIES_POST_STATES.find((state) => state === r.state) ?? 'stopped',
        error: (r.error as string | null) ?? null,
        opportunityId: (r.post_id as string | null) ?? null,
        standing: typeof r.post_id === 'string' ? { state: r.post_state as OpportunityState, scheduledAt: (r.post_at as string | null) ?? null, sentAt: (r.sent_at as string | null) ?? null } : null
      }
    })
  }

  private series(row: Row): Series {
    const id = row.id as string
    return {
      id,
      sessionId: row.session_id as string,
      rhythm: SERIES_RHYTHMS.find((rhythm) => rhythm === row.rhythm) ?? 'daily',
      firstDay: row.first_day as string,
      createdAt: row.created_at as string,
      running: this.runs.has(id),
      posts: this.posts(id)
    }
  }

  private row(rawId: unknown): Row {
    const row = this.core.db.prepare('SELECT * FROM studio_series WHERE id = ?').get(requireText(rawId, 'The series')) as Row | undefined
    if (!row) throw new ApiError('not_found', 'That series is not kept any more.')
    return row
  }

  /** The series of a session, the newest first. */
  list(args: { sessionId: Id }): Series[] {
    const sessionId = requireText(args?.sessionId, 'The session')
    return (this.core.db.prepare('SELECT * FROM studio_series WHERE session_id = ? ORDER BY created_at DESC, rowid DESC').all(sessionId) as Row[]).map((row) => this.series(row))
  }

  // ───────────── making ─────────────

  /**
   * Keeps the series the owner planned and starts writing its posts, one after another; returns at once with every row waiting. The rows are
   * checked as the preview checked them, against the channels as they are now.
   */
  async make(args: { sessionId: Id; rhythm: SeriesRhythm; firstDay: string; rows: SeriesRow[] }): Promise<Series> {
    const session = this.sessions.get({ id: args?.sessionId })
    if (!SERIES_RHYTHMS.includes(args.rhythm)) throw new ApiError('invalid_input', 'Choose how often the posts of the series go out.')
    if (!dayStart(args.firstDay)) throw new ApiError('invalid_input', 'Choose the first day of the series.')
    const rows = Array.isArray(args.rows) ? args.rows : []
    if (rows.length === 0) throw new ApiError('invalid_input', 'The series has no posts: choose angles and channels.')
    if (rows.length > SERIES_POSTS_MAX) throw new ApiError('invalid_input', `A series makes at most ${SERIES_POSTS_MAX} posts. Remove some rows, or untick a channel.`)
    if ([...this.runs.values()].some((run) => run.sessionId === session.id)) throw new ApiError('busy', 'A series of this session is being written right now. Wait until it is done, or stop it.')

    const channels = this.channelsOf(session.productId)
    const angles = new Map(session.angles.filter((angle) => angle.status !== 'dropped').map((angle) => [angle.id, angle]))
    const planned = knownRows(rows, angles, channels)
    requireSoundPlan(planned, angles, channels, this.core.clock.now())
    // Said once, before anything is kept: without an engine or approved statements every post of the series would fail the same way.
    await readyEngine(this.core)
    if (loadKnowledge(this.core, session.productId).approved.length === 0) throw new ApiError('no_knowledge', 'There is no approved product knowledge yet. Approve claims in the product passport first.')

    const ordered = [...planned].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    const id = newId()
    const now = this.core.clock.now().toISOString()
    this.core.db.transaction(() => {
      this.core.db.prepare('INSERT INTO studio_series (id, session_id, rhythm, first_day, created_at) VALUES (?, ?, ?, ?, ?)').run(id, session.id, args.rhythm, args.firstDay.trim(), now)
      const add = this.core.db.prepare("INSERT INTO studio_series_posts (id, series_id, angle_id, channel_id, planned_at, state, position) VALUES (?, ?, ?, ?, ?, 'waiting', ?)")
      ordered.forEach((row, index) => add.run(newId(), id, row.angleId, row.channelId, row.at, index + 1))
    })()
    this.start(id, session.id)
    this.core.log.info('studio', `A series of ${ordered.length} post(s) was planned from a session of the workbench`)
    this.core.events.changed('studio')
    return this.series(this.row(id))
  }

  /** Stops a series: the post being written is finished, the rest are not made. What was made stays. */
  stop(args: { id: Id }): Series {
    const row = this.row(args?.id)
    const run = this.runs.get(row.id as string)
    if (run) {
      run.stop = true
      this.core.db.prepare("UPDATE studio_series_posts SET state = 'stopped' WHERE series_id = ? AND state = 'waiting'").run(row.id as string)
      this.core.events.changed('studio')
    }
    return this.series(this.row(row.id))
  }

  /**
   * Writes one post of a series again after it failed: that row waits its turn again and the others stay as they are. A row whose draft was made
   * (only its time was refused) is not written twice.
   */
  retry(args: { postId: Id }): Series {
    const post = this.core.db.prepare('SELECT p.id, p.series_id, p.state, p.opportunity_id, s.session_id FROM studio_series_posts p JOIN studio_series s ON s.id = p.series_id WHERE p.id = ?').get(requireText(args?.postId, 'The post of the series')) as
      | { id: string; series_id: string; state: string; opportunity_id: string | null; session_id: string }
      | undefined
    if (!post) throw new ApiError('not_found', 'That series is not kept any more.')
    if (post.state !== 'failed' || post.opportunity_id !== null) throw new ApiError('invalid_input', 'Only a post that was not made can be written again.')
    const other = [...this.runs.entries()].find(([id, run]) => run.sessionId === post.session_id && id !== post.series_id)
    if (other) throw new ApiError('busy', 'A series of this session is being written right now. Wait until it is done, or stop it.')
    this.core.db.prepare("UPDATE studio_series_posts SET state = 'waiting', error = NULL WHERE id = ?").run(post.id)
    // A series that is still being written takes the row in its turn; one that ended is started again for it.
    if (!this.runs.has(post.series_id)) this.start(post.series_id, post.session_id)
    this.core.events.changed('studio')
    return this.series(this.row(post.series_id))
  }

  /** Resolves when no series is being written. For the tests, and for a clean close. */
  async idle(): Promise<void> {
    await Promise.all([...this.runs.values()].map((run) => run.done))
  }

  private mark(postId: Id, state: SeriesPost['state'], patch: { opportunityId?: Id; error?: string | null } = {}): void {
    this.core.db
      .prepare('UPDATE studio_series_posts SET state = ?, opportunity_id = COALESCE(?, opportunity_id), error = ? WHERE id = ?')
      .run(state, patch.opportunityId ?? null, patch.error ?? null, postId)
    this.core.events.changed('studio')
  }

  /** Starts writing the waiting posts of a series; it goes on after the caller has its answer. */
  private start(seriesId: Id, sessionId: Id): void {
    const run: Run = { sessionId, stop: false, done: Promise.resolve() }
    this.runs.set(seriesId, run)
    run.done = this.write(seriesId, run).finally(() => {
      this.runs.delete(seriesId)
      this.core.events.changed('studio')
    })
  }

  private async write(seriesId: Id, run: Run): Promise<void> {
    const waiting = this.core.db.prepare("SELECT id FROM studio_series_posts WHERE series_id = ? AND state = 'waiting' ORDER BY position")
    for (;;) {
      if (run.stop) break
      const next = waiting.get(seriesId) as { id: string } | undefined
      if (!next) break
      this.mark(next.id, 'writing')
      try {
        const made = await this.writeOne(seriesId, next.id)
        this.mark(next.id, 'done', made)
      } catch (error) {
        this.mark(next.id, 'failed', { error: errorMessage(error) })
      }
    }
    // Rows a stop left waiting (the stop marks them itself; this covers a run that ended any other way).
    this.core.db.prepare("UPDATE studio_series_posts SET state = 'stopped' WHERE series_id = ? AND state IN ('waiting', 'writing')").run(seriesId)
  }

  /** One post of a series: written by the writer of its channel's kind of post, saved as a draft with its origin, and given its planned time. */
  private async writeOne(seriesId: Id, postId: Id): Promise<{ opportunityId: Id; error: string | null }> {
    const row = this.core.db.prepare('SELECT p.angle_id, p.channel_id, p.planned_at, s.session_id FROM studio_series_posts p JOIN studio_series s ON s.id = p.series_id WHERE p.id = ?').get(postId) as
      | { angle_id: string | null; channel_id: string; planned_at: string; session_id: string }
      | undefined
    if (!row) throw new ApiError('not_found', 'That series is not kept any more.')
    // Read now, not when the series was planned: the owner may have changed the idea or dropped the angle meanwhile.
    const session: StudioSessionDetail = this.sessions.get({ id: row.session_id })
    const angle: StudioAngle | undefined = session.angles.find((known) => known.id === row.angle_id)
    if (!angle) throw new ApiError('not_found', 'That angle is not kept any more.')
    const channel = this.core.repos.channel(row.channel_id)
    const origin: PostOrigin = {
      ideaId: session.idea?.id ?? null,
      sessionId: session.id,
      title: session.idea?.title ?? session.title,
      detail: session.idea?.detail ?? '',
      angle: { id: angle.id, title: angle.title, hook: angle.hook, sketch: angle.sketch, format: angle.format }
    }
    const others = (this.core.db.prepare('SELECT a.id, a.title FROM studio_series_posts p JOIN studio_angles a ON a.id = p.angle_id WHERE p.series_id = ? GROUP BY a.id ORDER BY MIN(p.position)').all(seriesId) as { id: string; title: string }[])
      .filter((other) => other.id !== angle.id)
      .map((other) => other.title)
    const about = seriesAbout(origin, others)

    const media = this.core.services.media
    const materials = this.materials.list({ sessionId: session.id })
    const attachments: Attachment[] = seriesAttachments(channel.platform, usedFiles(angle.uses, materials), sessionFiles(materials)).flatMap((file) => {
      const item = media?.store.get(file.mediaId)
      return item ? [{ name: item.name, path: item.path, mime: item.mime, sha256: item.sha256, mediaId: item.id }] : []
    })

    // The one call of the writer gives the whole post (`propose`): its words, the headline of its card, and which picture or video would suit it.
    let draft: DraftInput
    let suggestionId: Id | undefined
    if (postTypeOfPlatform(channel.platform) === 'quick') {
      const written = await this.core.router.call('quick.caption', {
        productId: session.productId,
        channelId: channel.id,
        platform: channel.platform,
        caption: '',
        idea: about,
        sessionId: session.id,
        video: attachments.some((file) => isVideoMime(file.mime)),
        propose: true
      })
      if (written.caption.trim() === '') throw new ApiError('suggest_failed', 'The AI gave back no text.')
      suggestionId = written.suggestion?.id
      if (attachments.length > 0) {
        draft = { title: null, text: written.caption, link: null, attachments, markup: 'legacy', postType: 'quick', card: null }
      } else {
        // No picture and no video in the session: the post gets the card the post form makes, with the headline the writer gave for it.
        if (!written.headline) throw new ApiError('suggest_failed', 'The AI gave back no headline for the card.')
        const card = { ...DEFAULT_CARD, headline: written.headline, headlineEdited: true }
        draft = { title: null, text: written.caption, link: null, attachments: [await this.cards.draw(session.productId, card)], markup: 'legacy', postType: 'quick', card }
      }
    } else {
      const written = await this.core.router.call('drafts.refine', { field: 'post', channelId: channel.id, form: { title: '', text: '' }, about, sessionId: session.id, propose: true })
      if (!written.text || written.text.trim() === '') throw new ApiError('suggest_failed', 'The AI gave back no text.')
      if (!written.title || written.title.trim() === '') throw new ApiError('suggest_failed', 'The AI gave back no title.')
      suggestionId = written.suggestion?.id
      draft = { title: written.title, text: written.text, link: null, attachments, markup: 'markdown' }
    }
    if (!suggestionId) throw new ApiError('suggest_failed', 'The AI did not say which picture or video would suit the post.')

    // The same two calls the post form makes when the owner saves a post planned from the calendar: a draft, then its time. Neither approves.
    const card = await this.core.router.call('publications.create', { channelId: channel.id, draft, sessionId: session.id, angleId: angle.id, suggestionId, ...(session.idea ? { ideaId: session.idea.id } : {}) })
    const opportunityId = card.opportunity.id
    try {
      await this.core.router.call('publications.schedule', { id: opportunityId, at: row.planned_at })
      return { opportunityId, error: null }
    } catch (error) {
      return { opportunityId, error: `The draft was made, but its time was not set: ${errorMessage(error)}` }
    }
  }
}
