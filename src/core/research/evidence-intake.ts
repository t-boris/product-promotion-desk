// The way a found source becomes a record of a study, or is refused, or brings a record found before up to date.

import { ApiError } from '../../shared/api'
import { EVIDENCE_FIELDS, type Assumption, type ResearchStudy, type StudyRef } from '../../shared/research'
import type { Id, IsoTime } from '../../shared/types'
import { isRecord } from '../assist/kit'
import type { Core } from '../core'
import { newId, tx } from '../db/database'
import { privateCitation, redditThreadName } from './evidence-addresses'
import { logResearch } from './evidence-diagnostics'
import { retireReviews, type EvidenceGrouping } from './evidence-grouping'
import { storeLabels } from './evidence-labels'
import type { EvidenceObservations } from './evidence-observations'
import { knownOwn, knownRemoved, messageAlias } from './evidence-ownership'
import type { EvidencePrivacy } from './evidence-privacy'
import { EXTRACTED, type EvidenceRow } from './evidence-records'
import type { EvidenceThreads } from './evidence-threads'
import { canonicalAddress, minimize, ResearchRead, sourceNames, type MinimalEvidence } from './intake'
import { assumptionsFor } from './labels'
import type { ResearchStudies } from './studies'

export interface IntakeContext { questionVersion: number; assumptions: Assumption[]; replaceReplyFacts?: boolean }

export interface IntakeResult {
  /** Records stored for the first time. */
  added: Id[]
  /** Records whose extracted values changed. */
  updated: Id[]
  /** Sources that were already known and say nothing new. */
  unchanged: Id[]
  /** Why a source was not kept, in words without any of its text. */
  refused: string[]
}

/** What every source of one intake shares. */
interface Batch {
  ref: StudyRef
  study: ResearchStudy
  now: IsoTime
  version: number
  assumptions: Assumption[]
  replaceReplyFacts: boolean
}

/** A source as it may be kept, or why it is not; a source passed over in silence is refused without words. */
type Admission = { record: MinimalEvidence } | { refused: string | null }

/** What became of the record of a source. */
interface StoredSource {
  evidenceId: Id
  isNew: boolean
  /** The source is one message of a grouped story, whose facts stay as they are. */
  grouped: boolean
  /** The extracted values are not what they were. */
  refreshed: boolean
  /** The replies of a person were read anew as a whole. */
  replaced: boolean
}

interface IntakeParts {
  grouping: EvidenceGrouping
  observations: EvidenceObservations
  privacy: EvidencePrivacy
  threads: EvidenceThreads
}

export class EvidenceIntake {
  constructor(
    private readonly core: Core,
    private readonly studies: ResearchStudies,
    private readonly parts: IntakeParts
  ) {}

  intake(ref: StudyRef, items: readonly unknown[], context?: IntakeContext): IntakeResult {
    const result: IntakeResult = { added: [], updated: [], unchanged: [], refused: [] }
    if (!Array.isArray(items)) throw new ApiError('invalid_input', 'The sources are missing.')
    tx(this.core.db, () => {
      const batch = this.openBatch(ref, context)
      for (const item of items) this.take(batch, item, result)
      if (result.added.length || result.updated.length) this.studies.evidenceChanged(ref)
    })
    if (result.refused.length) logResearch(this.core, 'warn', `${result.refused.length} source(s) were not kept: ${[...new Set(result.refused)].join(' ')}`)
    this.core.events.changed('research')
    return result
  }

  private openBatch(ref: StudyRef, context?: IntakeContext): Batch {
    const study = this.studies.require(ref)
    const now = this.core.clock.now().toISOString()
    const version = context?.questionVersion ?? study.version
    const assumptions = context?.assumptions ?? assumptionsFor(this.core, study.id, version)
    if (!this.core.db.prepare('SELECT 1 FROM research_questions WHERE study_id = ? AND version = ?').get(study.id, version)) {
      throw new ApiError('invalid_input', 'Unknown question version.')
    }
    return { ref, study, now, version, assumptions, replaceReplyFacts: context?.replaceReplyFacts ?? false }
  }

  private take(batch: Batch, item: unknown, result: IntakeResult): void {
    const names = sourceNames(item)
    const admission = this.admit(batch, item, names)
    if ('record' in admission) this.keep(batch, admission.record, names, result)
    else if (admission.refused !== null) result.refused.push(admission.refused)
  }

