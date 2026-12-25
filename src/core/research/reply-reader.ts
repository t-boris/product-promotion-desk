// One read of a linked thread, the same for a manual refresh and for scheduled monitoring: the thread is read with the selected account, verified,
// compared with what is stored, its changed stories are extracted, and the result is written. A failed read keeps all that was collected.

import { authIssueOf } from '../../connectors/errors'
import { parseSubreddit } from '../../connectors/reddit/target'
import { ApiError } from '../../shared/api'
import type { ResearchDraftTarget, StudyRef } from '../../shared/research'
import type { Channel } from '../../shared/types'
import { tx } from '../db/database'
import { FlowStore } from '../pipeline/store'
import { normalizeIdentity } from '../pipeline/util'
import { TakeoverError, type Connector, type ConnectorContext, type RemoteDiscussion } from '../ports'
import { ResearchRead } from './intake'
import { assumptionsFor } from './labels'
import { ThreadCommit } from './reply-commit'
import { compareThread } from './reply-comparison'
import { MONITOR_ACCESS_ERRORS, ReadRefused, recordThreadError } from './reply-errors'
import { extractStories, NOTHING_EXTRACTED, storiesToExtract, storyRecords } from './reply-extraction'
import { takesNoWork, type LinkedThreadRow, type OwnMessages, type ReplyServices, type ThreadJob, type ThreadRead } from './reply-rows'
import { gatherStories } from './reply-stories'
import { scrubDiagnostic } from './scrub'
import { redditThread } from './search-reader'

export interface ReadOptions {
  scheduled: boolean
  connector?: Connector
  ctx?: ConnectorContext
}

export interface ReadOutcome {
  added: number
  failed: boolean
}

const NOT_REACHED = 'The thread could not be reached. Accumulated replies are kept.'
const COMMENT_ID = /^t1_[a-z0-9]{1,12}$/i
const nothingNew = (): ReadOutcome => ({ added: 0, failed: false })

/** What a thread is read with. */
interface ThreadSource {
  channel: Channel
  connector: Connector
  ctx: ConnectorContext
}

/** What the connector returned, before it is trusted. */
interface FetchedThread {
  sealed: ResearchRead<RemoteDiscussion | null>
  threadRemoved: boolean
  removedCommentIds: Set<string>
  /** The removals known when the read began. */
  revision: number
}

/** A failed fetch in the words of the thread's error. */
function fetchRefusal(error: unknown): ReadRefused {
  if (error instanceof TakeoverError) return new ReadRefused(MONITOR_ACCESS_ERRORS.takeover, 'takeover')
  if (authIssueOf(error) === 'login') return new ReadRefused(MONITOR_ACCESS_ERRORS.login, 'login')
  return new ReadRefused(NOT_REACHED, 'unreachable')
}

/** Verify returned thread identity and community before trusting any comments. */
function requireSameThread({ row, target }: ThreadJob, discussion: RemoteDiscussion): void {
  if (discussion.externalId !== row.externalId ||
    redditThread(discussion.url, target.target) !== row.externalId ||
    parseSubreddit(discussion.url)?.toLowerCase() !== parseSubreddit(target.target)?.toLowerCase()) {
    throw new ReadRefused('The returned thread did not match the linked community or thread ID. Accumulated replies are kept.', 'unreachable')
  }
}

export class ThreadReader {
  constructor(private readonly services: ReplyServices) {}

  async read(ref: StudyRef, row: LinkedThreadRow, options: ReadOptions): Promise<ReadOutcome> {
    const { core, studies } = this.services
    const study = studies.require(ref)
    if (takesNoWork(core, study)) {
      if (!options.scheduled) throw new ApiError('invalid_state', 'Resume the study before starting new work.')
      return nothingNew()
    }

    const now = core.clock.now().toISOString()
    const job: ThreadJob = { ref, study, row, now, target: JSON.parse(row.targetJson) as ResearchDraftTarget }
    let read: ThreadRead | null
    try {
      const source = this.openSource(job, options)
      const own = this.ownMessages(job, source.channel)
      this.guardThread(job, source.channel)
      const fetched = await this.fetch(job, source)
      read = fetched && this.accept(job, source.channel, own, fetched)
    } catch (error) {
      if (!(error instanceof ReadRefused)) throw error
      recordThreadError(this.services, row.id, now, scrubDiagnostic(error.message, { keepLinks: [row.url] }), error.kind)
      core.events.changed('research')
      return { added: 0, failed: true }
    }
    return read ? this.apply(read) : nothingNew()
  }

  /** The channel, its connector and an account that can read now. */
  private openSource({ ref, row, target }: ThreadJob, options: ReadOptions): ThreadSource {
    const channel = this.channelOf(ref, target)
    if (channel.status === 'paused' || !channel.reads) throw new ReadRefused(MONITOR_ACCESS_ERRORS.unreachable, 'unreachable')
    const source = { channel, ...this.access(channel, row, options) }
    const { status } = source.ctx.account
    if (status === 'login_required') throw new ReadRefused(MONITOR_ACCESS_ERRORS.login, 'login')
    if (status === 'captcha') throw new ReadRefused(MONITOR_ACCESS_ERRORS.captcha, 'login')
    if (status !== 'ready' || source.connector.readsChannel?.(channel) === false) throw new ReadRefused(MONITOR_ACCESS_ERRORS.unreachable, 'unreachable')
    return source
  }

  private channelOf(ref: StudyRef, target: ResearchDraftTarget): Channel {
    try {
      return this.services.studies.requireChannel(ref, target.channelId)
    } catch {
      throw new ReadRefused('The selected channel is no longer available for this product. Accumulated replies are kept.', 'unreachable')
    }
  }

