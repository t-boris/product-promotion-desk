// The buyers' stories a read of a linked thread touched: all messages of one respondent, in this thread and in the others, are one story.

import type { Id, IsoTime } from '../../shared/types'
import type { Core } from '../core'
import { canonicalAddress, ResearchRead } from './intake'
import type { IncomingMessage, ThreadComparison } from './reply-comparison'
import type { MessageRow, ThreadRead } from './reply-rows'
import { childNames } from './scrub'

export interface StoryBundle {
  storyKey: string
  anchorUrl: string
  publishedAt: IsoTime | null
  activeCount: number
  rawTexts: string[]
  regexNames: string[]
  existingEvidenceId: Id | null
  aliasIds: Id[]
  supportRemoved: boolean
  /** Every active message of the story in this thread was read now. */
  allObserved: boolean
  /** A message read now is new or says something else than before: the story is extracted again from what was read. */
  observedChange: boolean
  /** Active messages of the story in other linked threads of the study: parts of the story that this read does not deliver. */
  elsewhere: number
}

/** A stored story, as far as a read has to know it. */
interface KnownSource {
  id: Id
  address: string
  url: string
  included: number
  sourceState: string
}

export interface GatheredStories {
  /** Changed stories that still have at least one active message in this thread. */
  bundles: StoryBundle[]
  /** Stories that lost every active message in this thread and live on in another linked thread. */
  leftHere: ReadonlySet<Id>
  knownById: ReadonlyMap<Id, KnownSource>
}

/** One active message of a story. `body` is null when an incomplete read left the message out. */
interface StoryPart {
  time: string
  url: string
  postedAt: IsoTime | null
  body: string | null
  changed: boolean
}

function storedPart(stored: MessageRow, fresh: IncomingMessage | undefined): StoryPart | null {
  if (fresh) {
    return { time: fresh.postedAt ?? stored.firstSeenAt, url: fresh.url, postedAt: fresh.postedAt ?? stored.postedAt, body: ResearchRead.open(fresh.rawBody), changed: fresh.changed }
  }
  if (stored.state !== 'active') return null
  // Omitted by an incomplete read. Keep the source identity without
  // pretending that we read its text again.
  return { time: stored.postedAt ?? stored.firstSeenAt, url: stored.url, postedAt: stored.postedAt, body: null, changed: false }
}

/** The messages of one story as they stand after the read. */
interface StoryMessages {
  /** Stored for this thread before. */
  prior: readonly MessageRow[]
  /** Stored for the other linked threads of the study, and how many of those can still be opened. */
  others: readonly MessageRow[]
  activeElsewhere: number
  /** Active in this thread now. */
  parts: StoryPart[]
  /** A message that supported the story is gone from this thread. */
  supportRemoved: boolean
}

class StoryGathering {
  private readonly sources: KnownSource[]
  private readonly byAddress: ReadonlyMap<string, KnownSource>
  private readonly byId: ReadonlyMap<Id, KnownSource>
  private readonly incomingById: ReadonlyMap<string, IncomingMessage>
  private readonly leftHere = new Set<Id>()

  constructor(core: Core, read: ThreadRead, private readonly comparison: ThreadComparison) {
    this.sources = core.db.prepare('SELECT id, address, url, included, source_state AS sourceState FROM research_evidence WHERE study_id = ? ORDER BY first_seen_at, id')
      .all(read.study.id) as KnownSource[]
    this.byAddress = new Map(this.sources.map((source) => [source.address, source]))
    this.byId = new Map(this.sources.map((source) => [source.id, source]))
    this.incomingById = new Map(comparison.incoming.map((m) => [m.messageExternalId, m]))
  }

  gather(): GatheredStories {
    const bundles: StoryBundle[] = []
    for (const storyKey of this.comparison.dirtyStories) {
      const messages = this.messagesOf(storyKey)
      // The record the story already has in another thread comes first: what it holds is the part of the story this read does not deliver.
      const linkedIds = [...messages.others, ...messages.prior].map((m) => m.evidenceId).filter((id): id is Id => id !== null)
      if (messages.parts.length) bundles.push(this.bundle(storyKey, messages, linkedIds))
      // Nothing of the story is left in this thread. What it says elsewhere was not read now, so its facts cannot be told from the lost ones.
      else if (messages.supportRemoved && messages.activeElsewhere) for (const id of linkedIds) this.leftHere.add(id)
    }
    return { bundles, leftHere: this.leftHere, knownById: this.byId }
  }