  // ───────────── what may be kept ─────────────

  private admit(batch: Batch, item: unknown, names: readonly string[]): Admission {
    if (isRecord(item) && item.origin === 'web_search' && !(item.source instanceof ResearchRead)) {
      return { refused: 'The web source was not supplied for the paraphrase check.' }
    }
    const canonical = isRecord(item) ? canonicalAddress(item.url) : null
    // Even a source that is refused below may give away a name or an address that was kept earlier.
    if (canonical) this.parts.privacy.reconcile(batch.ref, canonical, names)
    const minimal = minimize(item)
    if (!minimal.ok) return { refused: minimal.reason }
    const { record } = minimal
    if (this.keptAsPrivate(batch.study.productId, record.address)) return { refused: 'Use a public thread link without personal data or credentials.' }
    // A channel of another product is never linked, even through a login both products share.
    if (record.channelId !== null) this.studies.requireChannel(batch.ref, record.channelId)
    return record.origin === 'reply' ? { record } : this.admitOriginal(batch, item, record)
  }

  private keptAsPrivate(productId: Id, address: string): boolean {
    return this.core.db.prepare(`SELECT 1 FROM research_evidence e JOIN research_studies s ON e.study_id = s.id
      WHERE s.product_id = ? AND address = ?`).get(productId, privateCitation(address)) !== undefined
  }

  /** A message of the product itself or a removed one is no source. Only the owner, who gave the link himself, is told so. */
  private admitOriginal({ study }: Batch, item: unknown, record: MinimalEvidence): Admission {
    const own = knownOwn(this.core, study.productId, record.address)
    if (!own && !knownRemoved(this.core, study.productId, record.address)) return { record }
    this.parts.observations.markSourcesRemoved(study.productId, record.url, false)
    const givenByOwner = record.origin === 'owner_link' && isRecord(item) && !(item.source instanceof ResearchRead)
    if (!givenByOwner) return { refused: null }
    return { refused: own ? 'This link refers to a message from this product.' : 'The original source was removed and cannot support research.' }
  }

  // ───────────── keeping it ─────────────

  private keep(batch: Batch, record: MinimalEvidence, names: readonly string[], result: IntakeResult): void {
    const { ref, study, version, assumptions } = batch
    this.parts.grouping.adoptEarlierForms(ref, study.id, record)
    const { evidenceId, isNew, grouped, refreshed, replaced } = this.storeSource(batch, record)
    if (record.origin !== 'reply') this.guardThread(batch, record)
    const labelled = storeLabels(this.core, { evidenceId, labels: record.labels, version, assumptions, changed: refreshed || replaced, preserveFacts: grouped })
    this.parts.privacy.scrubRetainedAliases(ref, [evidenceId], names)
    if (isNew) result.added.push(evidenceId)
    else (refreshed || labelled ? result.updated : result.unchanged).push(evidenceId)
  }

  /** A new source becomes a record; one found before brings its record up to date. */
  private storeSource({ study, now, replaceReplyFacts }: Batch, record: MinimalEvidence): StoredSource {
    const { row, grouped } = this.storedStory(study.id, record)
    if (!row) return { evidenceId: this.insert(study.id, record, now), isNew: true, grouped: false, refreshed: false, replaced: false }
    const known = { evidenceId: row.id, isNew: false, grouped }
    if (grouped) {
      this.core.db.prepare('UPDATE research_evidence SET last_seen_at = ? WHERE id = ?').run(now, row.id)
      return { ...known, refreshed: false, replaced: false }
    }
    const replaced = replaceReplyFacts && record.origin === 'reply'
    if (replaced) this.forgetReadings(row.id, now)
    return { ...known, refreshed: this.refresh(row, record, now, replaced), replaced }
  }

  /**
   * The record the source already has in the study. `grouped`: a rediscovered individual reply belongs to the existing grouped story. It must
   * not overwrite facts extracted from the group.
   */
  private storedStory(studyId: Id, record: MinimalEvidence): { row: EvidenceRow | undefined; grouped: boolean } {
    const alias = record.origin === 'reply' ? undefined : messageAlias(this.core, studyId, record.address)
    const row = (alias ? this.core.db.prepare('SELECT * FROM research_evidence WHERE id = ? AND study_id = ?').get(alias, studyId) :
      this.core.db.prepare('SELECT * FROM research_evidence WHERE study_id = ? AND address = ?').get(studyId, record.address)) as EvidenceRow | undefined
    return { row, grouped: Boolean(row && alias) }
  }