  private access(channel: Channel, row: LinkedThreadRow, { connector, ctx }: ReadOptions): Omit<ThreadSource, 'channel'> {
    if (connector && ctx) return { connector, ctx }
    try {
      const opened = this.services.core.connectorContext(channel.id)
      return { connector: opened.connector, ctx: opened.ctx }
    } catch (error) {
      throw new ReadRefused(this.services.evidence.failure(error, [row.url]), 'unreachable')
    }
  }

  /** Own identity check: fail closed if no identity is known so own messages are never counted as buyer evidence. */
  private ownMessages({ study, target }: ThreadJob, channel: Channel): OwnMessages {
    const flowStore = new FlowStore(this.services.core)
    const identities = new Set(flowStore.productAccounts(study.productId, channel.accountId).filter((account) => account.platform === channel.platform).map((a) => normalizeIdentity(a.identity)))
    if (target.identity) identities.add(normalizeIdentity(target.identity))
    identities.delete('')
    if (identities.size === 0) {
      throw new ReadRefused('Account identity is unknown; sign in so your own messages can be excluded from buyer evidence.', 'login')
    }
    return { identities, resultIds: new Set([...flowStore.confirmedExternalIds(channel.accountId), ...flowStore.productConfirmedExternalIds(channel)]) }
  }

  /** Ensure thread is registered and any pre-existing generic rows are quarantined before reading. */
  private guardThread({ ref, study, row }: ThreadJob, channel: Channel): void {
    this.services.evidence.registerThread(ref, { channelId: channel.id, externalId: row.externalId, url: row.url })
    this.services.evidence.quarantineGenericThread(study.productId, channel.id, row.externalId)
  }

  private removedSince({ ref, row }: ThreadJob, revision: number): boolean {
    return this.services.evidence.removalRevision(ref, row.url) !== revision
  }

  /** Asks the connector for the thread. Null when the read failed and a newer read already saw a removal: there is nothing to report. */
  private async fetch(job: ThreadJob, { connector, ctx }: ThreadSource): Promise<FetchedThread | null> {
    const { ref, row } = job
    let threadRemoved = false
    const removedCommentIds = new Set<string>()
    const revision = this.services.evidence.removalRevision(ref, row.url)
    try {
      const onRemoved = (id: string) => {
        if (id === row.externalId) threadRemoved = true
        else if (COMMENT_ID.test(id)) removedCommentIds.add(id)
      }
      // The messages already kept. When the thread cannot be read whole, the connector reads each of them that the read left out directly, so a
      // known reply is either read again (an edit is seen) or named as removed, instead of staying unknown for as long as the thread is partial.
      const known = this.services.core.db.prepare(`SELECT message_external_id AS id FROM research_thread_messages
        WHERE linked_thread_id = ? AND state = 'active' ORDER BY is_own, first_seen_at, id`).all(row.id) as { id: string }[]
      const fetched = await connector.fetchThread(ctx, row.externalId, onRemoved, { requireCompleteComments: true, knownCommentIds: known.map((message) => message.id) })
      return { sealed: ResearchRead.seal(fetched), threadRemoved, removedCommentIds, revision }
    } catch (error) {
      if (this.removedSince(job, revision)) return null
      throw fetchRefusal(error)
    }
  }

  /** Checks what was returned and notes the removals it tells of. Null when no replies are to be taken from it. */
  private accept(job: ThreadJob, channel: Channel, own: OwnMessages, fetched: FetchedThread): ThreadRead | null {
    const { evidence, studies } = this.services
    const { ref, row } = job
    // A newer connector read already saw a removal while this read was in flight.
    if (this.removedSince(job, fetched.revision)) return null

    const discussion = ResearchRead.open(fetched.sealed)
    if (!discussion && !fetched.threadRemoved) throw new ReadRefused(NOT_REACHED, 'unreachable')
    if (discussion) requireSameThread(job, discussion)
    if (!discussion || /^\[(?:deleted|removed)\]$/i.test(discussion.body.trim())) {
      this.markThreadRemoved(job)
      return null
    }

    const { removedCommentIds } = fetched
    for (const id of discussion.removedCommentIds ?? []) {
      if (COMMENT_ID.test(id)) removedCommentIds.add(id)
    }
    studies.startJob(ref, () => {
      for (const id of removedCommentIds) evidence.observeRemoval(ref, row.url, id)
    })
    return { ...job, channel, sealed: ResearchRead.seal(discussion), own, removedCommentIds, revision: evidence.removalRevision(ref, row.url) }
  }

  private markThreadRemoved({ ref, row, now }: ThreadJob): void {
    const { core, studies, evidence } = this.services
    tx(core.db, () => {
      studies.startJob(ref, (current) => current)
      evidence.observeRemoval(ref, row.url)
      core.db.prepare('UPDATE research_linked_threads SET last_run_at = ? WHERE id = ?').run(now, row.id)
    })
    core.events.changed('research')
  }

  private async apply(read: ThreadRead): Promise<ReadOutcome> {
    const { core } = this.services
    const comparison = compareThread(this.services, read)
    const stories = gatherStories(core, read, comparison)
    const assumptions = assumptionsFor(core, read.study.id, read.row.questionVersion)
    const asked = storiesToExtract(core, stories.bundles)
    const extraction = asked.length > 0
      ? await extractStories(this.services, read, { stories: asked, count: stories.bundles.length, assumptions })
      : NOTHING_EXTRACTED
    const { records, error } = storyRecords(read, stories.bundles, extraction)

    const now = core.clock.now().toISOString()
    if (this.removedSince(read, read.revision)) return nothingNew()
    new ThreadCommit(this.services, read, { comparison, stories, records, extractionError: error, assumptions }, now).save()
    core.events.changed('research')
    return { added: comparison.addedBuyerMessages, failed: false }
  }
}