  private messagesOf(storyKey: string): StoryMessages {
    const prior = this.comparison.existingRows.filter((m) => m.storyKey === storyKey)
    const others = this.comparison.elsewhere.byStory.get(storyKey) ?? []
    const activeElsewhere = others.filter((m) => this.comparison.elsewhere.active.has(m.id)).length
    return { prior, others, activeElsewhere, ...this.partsHere(storyKey, prior) }
  }

  private bundle(storyKey: string, { prior, others, activeElsewhere, parts, supportRemoved }: StoryMessages, linkedIds: readonly Id[]): StoryBundle {
    parts.sort((a, b) => a.time.localeCompare(b.time) || a.url.localeCompare(b.url))
    const aliasIds = this.aliases(linkedIds, [...prior, ...others, ...parts])
    const existing = this.storedSource(linkedIds, aliasIds)
    // A search reader may have observed a deletion since the last reply
    // refresh. It invalidates the story and marks surviving messages pending;
    // the next live extraction must replace facts derived from lost support.
    const supportLost = existing?.sourceState === 'unverifiable' && [...prior, ...others].some((m) => m.extractionPending)
    const rawTexts = parts.flatMap((p) => p.body ? [p.body] : [])
    return {
      storyKey,
      anchorUrl: existing?.url ?? parts[0]!.url,
      publishedAt: parts.find((p) => p.postedAt)?.postedAt ?? null,
      activeCount: parts.length + activeElsewhere,
      rawTexts,
      regexNames: [...new Set(rawTexts.flatMap(childNames))],
      existingEvidenceId: existing?.id ?? null,
      aliasIds,
      supportRemoved: supportRemoved || supportLost,
      allObserved: parts.every((part) => part.body !== null),
      observedChange: parts.some((part) => part.body !== null && part.changed),
      elsewhere: activeElsewhere
    }
  }

  /** The active messages of the story in this thread, and whether it lost one that supported it. */
  private partsHere(storyKey: string, prior: readonly MessageRow[]): { parts: StoryPart[]; supportRemoved: boolean } {
    const parts: StoryPart[] = []
    let supportRemoved = false
    for (const message of prior) {
      if (this.leftStory(message, storyKey)) {
        supportRemoved ||= message.state === 'active'
        continue
      }
      const part = storedPart(message, this.incomingById.get(message.messageExternalId))
      if (part) parts.push(part)
    }
    for (const fresh of this.comparison.incoming) {
      if (fresh.storyKey !== storyKey || fresh.existing?.storyKey === storyKey) continue
      parts.push({ time: fresh.postedAt ?? '9999', url: fresh.url, postedAt: fresh.postedAt, body: ResearchRead.open(fresh.rawBody), changed: true })
    }
    return { parts, supportRemoved }
  }

  /** The message is gone, is the product's own, or belongs to another respondent now. */
  private leftStory(message: MessageRow, storyKey: string): boolean {
    const id = message.messageExternalId
    const { deleted, omitted, reclassifiedOwn } = this.comparison
    if (deleted.has(id) || omitted.has(id) || reclassifiedOwn.has(id)) return true
    const fresh = this.incomingById.get(id)
    return fresh !== undefined && fresh.storyKey !== storyKey
  }

  /** Every stored story that is a part of this one: linked by its messages, or found earlier at the address of one of them. */
  private aliases(linkedIds: readonly Id[], messages: readonly { url: string }[]): Id[] {
    const found = messages.flatMap((message) => {
      const known = this.byAddress.get(canonicalAddress(message.url) ?? '')
      return known ? [known.id] : []
    })
    return [...new Set([...linkedIds, ...found])]
  }

  /**
   * Preserve the actual stored evidence ID/URL, independent of the order
   * messages arrived. A previously found message may also be this story's anchor.
   */
  private storedSource(linkedIds: readonly Id[], aliasIds: readonly Id[]): KnownSource | undefined {
    return linkedIds.map((id) => this.byId.get(id)).find(Boolean) ??
      this.sources.find((source) => aliasIds.includes(source.id) && !source.included) ??
      this.sources.find((source) => aliasIds.includes(source.id))
  }
}

/** The stories that changed with a read, ready to be extracted. */
export function gatherStories(core: Core, read: ThreadRead, comparison: ThreadComparison): GatheredStories {
  return new StoryGathering(core, read, comparison).gather()
}