  private insert(studyId: Id, record: MinimalEvidence, now: IsoTime): Id {
    const id = newId()
    this.core.db.prepare(`
      INSERT INTO research_evidence (id, study_id, address, url, origin, channel_id, channel, title, published_at, region, summary, relevance,
        situation, difficulty, action, outcome, spending, quote, first_seen_at, last_seen_at, updated_at, region_checked_at)
      VALUES (@id, @studyId, @address, @url, @origin, @channelId, @channel, @title, @publishedAt, @region, @summary, @relevance,
        @situation, @difficulty, @action, @outcome, @spending, @quote, @now, @now, @now, @now)
    `).run({ id, studyId, now, ...record })
    return id
  }

  /** The replies of a person are read anew as a whole: reviews and stances given to the earlier reading no longer hold. */
  private forgetReadings(id: Id, now: IsoTime): void {
    retireReviews(this.core, id, now)
    this.core.db.prepare("UPDATE research_story_stances SET ai_stance = 'unclear' WHERE evidence_id = ?").run(id)
  }

  /** From now on the generic reader of channels omits third parties' words in the thread of this source. */
  private guardThread({ ref, study }: Batch, record: MinimalEvidence): void {
    const externalId = record.channelId ? redditThreadName(record.address) : null
    if (record.channelId && externalId) this.parts.threads.registerThread(ref, { channelId: record.channelId, externalId, url: record.url })
    this.parts.threads.protectAddress(study.productId, record.address)
  }

  /** A source found again: what was extracted is brought up to date. Inclusion, corrections and the verifiable mark are not touched. */
  private refresh(existing: EvidenceRow, record: MinimalEvidence, now: IsoTime, replacing: boolean): boolean {
    const next = { ...record, ...keptChannel(existing, record) }
    if (!replacing) keepWhatWasKnown(next, existing)
    if (this.core.db.prepare("SELECT 1 FROM research_corrections WHERE evidence_id = ? AND field = 'quote'").get(existing.id)) next.quote = ''
    const changed = EXTRACTED.some((field) => next[field] !== existing[field]) || next.publishedAt !== existing.published_at
    this.core.db.prepare(`
      UPDATE research_evidence SET url = @url, channel_id = COALESCE(@channelId, channel_id), channel = @channel, title = @title, published_at = @publishedAt,
        region = @region, summary = @summary, relevance = @relevance, situation = @situation, difficulty = @difficulty, action = @action,
        outcome = @outcome, spending = @spending, quote = @quote, last_seen_at = @now, updated_at = CASE WHEN @changed THEN @now ELSE updated_at END,
        region_checked_at = @now
      WHERE id = @id
    `).run({ ...next, id: existing.id, now, changed: Number(changed) })
    return changed
  }
}

/**
 * Keep the first origin and its channel together. A web rediscovery must not replace
 * the connected community with "reddit.com" or clear fields a later labelling pass added.
 */
function keptChannel(existing: EvidenceRow, record: MinimalEvidence): Pick<MinimalEvidence, 'channel' | 'channelId'> {
  if (record.origin === existing.origin) return { channel: record.channel || existing.channel, channelId: record.channelId }
  return { channel: existing.channel || record.channel, channelId: null }
}

/** What a later read does not say is not erased: a date or a region once known stays known. */
function keepWhatWasKnown(next: MinimalEvidence, existing: EvidenceRow): void {
  const isReply = next.origin === 'reply'
  next.publishedAt ??= existing.published_at
  next.title ||= existing.title
  if (!isReply) next.quote ||= existing.quote
  // The region of a reply and of a connected community is the one of the latest read, also when that read names none.
  if (!isReply && next.origin !== 'community') next.region ||= existing.region
  keepKnownFacts(next, existing)
}

/** Only a labelled read or a reply of the same origin says all the facts of a story; any other read leaves the known ones where it has none. */
function keepKnownFacts(next: MinimalEvidence, existing: EvidenceRow): void {
  if (next.origin === existing.origin && (next.labels !== undefined || next.origin === 'reply')) return
  for (const field of EVIDENCE_FIELDS) next[field] ||= existing[field]
}
