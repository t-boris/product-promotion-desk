// The evidence of a study (REQ-019, REQ-021): the only writer of research records, the owner's curation of them, and what may support a conclusion.
//
// Rules enforced here:
//  - a record enters only through `intake`, which keeps what `minimize` allows (DEC-066) and nothing else;
//  - one record per canonical address within a study; a source found again updates what was extracted and never brings back an excluded record,
//    never overwrites an owner's correction and never changes whether the source can still be verified;
//  - a new record is included (DEC-065); the owner excludes, restores and corrects, and each of these outlives every later search;
//  - a source whose original is gone stays on the list, marked, and cannot support a conclusion made afterwards; a conclusion already recorded
//    keeps the records it stood on as they were;
//  - every line research writes to the log goes through the same scrubbing as the records.

import { createHash } from 'node:crypto'
import { ApiError } from '../../shared/api'
import {
  CORRECTABLE_FIELDS, EVIDENCE_FIELDS, EVIDENCE_LIMITS,
  type AnalysisResult, type Assumption, type ConclusionSnapshot, type CorrectableField, type Evidence, type EvidenceCorrections, type EvidenceRef, type EvidenceView, type ResearchPrivacyRedaction, type SourceState, type StudyRef
} from '../../shared/research'
import type { Id, IsoTime, LogLevel } from '../../shared/types'
import { isRecord } from '../assist/kit'
import { requireText } from '../channels/errors'
import type { Core } from '../core'
import { newId, tx } from '../db/database'
import { AiError } from '../ports'
import { RequestLimitReached } from './requests'
import { canonicalAddress, copiesSourceText, minimize, publicAddress, ResearchRead, sourceNames, type MinimalEvidence } from './intake'
import { childNames, researchExcerpt, scrubDiagnostic, scrubText, unresolvedCue, withoutChildNames, withoutPersonalData, type KeptPart } from './scrub'
import { FlowStore } from '../pipeline/store'
import { commentKey, findingCommentKey } from '../pipeline/people-sync'
import { normalizeIdentity } from '../pipeline/util'
import type { ResearchStudies } from './studies'
import { assumptionsFor, type LabelInput } from './labels'

interface IntakeContext { questionVersion: number; assumptions: Assumption[]; replaceReplyFacts?: boolean }

const EXTRACTED = ['channel', 'title', 'region', 'summary', 'relevance', 'quote', ...EVIDENCE_FIELDS] as const

const LIMIT: Record<CorrectableField, number> = {
  summary: EVIDENCE_LIMITS.summary, relevance: EVIDENCE_LIMITS.field, region: EVIDENCE_LIMITS.region, quote: EVIDENCE_LIMITS.quote,
  situation: EVIDENCE_LIMITS.field, difficulty: EVIDENCE_LIMITS.field, action: EVIDENCE_LIMITS.field, outcome: EVIDENCE_LIMITS.field, spending: EVIDENCE_LIMITS.field
}
const EXTRACTED_LIMIT = { ...LIMIT, channel: EVIDENCE_LIMITS.channel, title: EVIDENCE_LIMITS.title }
const PRIVATE_LINK = '[link removed for privacy]'
/** Written by migration 428, taken by `minimizeAfterUpgrade`. */
export const MINIMIZE_REQUEST = 'research.minimize_guarded_copies'
const privateCitation = (address: string): string => `private:${createHash('sha256').update(address).digest('hex')}`
const HISTORY_TEXT = new Set(['text', 'title', 'channel', 'region', 'summary', 'relevance', 'quote', 'theme', 'statement', 'source', 'contradictions', 'recommendations', ...EVIDENCE_FIELDS])

/** The names of children that the texts of a saved conclusion give away themselves, wherever in it they stand. */
function historyNames(value: unknown, key = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((entry) => historyNames(entry, key))
  if (isRecord(value)) return Object.entries(value).flatMap(([k, v]) => historyNames(v, k))
  return typeof value === 'string' && HISTORY_TEXT.has(key) ? childNames(value) : []
}

/** One text of a saved conclusion by today's rules. An assumption is the owner's own line: only the name of a child leaves it. */
const historyText = (value: string, key: string, names: readonly string[]): string =>
  key === 'statement' ? withoutChildNames(value, names) : withoutPersonalData(value, { names })

/**
 * A saved conclusion as it may be shown today (REQ-019 criterion 6). The stored row is never rewritten for this: a name or a contact that
 * today's rules recognise in it is masked on the way out, in every text, and `fields` says where. A name a reader flags later is removed from
 * the stored row itself by the marked privacy-only redaction (`redactHistory`).
 */
export function maskHistory<T>(snapshot: T, given: readonly string[] = []): { shown: T; fields: string[] } {
  const names = [...new Set([...given, ...historyNames(snapshot)])]
  const fields = new Set<string>()
  const mask = (value: unknown, key: string): unknown => {
    if (Array.isArray(value)) return value.map((entry) => mask(entry, key))
    if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mask(v, k)]))
    if (typeof value !== 'string' || !HISTORY_TEXT.has(key) || (key === 'source' && canonicalAddress(value))) return value
    const clean = historyText(value, key, names)
    if (clean !== value) fields.add(key)
    return clean
  }
  return { shown: mask(snapshot, '') as T, fields: [...fields].sort() }
}

/** The mark of a saved conclusion from which personal details were removed, in the stored row or on the way out. */
export function redactionMark(createdAt: IsoTime, redactedAt: string | null, stored: string, shown: readonly string[]): { privacyRedaction?: ResearchPrivacyRedaction } {
  const fields = [...new Set([...(JSON.parse(stored) as string[]), ...shown])].sort()
  return redactedAt || shown.length ? { privacyRedaction: { reason: 'privacy', redactedAt: redactedAt ?? createdAt, fields } } : {}
}

interface Row extends Record<(typeof EXTRACTED)[number], string> {
  id: Id
  study_id: Id
  address: string
  url: string
  origin: Evidence['origin']
  published_at: IsoTime | null
  included: number
  source_state: SourceState
  unverifiable_at: IsoTime | null
  first_seen_at: IsoTime
  last_seen_at: IsoTime
  updated_at: IsoTime
}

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

export class ResearchEvidence {
  private readonly checking = new Set<{ channelId: Id; externalId: string; url: string }>()
  private redactingSnapshot = false

  constructor(
    private readonly core: Core,
    private readonly studies: ResearchStudies
  ) {
    this.core.db.function('research_privacy_redaction_allowed', () => Number(this.redactingSnapshot))
  }

  // ───────────── reading ─────────────

  private view(row: Row, corrections: Map<Id, Map<CorrectableField, { value: string; kind: string }>>, activeLinks: Map<Id, string[]>): Evidence {
    const own = corrections.get(row.id) ?? new Map<CorrectableField, { value: string; kind: string }>()
    // Scrubbed again on the way out: a record written before a rule was added is still shown by today's rules.
    const names = [...EXTRACTED.flatMap((field) => childNames(row[field])), ...[...own.values()].flatMap((correction) => childNames(correction.value))]
    // What was extracted and still announces personal data nothing could be removed from is not shown; the owner's own correction is.
    const closed = (value: string, part: KeptPart, kept = false): string => (!kept && unresolvedCue(value, part) ? '' : value)
    const shown = (field: CorrectableField): string => closed(scrubText(own.get(field)?.value ?? row[field], LIMIT[field], { names }), field === 'quote' ? 'quote' : 'field', own.has(field) || field === 'summary')
    const included = Boolean(row.included)
    const links = activeLinks.get(row.id) ?? []
    // A grouped respondent may lose the first message but still have later verifiable
    // messages. Preserve the canonical ID and cite an active original in new views.
    const url = links.some((link) => canonicalAddress(link) === row.address) ? row.url : links[0] ?? row.url
    return {
      id: row.id, studyId: row.study_id, url: url === PRIVATE_LINK ? '' : url, origin: row.origin,
      channel: scrubText(row.channel, EVIDENCE_LIMITS.channel, { names }), title: closed(scrubText(row.title, EVIDENCE_LIMITS.title, { names }), 'title'), publishedAt: row.published_at,
      summary: shown('summary'), relevance: shown('relevance'), region: shown('region'), quote: shown('quote'),
      situation: shown('situation'), difficulty: shown('difficulty'), action: shown('action'), outcome: shown('outcome'), spending: shown('spending'),
      included, source: row.source_state, unverifiableAt: row.unverifiable_at, counts: included && row.source_state === 'verifiable',
      corrected: CORRECTABLE_FIELDS.filter((field) => own.get(field)?.kind === 'corrected'),
      firstSeenAt: row.first_seen_at, lastSeenAt: row.last_seen_at, updatedAt: row.updated_at
    }
  }

  private rows(studyId: Id, evidenceId?: Id): Evidence[] {
    const rows = this.core.db.prepare(
      `SELECT * FROM research_evidence WHERE study_id = ? ${evidenceId ? 'AND id = ?' : ''} ORDER BY first_seen_at DESC, rowid DESC`
    ).all(...(evidenceId ? [studyId, evidenceId] : [studyId])) as Row[]
    const corrections = new Map<Id, Map<CorrectableField, { value: string; kind: string }>>()
    const stored = this.core.db.prepare(
      'SELECT c.evidence_id AS id, c.field, c.value, c.kind FROM research_corrections c JOIN research_evidence e ON e.id = c.evidence_id WHERE e.study_id = ?'
    ).all(studyId) as { id: Id; field: CorrectableField; value: string; kind: string }[]
    for (const c of stored) corrections.set(c.id, (corrections.get(c.id) ?? new Map<CorrectableField, { value: string; kind: string }>()).set(c.field, c))
    const activeLinks = new Map<Id, string[]>()
    const messages = this.core.db.prepare(`SELECT evidence_id AS id, m.url FROM research_thread_messages m
      JOIN research_linked_threads l ON l.id = m.linked_thread_id
      WHERE m.study_id = ? AND m.is_own = 0 AND m.state = 'active' AND m.evidence_id IS NOT NULL AND l.thread_state = 'verifiable'
      ORDER BY m.first_seen_at, m.id`).all(studyId) as { id: Id; url: string }[]
    for (const message of messages) activeLinks.set(message.id, [...(activeLinks.get(message.id) ?? []), message.url])
    return rows.map((row) => this.view(row, corrections, activeLinks))
  }

  /** Every record of the study, newest first: excluded and unverifiable ones stay on the list with their marks. */
  list(ref: StudyRef): Evidence[] {
    return this.rows(this.studies.require(ref).id)
  }

  private one(ref: EvidenceRef): Evidence {
    const study = this.studies.require(ref)
    const [evidence] = this.rows(study.id, requireText(ref.evidenceId, 'The source'))
    if (!evidence) throw new ApiError('not_found', 'Source not found in this study.')
    return evidence
  }

  /** The records a conclusion made now may stand on: included by the owner's choice and still verifiable. */
  conclusionEvidence(ref: StudyRef): Evidence[] {
    return this.list(ref).filter((evidence) => evidence.counts)
  }

  conclusions(ref: StudyRef): ConclusionSnapshot[] {
    const study = this.studies.require(ref)
    const rows = this.core.db.prepare(
      'SELECT id, study_id AS studyId, question_version AS questionVersion, text, evidence, created_at AS createdAt, privacy_redacted_at AS redactedAt, privacy_fields_json AS privacyFields FROM research_conclusions WHERE study_id = ? ORDER BY created_at DESC, rowid DESC'
    ).all(study.id) as (Omit<ConclusionSnapshot, 'evidence'> & { evidence: string; redactedAt: string | null; privacyFields: string })[]
    return rows.map(({ evidence, redactedAt, privacyFields, ...row }) => {
      const { shown, fields } = maskHistory({ text: row.text, evidence: JSON.parse(evidence) as ConclusionSnapshot['evidence'] })
      return { ...row, ...shown, ...redactionMark(row.createdAt, redactedAt, privacyFields, fields) }
    })
  }

  overview(ref: StudyRef): EvidenceView {
    return { items: this.list(ref), conclusions: this.conclusions(ref) }
  }

  // ───────────── intake ─────────────

  /**
   * Keeps what readers found for a study. Each item is what was extracted from one source (`EvidenceInput`); what is stored is decided by
   * `minimize` alone. Call inside `ResearchStudies.startJob`, so a paused study takes nothing new.
   */
  intake(ref: StudyRef, items: readonly unknown[], context?: IntakeContext): IntakeResult {
    const result: IntakeResult = { added: [], updated: [], unchanged: [], refused: [] }
    if (!Array.isArray(items)) throw new ApiError('invalid_input', 'The sources are missing.')
    tx(this.core.db, () => {
      const study = this.studies.require(ref)
      const now = this.core.clock.now().toISOString()
      const version = context?.questionVersion ?? study.version
      const assumptions = context?.assumptions ?? assumptionsFor(this.core, study.id, version)
      if (!this.core.db.prepare('SELECT 1 FROM research_questions WHERE study_id = ? AND version = ?').get(study.id, version)) {
        throw new ApiError('invalid_input', 'Unknown question version.')
      }
      for (const item of items) {
        if (isRecord(item) && item.origin === 'web_search' && !(item.source instanceof ResearchRead)) {
          result.refused.push('The web source was not supplied for the paraphrase check.')
          continue
        }
        const names = sourceNames(item)
        const canonical = isRecord(item) ? canonicalAddress(item.url) : null
        if (canonical) this.reconcilePrivacy(ref, canonical, names)
        const minimal = minimize(item)
        if (!minimal.ok) {
          result.refused.push(minimal.reason)
          continue
        }
        const record = minimal.record
        if (this.core.db.prepare(`SELECT 1 FROM research_evidence e JOIN research_studies s ON e.study_id = s.id
          WHERE s.product_id = ? AND address = ?`).get(study.productId, privateCitation(record.address))) {
          result.refused.push('Use a public thread link without personal data or credentials.')
          continue
        }
        // A channel of another product is never linked, even through a login both products share.
        if (record.channelId !== null) this.studies.requireChannel(ref, record.channelId)
        if (record.origin !== 'reply' && this.knownOwn(study.productId, record.address)) {
          this.markMatchingSourceRemoved(ref, record.url, false)
          if (record.origin === 'owner_link' && isRecord(item) && !(item.source instanceof ResearchRead)) result.refused.push('This link refers to a message from this product.')
          continue
        }
        if (record.origin !== 'reply' && this.knownRemoved(study.productId, record.address)) {
          this.markMatchingSourceRemoved(ref, record.url, false)
          if (record.origin === 'owner_link' && isRecord(item) && !(item.source instanceof ResearchRead)) {
            result.refused.push('The original source was removed and cannot support research.')
          }
          continue
        }
        this.adoptEarlierForms(ref, study.id, record)
        const alias = record.origin === 'reply' ? undefined : this.messageAlias(study.id, record.address)
        const existing = (alias ? this.core.db.prepare('SELECT * FROM research_evidence WHERE id = ? AND study_id = ?').get(alias, study.id) :
          this.core.db.prepare('SELECT * FROM research_evidence WHERE study_id = ? AND address = ?').get(study.id, record.address)) as Row | undefined
        const id = existing?.id ?? this.insert(study.id, record, now)
        const replacing = Boolean(existing && context?.replaceReplyFacts && record.origin === 'reply')
        if (replacing) {
          this.retireReviews(id, now)
          this.core.db.prepare("UPDATE research_story_stances SET ai_stance = 'unclear' WHERE evidence_id = ?").run(id)
        }
        // A rediscovered individual reply belongs to the existing grouped story. It must not overwrite facts extracted from the group.
        const groupedAlias = Boolean(existing && alias && record.origin !== 'reply')
        const refreshed = existing && !groupedAlias ? this.refresh(existing, record, now, replacing) : false
        if (groupedAlias) this.core.db.prepare('UPDATE research_evidence SET last_seen_at = ? WHERE id = ?').run(now, id)
        if (record.channelId && record.origin !== 'reply') {
          const thread = /^https:\/\/reddit\.com\/comments\/([a-z0-9]+)(?:\/_\/[a-z0-9]+)?$/.exec(record.address)
          if (thread) this.registerThread(ref, { channelId: record.channelId, externalId: `t3_${thread[1]}`, url: record.url })
        }
        if (record.origin !== 'reply') this.protectAddress(study.productId, record.address)
        const labelled = this.storeLabels(id, record, version, assumptions, refreshed || replacing, groupedAlias)
        this.scrubRetainedAliases(ref, [id], names)
        if (!existing) result.added.push(id)
        else if (refreshed || labelled) result.updated.push(id)
        else result.unchanged.push(existing.id)
      }
      if (result.added.length || result.updated.length) this.studies.evidenceChanged(ref)
    })
    if (result.refused.length) this.log('warn', `${result.refused.length} source(s) were not kept: ${[...new Set(result.refused)].join(' ')}`)
    this.core.events.changed('research')
    return result
  }

  knownOwn(productId: Id, address: string): boolean {
    if (this.core.db.prepare("SELECT 1 FROM research_source_observations WHERE product_id = ? AND address = ? AND kind = 'own'").get(productId, address)) return true
    const confirmed = this.core.db.prepare(`SELECT a.result_url AS url FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id
      WHERE o.product_id = ? AND a.state = 'confirmed' AND a.result_url IS NOT NULL`).all(productId) as { url: string }[]
    if (confirmed.some((item) => canonicalAddress(item.url) === address)) return true
    const ownComments = this.core.db.prepare(`SELECT m.url, m.author, m.external_id AS externalId, m.channel_id AS channelId
      FROM comments m JOIN channels c ON c.id = m.channel_id WHERE c.product_id = ? AND m.is_own = 1`)
      .all(productId) as { url: string; author: string; externalId: string; channelId: Id }[]
    for (const comment of ownComments.filter((item) => canonicalAddress(item.url) === address)) {
      const channel = this.core.repos.channel(comment.channelId)
      const store = new FlowStore(this.core)
      const own = store.productAccounts(productId, channel.accountId).filter((account) => account.platform === channel.platform)
        .map((account) => normalizeIdentity(account.identity)).filter(Boolean)
      if (own.includes(normalizeIdentity(comment.author)) || store.confirmedExternalIds(channel.accountId).has(comment.externalId) ||
        store.productConfirmedExternalIds(channel).has(comment.externalId)) return true
    }
    const genericPosts = this.core.db.prepare(`SELECT d.url, d.author, d.external_id AS externalId, d.channel_id AS channelId
      FROM discussions d JOIN channels c ON c.id = d.channel_id WHERE c.product_id = ?`).all(productId) as
      { url: string; author: string; externalId: string; channelId: Id }[]
    for (const post of genericPosts.filter((item) => canonicalAddress(item.url) === address)) {
      const channel = this.core.repos.channel(post.channelId)
      const store = new FlowStore(this.core)
      const own = store.productAccounts(productId, channel.accountId).filter((account) => account.platform === channel.platform).map((account) => normalizeIdentity(account.identity)).filter(Boolean)
      if (own.includes(normalizeIdentity(post.author)) || store.productConfirmedExternalIds(channel).has(post.externalId)) return true
    }
    const messages = this.core.db.prepare(`SELECT m.url FROM research_thread_messages m JOIN research_studies s ON s.id = m.study_id
      WHERE s.product_id = ? AND m.is_own = 1`).all(productId) as { url: string }[]
    if (messages.some((message) => canonicalAddress(message.url) === address)) return true
    const threads = this.core.db.prepare(`SELECT l.url FROM research_linked_threads l JOIN research_studies s ON s.id = l.study_id
      WHERE s.product_id = ? AND l.original_is_own = 1`).all(productId) as { url: string }[]
    return threads.some((thread) => canonicalAddress(thread.url) === address)
  }

  knownRemoved(productId: Id, address: string): boolean {
    const root = address.split('/_/')[0]
    if (this.core.db.prepare("SELECT 1 FROM research_source_observations WHERE product_id = ? AND address IN (?, ?) AND kind = 'removed'").get(productId, address, root)) return true
    const messages = this.core.db.prepare(`SELECT m.url FROM research_thread_messages m JOIN research_studies s ON s.id = m.study_id
      WHERE s.product_id = ? AND m.state = 'deleted'`).all(productId) as { url: string }[]
    if (messages.some((message) => canonicalAddress(message.url) === address)) return true
    const threads = this.core.db.prepare(`SELECT l.url FROM research_linked_threads l JOIN research_studies s ON s.id = l.study_id
      WHERE s.product_id = ? AND l.thread_state = 'removed'`).all(productId) as { url: string }[]
    return threads.some((thread) => {
      const root = canonicalAddress(thread.url)
      return root && (root === address || address.startsWith(`${root}/_/`))
    })
  }

  /** A real connector read identifies a message as the product's own, even before a study links that thread. */
  observeOwn(ref: StudyRef, url: string): void {
    this.observeOwnForProduct(this.studies.require(ref).productId, url)
  }

  observeOwnForProduct(productId: Id, url: string): void {
    const address = canonicalAddress(url)
    if (!address) return
    const now = this.core.clock.now().toISOString()
    tx(this.core.db, () => {
      this.core.db.prepare("INSERT OR IGNORE INTO research_source_observations (product_id, address, kind) VALUES (?, ?, 'own')").run(productId, address)
      const messages = this.core.db.prepare(`SELECT m.id, m.url, m.study_id AS studyId, m.evidence_id AS evidenceId, m.linked_thread_id AS linkedThreadId
        FROM research_thread_messages m JOIN research_studies s ON s.id = m.study_id WHERE s.product_id = ? AND m.is_own = 0`)
        .all(productId) as { id: Id; url: string; studyId: Id; evidenceId: Id | null; linkedThreadId: Id }[]
      for (const message of messages.filter((item) => canonicalAddress(item.url) === address)) {
        this.core.db.prepare(`UPDATE research_thread_messages SET is_own = 1, author_key = 'own', story_key = NULL,
          evidence_id = NULL, extraction_pending = 0, excerpt = '', updated_at = ? WHERE id = ?`).run(now, message.id)
        this.uncountReplies(message.linkedThreadId, 1)
        this.core.db.prepare(`UPDATE research_clarification_reviews SET invalidated_at = ?
          WHERE invalidated_at IS NULL AND clarification_id IN (SELECT id FROM research_clarification_drafts WHERE target_message_id = ?)`).run(now, message.id)
        if (message.evidenceId) {
          this.setSourceState({ productId: productId, studyId: message.studyId, evidenceId: message.evidenceId }, 'unverifiable')
          this.core.db.prepare("UPDATE research_thread_messages SET extraction_pending = 1 WHERE evidence_id = ? AND state = 'active'").run(message.evidenceId)
        }
        this.studies.evidenceChanged({ productId: productId, studyId: message.studyId })
      }
      this.markProductSourcesRemoved(productId, url, false)
    })
  }

  /**
   * Buyer messages of a linked thread turned out to be the product's own: they are no longer new replies. The thread's number goes down by as
   * many as it still counts (never below zero: a number already acknowledged by a summary is not touched), and the study's number by the same.
   */
  uncountReplies(linkedThreadId: Id, count: number): void {
    if (!(count > 0)) return
    const thread = this.core.db.prepare('SELECT study_id AS studyId, new_replies AS newReplies FROM research_linked_threads WHERE id = ?')
      .get(linkedThreadId) as { studyId: Id; newReplies: number } | undefined
    const taken = Math.min(count, thread?.newReplies ?? 0)
    if (!thread || taken <= 0) return
    this.core.db.prepare('UPDATE research_linked_threads SET new_replies = new_replies - ? WHERE id = ?').run(taken, linkedThreadId)
    this.core.db.prepare('UPDATE research_studies SET new_replies = MAX(0, new_replies - ?) WHERE id = ?').run(taken, thread.studyId)
  }

  /** A monotonically increasing revision across a thread's explicit source observations. */
  removalRevision(ref: StudyRef, url: string): number {
    const address = canonicalAddress(url)
    if (!address) return 0
    const row = this.core.db.prepare(`SELECT COALESCE(SUM(revision), 0) AS revision FROM research_source_observations
      WHERE product_id = ? AND (address = ? OR address LIKE ?)`)
      .get(this.studies.require(ref).productId, address, `${address}/_/%`) as { revision: number }
    return row.revision
  }

  messageAlias(studyId: Id, address: string): Id | undefined {
    const rows = this.core.db.prepare(`SELECT url, evidence_id AS evidenceId FROM research_thread_messages
      WHERE study_id = ? AND is_own = 0 AND evidence_id IS NOT NULL ORDER BY first_seen_at, id`).all(studyId) as { url: string; evidenceId: Id }[]
    return rows.find((m) => canonicalAddress(m.url) === address)?.evidenceId
  }

  private retireReviews(id: Id, now: IsoTime): void {
    const records = this.core.db.prepare(`SELECT field AS label, value, kind FROM research_corrections WHERE evidence_id = ? AND field <> 'quote'
      UNION ALL SELECT label, value, kind FROM research_label_reviews WHERE evidence_id = ?`).all(id, id) as { label: string; value: string; kind: string }[]
    for (const record of records) this.core.db.prepare('INSERT INTO research_retired_reviews VALUES (?, ?, ?, ?, ?, ?)')
      .run(newId(), id, record.label, scrubText(record.value, 500), record.kind, now)
    this.core.db.prepare('DELETE FROM research_corrections WHERE evidence_id = ?').run(id)
    this.core.db.prepare('DELETE FROM research_label_reviews WHERE evidence_id = ?').run(id)
  }

  /**
   * Records kept before every form of a Reddit thread link (any host of the site, a profile prefix, a wrapped mobile page) was known as one
   * address stand under the form they were found in, one record per form. When the thread is read again, the earliest of them takes the
   * thread's address and the others join it, with the owner's choices and corrections; they stay on the list, marked, and count nothing.
   */
  private adoptEarlierForms(ref: StudyRef, studyId: Id, record: MinimalEvidence): void {
    if (!record.address.startsWith('https://reddit.com/comments/')) return
    const earlier = (this.core.db.prepare(`SELECT id, address FROM research_evidence WHERE study_id = ? AND address <> ? AND address LIKE '%reddit.com/%'
      AND id NOT IN (SELECT alias_id FROM research_evidence_aliases) ORDER BY first_seen_at, id`).all(studyId, record.address) as { id: Id; address: string }[])
      .filter((row) => canonicalAddress(row.address) === record.address)
    if (!earlier.length) return
    let target = this.core.db.prepare('SELECT id FROM research_evidence WHERE study_id = ? AND address = ?').get(studyId, record.address) as { id: Id } | undefined
    if (!target) {
      target = earlier.shift()!
      this.core.db.prepare('UPDATE research_evidence SET address = ?, url = ? WHERE id = ?').run(record.address, record.url, target.id)
    }
    if (earlier.length) this.mergeReplyAliases(ref, target.id, earlier.map((row) => row.id))
  }

  /** Keep the earliest selected story and its curation when several message addresses become one respondent story. */
  mergeReplyAliases(ref: StudyRef, targetId: Id, aliasIds: readonly Id[]): void {
    const study = this.studies.require(ref)
    const now = this.core.clock.now().toISOString()
    tx(this.core.db, () => {
      const target = this.core.db.prepare('SELECT id FROM research_evidence WHERE study_id = ? AND id = ?').get(study.id, targetId)
      if (!target) throw new ApiError('not_found', 'Source not found in this study.')
      let merged = false
      for (const alias of new Set(aliasIds)) {
        if (alias === targetId) continue
        const row = this.core.db.prepare('SELECT included FROM research_evidence WHERE study_id = ? AND id = ?').get(study.id, alias) as { included: number } | undefined
        if (!row) continue
        if (!this.core.db.prepare('INSERT OR IGNORE INTO research_evidence_aliases (alias_id, target_id) VALUES (?, ?)').run(alias, targetId).changes) continue
        merged = true
        // A removed message cannot contribute its old corrections to a new group.
        const original = this.core.db.prepare('SELECT address FROM research_evidence WHERE id = ?').get(alias) as { address: string }
        if (!this.knownRemoved(study.productId, original.address) && !this.knownOwn(study.productId, original.address)) {
          if (!row.included) this.core.db.prepare('UPDATE research_evidence SET included = 0 WHERE id = ?').run(targetId)
          this.core.db.prepare(`INSERT OR IGNORE INTO research_corrections (evidence_id, field, value, corrected_at, kind)
            SELECT ?, field, value, corrected_at, kind FROM research_corrections WHERE evidence_id = ?`).run(targetId, alias)
          this.keepOneQuote(targetId)
          this.core.db.prepare(`INSERT OR IGNORE INTO research_label_reviews SELECT ?, label, value, kind FROM research_label_reviews WHERE evidence_id = ?`).run(targetId, alias)
          this.core.db.prepare(`INSERT OR IGNORE INTO research_story_stances SELECT ?, assumption_id, question_version, statement, ai_stance FROM research_story_stances WHERE evidence_id = ?`).run(targetId, alias)
          this.core.db.prepare(`INSERT OR IGNORE INTO research_evidence_versions (evidence_id, question_version, labels_pending) SELECT ?, question_version, labels_pending FROM research_evidence_versions WHERE evidence_id = ?`).run(targetId, alias)
        }
        this.retireReviews(alias, now)
        this.core.db.prepare("UPDATE research_evidence SET quote = '' WHERE id = ?").run(alias)
        this.core.db.prepare('UPDATE research_thread_messages SET evidence_id = ? WHERE study_id = ? AND evidence_id = ?').run(targetId, study.id, alias)
        this.core.db.prepare("UPDATE research_evidence SET source_state = 'unverifiable', unverifiable_at = ?, updated_at = ? WHERE id = ?").run(now, now, alias)
      }
      if (merged) this.studies.evidenceChanged(ref)
    })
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

  /** Owner wording replaces the extracted quote. Never persist two current excerpts of one source. */
  private keepOneQuote(id: Id): void {
    this.core.db.prepare(`UPDATE research_evidence SET quote = '' WHERE id = ? AND EXISTS
      (SELECT 1 FROM research_corrections WHERE evidence_id = ? AND field = 'quote')`).run(id, id)
  }

  /** Identity sets retain every source row after grouping; a new name hint protects retired aliases, too. */
  private aliasGroup(ids: readonly Id[]): Id[] {
    const aliases = this.core.db.prepare('SELECT alias_id AS alias, target_id AS target FROM research_evidence_aliases').all() as { alias: Id; target: Id }[]
    const group = new Set(ids)
    let changed = true
    while (changed) {
      changed = false
      for (const { alias, target } of aliases) {
        if (group.has(alias) === group.has(target)) continue
        group.add(alias)
        group.add(target)
        changed = true
      }
    }
    return [...group]
  }

  scrubRetainedAliases(ref: StudyRef, ids: readonly Id[], names: readonly string[]): boolean {
    const study = this.studies.require(ref)
    const scoped = this.aliasGroup(ids).filter((id) => this.core.db.prepare('SELECT 1 FROM research_evidence WHERE id = ? AND study_id = ?').get(id, study.id))
    let changed = false
    for (const id of scoped) changed = this.scrubRetained(id, names) || changed
    if (names.length) {
      this.redactHistory(study.id, names)
      // Old installations may have retained raw research diagnostics. Only the
      // research logger has enough scope here; other diagnostic streams are untouched.
      const logs = this.core.db.prepare("SELECT id, message FROM log_events WHERE source = 'research'").all() as { id: number; message: string }[]
      for (const log of logs) {
        const links = log.message.match(/https?:\/\/[^\s<>'")\]]+/g) ?? []
        const safeLinks = links.filter((link) => publicAddress(link, names))
        const clean = scrubDiagnostic(log.message, { names, keepLinks: safeLinks })
        if (clean !== log.message) this.core.db.prepare('UPDATE log_events SET message = ? WHERE id = ?').run('Research diagnostic removed for privacy.', log.id)
      }
    }
    return changed
  }

  /** An extraction can identify a sensitive address or name after the first collection.
   * Keep a non-usable identity digest so a later reader cannot resurrect the citation.
   */
  private reconcilePrivacy(ref: StudyRef, canonical: string, names: readonly string[]): void {
    const study = this.studies.require(ref)
    const rows = this.core.db.prepare(`SELECT e.id, e.study_id AS studyId, e.url, e.address FROM research_evidence e
      JOIN research_studies s ON s.id = e.study_id WHERE s.product_id = ? AND e.address IN (?, ?)`)
      .all(study.productId, canonical, privateCitation(canonical)) as { id: Id; studyId: Id; url: string; address: string }[]
    for (const row of rows) {
      const scoped = { productId: study.productId, studyId: row.studyId }
      this.scrubRetainedAliases(scoped, [row.id], names)
      if (row.url === PRIVATE_LINK || publicAddress(row.url, names)) continue
      this.core.db.prepare('UPDATE research_evidence SET address = ?, url = ? WHERE id = ?').run(privateCitation(row.address), PRIVATE_LINK, row.id)
      this.setSourceState({ ...scoped, evidenceId: row.id }, 'unverifiable')
      this.redactHistory(row.studyId, names, canonical)
    }
  }

  /** Privacy-only masking is the sole permitted historical edit. Count membership, labels,
   * stance values, timestamps and all other non-text fields are retained byte-for-byte.
   */
  private redactHistory(studyId: Id, names: readonly string[], sensitiveAddress?: string): void {
    // What the AI wrote from the texts as they were is not kept: the next recalculation reads the redacted stories again.
    this.core.db.prepare('UPDATE research_insights SET insights_key = NULL, insights_json = NULL WHERE study_id = ?').run(studyId)
    const rows = this.core.db.prepare(`SELECT id, text, evidence, analysis_json AS analysis, privacy_fields_json AS fields
      FROM research_conclusions WHERE study_id = ?`).all(studyId) as
      { id: Id; text: string; evidence: string; analysis: string | null; fields: string }[]
    for (const row of rows) {
      const fields = new Set<string>(JSON.parse(row.fields) as string[])
      // A name one text of the conclusion gives away is removed from all of them.
      const known = [...new Set([...names, ...historyNames({ text: row.text, evidence: JSON.parse(row.evidence), analysis: row.analysis === null ? null : JSON.parse(row.analysis) })])]
      let changed = false
      const redact = (value: unknown, key: string): unknown => {
        if (Array.isArray(value)) return value.map((entry) => redact(entry, key))
        if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v, k)]))
        if (typeof value !== 'string') return value
        let clean = value
        if (key === 'id' || key === 'url' || (key === 'source' && canonicalAddress(value))) {
          const canonical = canonicalAddress(value)
          if (canonical && (canonical === sensitiveAddress || !publicAddress(value, names))) clean = key === 'id' ? privateCitation(canonical) : ''
        } else if (HISTORY_TEXT.has(key)) clean = historyText(value, key, known)
        if (clean !== value) {
          changed = true
          fields.add(key)
        }
        return clean
      }
      const text = redact(row.text, 'text') as string
      const evidence = JSON.stringify(redact(JSON.parse(row.evidence), 'evidence'))
      const analysis = row.analysis === null ? null : JSON.stringify(redact(JSON.parse(row.analysis), 'analysis'))
      if (!changed) continue
      try {
        this.redactingSnapshot = true
        this.core.db.prepare(`UPDATE research_conclusions SET text = ?, evidence = ?, analysis_json = ?,
          privacy_redacted_at = ?, privacy_fields_json = ? WHERE id = ?`).run(
          text, evidence, analysis, this.core.clock.now().toISOString(), JSON.stringify([...fields].sort()), row.id)
      } finally {
        this.redactingSnapshot = false
      }
    }
  }

  /** A later read or owner edit may identify a name present in retained fields or an earlier correction. */
  private scrubRetained(id: Id, given: readonly string[]): boolean {
    const row = this.core.db.prepare('SELECT * FROM research_evidence WHERE id = ?').get(id) as Row
    const corrections = this.core.db.prepare('SELECT field, value FROM research_corrections WHERE evidence_id = ?').all(id) as
      { field: CorrectableField; value: string }[]
    const ai = this.core.db.prepare('SELECT theme FROM research_story_analysis WHERE evidence_id = ?').get(id) as { theme: string } | undefined
    const review = this.core.db.prepare("SELECT value FROM research_label_reviews WHERE evidence_id = ? AND label = 'theme'").get(id) as { value: string } | undefined
    const retired = this.core.db.prepare('SELECT id, value FROM research_retired_reviews WHERE evidence_id = ?').all(id) as { id: Id; value: string }[]
    const messages = this.core.db.prepare('SELECT id, excerpt FROM research_thread_messages WHERE evidence_id = ? AND excerpt <> ?').all(id, '') as { id: Id; excerpt: string }[]
    const names = [...new Set([...given, ...EXTRACTED.flatMap((field) => childNames(row[field])),
      ...corrections.flatMap((c) => childNames(c.value)), ...childNames(ai?.theme ?? ''), ...childNames(review?.value ?? '')])]
    if (!names.length) return false
    const values = Object.fromEntries(EXTRACTED.map((field) => [field, scrubText(row[field], EXTRACTED_LIMIT[field], { names })]))
    let changed = EXTRACTED.some((field) => values[field] !== row[field])
    if (changed) this.core.db.prepare(`UPDATE research_evidence SET ${EXTRACTED.map((field) => `${field} = @${field}`).join(', ')} WHERE id = @id`).run({ ...values, id })
    for (const { field, value } of corrections) {
      const clean = scrubText(value, LIMIT[field], { names })
      if (clean === value) continue
      this.core.db.prepare('UPDATE research_corrections SET value = ? WHERE evidence_id = ? AND field = ?').run(clean, id, field)
      changed = true
    }
    for (const entry of retired) {
      const clean = scrubText(entry.value, 500, { names })
      if (clean !== entry.value) {
        this.core.db.prepare('UPDATE research_retired_reviews SET value = ? WHERE id = ?').run(clean, entry.id)
        changed = true
      }
    }
    if (review) {
      const clean = scrubText(review.value, 120, { names })
      if (clean !== review.value) {
        this.core.db.prepare("UPDATE research_label_reviews SET value = ? WHERE evidence_id = ? AND label = 'theme'").run(clean, id)
        changed = true
      }
    }
    if (ai) {
      const clean = scrubText(ai.theme, 120, { names })
      if (clean !== ai.theme) {
        this.core.db.prepare('UPDATE research_story_analysis SET theme = ? WHERE evidence_id = ?').run(clean, id)
        changed = true
      }
    }
    for (const message of messages) {
      const clean = scrubText(message.excerpt, EVIDENCE_LIMITS.quote, { names })
      if (clean !== message.excerpt) {
        this.core.db.prepare('UPDATE research_thread_messages SET excerpt = ? WHERE id = ?').run(clean, message.id)
        changed = true
      }
    }
    return changed
  }

  /** A source found again: what was extracted is brought up to date. Inclusion, corrections and the verifiable mark are not touched. */
  private refresh(existing: Row, record: MinimalEvidence, now: IsoTime, replacing = false): boolean {
    // What a later read does not say is not erased: a date or a region once known stays known.
    // Keep the first origin and its channel together. A web rediscovery must not replace
    // the connected community with "reddit.com" or clear fields a later labelling pass added.
    const sameOrigin = record.origin === existing.origin
    const next = {
      ...record, publishedAt: replacing ? record.publishedAt : record.publishedAt ?? existing.published_at, region: replacing || record.origin === 'reply' || record.origin === 'community' ? record.region : record.region || existing.region,
      channel: sameOrigin ? record.channel || existing.channel : existing.channel || record.channel,
      channelId: sameOrigin ? record.channelId : null
    }
    if (!replacing) next.title ||= existing.title
    if (!replacing && record.origin !== 'reply') next.quote ||= existing.quote
    if (!replacing && (!sameOrigin || (!record.labels && record.origin !== 'reply'))) {
      for (const field of EVIDENCE_FIELDS) next[field] ||= existing[field]
    }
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

  /** The reader supplies bounded labels and the question context captured at dispatch. */
  private storeLabels(id: Id, record: MinimalEvidence, version: number | null, assumptions: Assumption[], changed: boolean, preserveFacts = false): boolean {
    const labels = record.labels
    const existing = this.core.db.prepare('SELECT * FROM research_story_analysis WHERE evidence_id = ?').get(id) as
      { labelled: number; payment: string; price: string; scenario: string; theme: string } | undefined
    const clear = changed && !labels
    const next = labels ?? { payment: 'no_data', price: '', scenario: 'other', theme: '', stances: [] }
    const revise = !preserveFacts && Boolean(labels || clear || !existing)
    let updated = false
    if (version !== null) {
      updated = this.core.db.prepare(`INSERT INTO research_evidence_versions (evidence_id, question_version, labels_pending) VALUES (?, ?, ?)
        ON CONFLICT(evidence_id, question_version) DO UPDATE SET labels_pending = excluded.labels_pending
        WHERE labels_pending <> excluded.labels_pending`).run(id, version, Number(!labels)).changes > 0
    }
    if (revise) {
      const labelled = Number(Boolean(labels))
      const labelsChanged = !existing || existing.labelled !== labelled || existing.payment !== next.payment || existing.price !== next.price ||
        existing.scenario !== next.scenario || existing.theme !== next.theme
      updated ||= labelsChanged
      if (labelsChanged) this.core.db.prepare(`
        INSERT INTO research_story_analysis (evidence_id, question_version, labelled, payment, price, scenario, theme)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(evidence_id) DO UPDATE SET labelled = excluded.labelled, payment = excluded.payment, price = excluded.price,
          scenario = excluded.scenario, theme = excluded.theme
      `).run(id, version, labelled, next.payment, next.price, next.scenario, next.theme)
    }
    for (const assumption of assumptions) {
      const stance = next.stances.find((entry) => entry.assumptionId === assumption.id)?.stance ?? 'unclear'
      const result = this.core.db.prepare(`
        INSERT INTO research_story_stances (evidence_id, assumption_id, question_version, statement, ai_stance)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(evidence_id, assumption_id, question_version) DO UPDATE SET ai_stance = excluded.ai_stance
        WHERE ? AND ai_stance <> excluded.ai_stance
      `).run(id, assumption.id, version, assumption.statement, stance, Number(Boolean(labels || clear)))
      updated ||= result.changes > 0
    }
    return updated
  }

  /** Upgrade or retry a pending extraction using only the already minimized story. */
  labelFromSummary(ref: EvidenceRef, fields: Record<(typeof EVIDENCE_FIELDS)[number], string>, labels: LabelInput,
    names: string[], version: number | null, assumptions: Assumption[]): boolean {
    const study = this.studies.require(ref)
    const row = this.core.db.prepare('SELECT * FROM research_evidence WHERE id = ? AND study_id = ?')
      .get(ref.evidenceId, study.id) as Row | undefined
    if (!row) return false
    // The model was shown the stored quote: an extracted field that repeats it would keep the quote a second time (DEC-066: one quote).
    const corrected = this.core.db.prepare("SELECT value FROM research_corrections WHERE evidence_id = ? AND field = 'quote'").get(row.id) as { value: string } | undefined
    const quotes = [row.quote, corrected?.value ?? ''].filter((quote) => quote.trim() !== '')
    const flat = (value: string): string => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    const repeatsQuote = (value: string): boolean => flat(value) !== '' && quotes.some((quote) => flat(value) === flat(quote) ||
      (flat(quote).length >= 24 && (flat(value).includes(flat(quote)) || copiesSourceText(value, quote))))
    fields = Object.fromEntries(EVIDENCE_FIELDS.map((field) => [field, repeatsQuote(fields[field] ?? '') ? '' : fields[field]])) as typeof fields
    const minimal = minimize({ ...row, ...fields, url: row.url, origin: row.origin, names, labels, publishedAt: row.published_at })
    if (!minimal.ok || !minimal.record.labels) return false
    const record = minimal.record
    tx(this.core.db, () => {
      this.core.db.prepare(`UPDATE research_evidence SET situation = @situation, difficulty = @difficulty, action = @action,
        outcome = @outcome, spending = @spending, title = @title, channel = @channel, region = @region,
        summary = @summary, relevance = @relevance, quote = @quote, updated_at = @now WHERE id = @id`)
        .run({ ...record, id: row.id, now: this.core.clock.now().toISOString() })
      this.storeLabels(row.id, record, version, assumptions, true)
      this.scrubRetainedAliases(ref, [row.id], sourceNames({ ...row, ...fields, names, labels }))
      this.keepOneQuote(row.id)
      this.studies.evidenceChanged(ref)
    })
    this.core.events.changed('research')
    return true
  }

  // ───────────── the owner's curation ─────────────

  private touched(ref: EvidenceRef): Evidence {
    this.studies.evidenceChanged(ref)
    this.core.events.changed('research')
    return this.one(ref)
  }

  /** Exclude a record from analysis or restore it. Nothing is deleted, so either can be undone at any time. */
  setIncluded(ref: EvidenceRef, included: boolean): Evidence {
    if (typeof included !== 'boolean') throw new ApiError('invalid_input', 'Choose whether the source is included.')
    const evidence = this.one(ref)
    if (evidence.included === included) return evidence
    this.core.db.prepare('UPDATE research_evidence SET included = ?, updated_at = ? WHERE id = ?').run(Number(included), this.core.clock.now().toISOString(), evidence.id)
    return this.touched(ref)
  }

  /** The owner's wording for some fields. `null` takes a correction back; an empty text says the field is unknown. */
  correct(ref: EvidenceRef, changes: EvidenceCorrections): Evidence {
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw new ApiError('invalid_input', 'The corrections are missing.')
    const evidence = this.one(ref)
    const now = this.core.clock.now().toISOString()
    let changed = false
    const names = Object.values(changes).flatMap((value) => typeof value === 'string' ? childNames(value) : [])
    tx(this.core.db, () => {
      for (const [field, value] of Object.entries(changes)) {
        const known = CORRECTABLE_FIELDS.find((f) => f === field)
        if (!known) throw new ApiError('invalid_input', 'That part of a source cannot be corrected.')
        if (value === undefined) continue
        if (value === null) {
          changed = this.core.db.prepare('DELETE FROM research_corrections WHERE evidence_id = ? AND field = ?').run(evidence.id, known).changes > 0 || changed
          continue
        }
        if (typeof value !== 'string') throw new ApiError('invalid_input', 'A correction must be text.')
        // The owner's own words are held to the same rules: no child's name, contact or exact date is kept even when typed in.
        const text = scrubText(value, LIMIT[known], { names })
        // What the rules cannot remove with confidence (a lower-case name after "my son", a contact without a handle) is refused, as it is
        // on the way in from a source: the owner rewrites it without the name.
        if (unresolvedCue(text, known === 'quote' ? 'quote' : 'field')) {
          throw new ApiError('invalid_input', 'The correction still gives personal details that could not be removed. Write it without the name or contact.')
        }
        if (known === 'summary' && text === '') throw new ApiError('invalid_input', 'A source needs a summary.')
        if (text === evidence[known]) continue
        this.core.db.prepare(`
          INSERT INTO research_corrections (evidence_id, field, value, corrected_at) VALUES (?, ?, ?, ?)
          ON CONFLICT (evidence_id, field) DO UPDATE SET value = excluded.value, corrected_at = excluded.corrected_at, kind = 'corrected'
        `).run(evidence.id, known, text, now)
        if (EVIDENCE_FIELDS.some((field) => field === known)) this.recordLabelCorrection(evidence.id, known)
        changed = true
      }
      changed = this.scrubRetainedAliases(ref, [evidence.id], names) || changed
      this.keepOneQuote(evidence.id)
      if (changed) this.core.db.prepare('UPDATE research_evidence SET updated_at = ? WHERE id = ?').run(now, evidence.id)
    })
    return changed ? this.touched(ref) : evidence
  }

  recordLabelCorrection(evidenceId: Id, label: string): void {
    this.core.db.prepare('INSERT INTO research_label_correction_events (id, evidence_id, label, created_at) VALUES (?, ?, ?, ?)')
      .run(newId(), evidenceId, label, this.core.clock.now().toISOString())
  }

  confirmField(ref: EvidenceRef, field: (typeof EVIDENCE_FIELDS)[number]): void {
    const evidence = this.one(ref)
    const result = this.core.db.prepare(`INSERT INTO research_corrections (evidence_id, field, value, corrected_at, kind) VALUES (?, ?, ?, ?, 'confirmed')
      ON CONFLICT(evidence_id, field) DO NOTHING`).run(evidence.id, field, evidence[field], this.core.clock.now().toISOString())
    if (result.changes) this.touched(ref)
  }

  // ───────────── whether the original can still be read ─────────────

  /**
   * A reader saw that the original is gone (deleted, removed, unavailable for good), or read it again. Say `unverifiable` only for an explicit
   * sign from the source: a read that failed or came back incomplete says nothing about it.
   */
  setSourceState(ref: EvidenceRef, state: SourceState): Evidence {
    if (state !== 'verifiable' && state !== 'unverifiable') throw new ApiError('invalid_input', 'Unknown source state.')
    const evidence = this.one(ref)
    if (evidence.source === state) return evidence
    const now = this.core.clock.now().toISOString()
    this.core.db.prepare('UPDATE research_evidence SET source_state = ?, unverifiable_at = ?, updated_at = ? WHERE id = ?')
      .run(state, state === 'unverifiable' ? now : null, now, evidence.id)
    return this.touched(ref)
  }

  /** A product's verified removal or own identity applies to all matching current sources, across its studies. */
  markMatchingSourceRemoved(ref: StudyRef, url: string, includeComments: boolean): void {
    this.markProductSourcesRemoved(this.studies.require(ref).productId, url, includeComments)
  }

  private markProductSourcesRemoved(productId: Id, url: string, includeComments: boolean): void {
    const address = canonicalAddress(url)
    if (!address) return
    const matches = (candidate: string): boolean => candidate === address || (includeComments && candidate.startsWith(`${address}/_/`))
    const rows = this.core.db.prepare(`SELECT e.id, e.address, e.study_id AS studyId FROM research_evidence e
      JOIN research_studies s ON s.id = e.study_id WHERE s.product_id = ? AND e.source_state = 'verifiable'`).all(productId) as { id: Id; address: string; studyId: Id }[]
    for (const row of rows) {
      if (!matches(row.address)) continue
      const active = this.core.db.prepare(`SELECT 1 FROM research_thread_messages m JOIN research_linked_threads l ON l.id = m.linked_thread_id
        WHERE m.evidence_id = ? AND m.is_own = 0 AND m.state = 'active' AND l.thread_state = 'verifiable'`).get(row.id)
      if (!active) this.setSourceState({ productId: productId, studyId: row.studyId, evidenceId: row.id }, 'unverifiable')
    }
  }

  /** A search read explicitly observed removal; update linked status before reconciling direct and grouped evidence. */
  observeRemoval(ref: StudyRef, address: string, commentExternalId?: string): void {
    this.observeRemovalForProduct(this.studies.require(ref).productId, address, commentExternalId)
  }

  observeRemovalForProduct(productId: Id, address: string, commentExternalId?: string): void {
    const now = this.core.clock.now().toISOString()
    const canonical = canonicalAddress(address)
    if (!canonical) return
    tx(this.core.db, () => {
      const removedAddress = commentExternalId ? `${canonical}/_/${commentExternalId.replace(/^t1_/, '')}` : canonical
      this.core.db.prepare(`INSERT INTO research_source_observations (product_id, address, kind) VALUES (?, ?, 'removed')
        ON CONFLICT(product_id, address, kind) DO UPDATE SET revision = revision + 1`).run(productId, removedAddress)
      const links = this.core.db.prepare(`SELECT l.id, l.url, l.study_id AS studyId FROM research_linked_threads l
        JOIN research_studies s ON s.id = l.study_id WHERE s.product_id = ?`).all(productId) as { id: Id; url: string; studyId: Id }[]
      for (const link of links) {
        if (canonicalAddress(link.url) !== canonical) continue
        const rows = this.core.db.prepare(`SELECT DISTINCT evidence_id AS id FROM research_thread_messages WHERE linked_thread_id = ?
          AND is_own = 0 AND state = 'active' AND evidence_id IS NOT NULL AND (? IS NULL OR message_external_id = ?)`)
          .all(link.id, commentExternalId ?? null, commentExternalId ?? null) as { id: Id }[]
        this.core.db.prepare(`UPDATE research_thread_messages SET state = ?, excerpt = '', unavailable_at = ?, updated_at = ?
          WHERE linked_thread_id = ? AND (? IS NULL OR message_external_id = ?)`).run(commentExternalId ? 'deleted' : 'unavailable', now, now, link.id, commentExternalId ?? null, commentExternalId ?? null)
        if (!commentExternalId) this.core.db.prepare(`UPDATE research_linked_threads SET thread_state = 'removed', removed_at = ?, last_error_kind = 'removed', last_error = ? WHERE id = ?`)
          .run(now, 'The original thread was removed.', link.id)
        for (const row of rows) {
          for (const id of this.aliasGroup([row.id])) this.retireReviews(id, now)
          this.setSourceState({ productId: productId, studyId: link.studyId, evidenceId: row.id }, 'unverifiable')
          this.core.db.prepare('UPDATE research_thread_messages SET extraction_pending = 1 WHERE evidence_id = ? AND state = ?').run(row.id, 'active')
        }
        this.studies.evidenceChanged({ productId: productId, studyId: link.studyId })
      }
      this.markProductSourcesRemoved(productId, removedAddress, !commentExternalId)
    })
    this.core.events.changed('research')
  }

  // ───────────── conclusions ─────────────

  /**
   * Records a conclusion with a copy of the records it stands on. Every one of them must be able to support a conclusion now: an excluded record
   * or one whose original is gone is refused. Later observations do not change it, except marked privacy-only removal of identified personal data.
   */
  recordConclusion(ref: StudyRef, input: { questionVersion: number; text: string; evidenceIds: readonly Id[]; analysis?: AnalysisResult }): ConclusionSnapshot {
    const study = this.studies.require(ref)
    const text = scrubText(input.text, EVIDENCE_LIMITS.conclusion)
    if (text === '') throw new ApiError('invalid_input', 'The conclusion is empty.')
    if (!Array.isArray(input.evidenceIds)) throw new ApiError('invalid_input', 'The sources of the conclusion are missing.')
    const usable = new Map(this.conclusionEvidence(ref).map((evidence) => [evidence.id, evidence]))
    const evidence = [...new Set(input.evidenceIds)].map((id) => {
      const record = usable.get(id)
      if (!record) throw new ApiError('invalid_state', 'A conclusion can stand only on included sources whose originals can still be opened.')
      return { evidenceId: record.id, url: record.url, origin: record.origin, channel: record.channel, summary: record.summary, quote: record.quote }
    })
    const known = this.core.db.prepare('SELECT 1 FROM research_questions WHERE study_id = ? AND version = ?').get(study.id, input.questionVersion)
    if (!known) throw new ApiError('invalid_input', 'The conclusion names a question this study never had.')
    const id = newId()
    this.core.db.prepare('INSERT INTO research_conclusions (id, study_id, question_version, text, evidence, created_at, analysis_json) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, study.id, input.questionVersion, text, JSON.stringify(evidence), this.core.clock.now().toISOString(), input.analysis ? JSON.stringify(input.analysis) : null)
    this.core.events.changed('research')
    return this.conclusions(ref).find((snapshot) => snapshot.id === id) as ConclusionSnapshot
  }

  // ───────────── threads that belong to a study ─────────────

  /**
   * Names a thread of a product's channel as part of a study (its own question, or a thread the owner attached). From then on the generic reader
   * of channels omits third parties' words in it. Naming the same thread again changes nothing.
   */
  registerThread(ref: StudyRef, input: { channelId: Id; externalId: string; url?: string }): void {
    const study = this.studies.require(ref)
    const channel = this.studies.requireChannel(ref, requireText(input.channelId, 'The channel'))
    const externalId = requireText(input.externalId, 'The thread')
    this.core.db.prepare('INSERT OR IGNORE INTO research_threads (study_id, channel_id, external_id, url, registered_at) VALUES (?, ?, ?, ?, ?)')
      .run(study.id, channel.id, externalId, typeof input.url === 'string' ? input.url.slice(0, 2000) : '', this.core.clock.now().toISOString())
    this.protectGenericRows(study.productId, channel.platform, externalId)
    this.core.events.changed('research')
  }

  /** Protect a candidate while access is checked, without claiming an unreadable thread for a study. */
  async checkThread<T>(ref: StudyRef, input: { channelId: Id; externalId: string; url: string }, read: () => Promise<T | null>, accept?: (verified: T) => void): Promise<T | null> {
    this.studies.requireChannel(ref, input.channelId)
    this.checking.add(input)
    try {
      const verified = await read()
      if (verified !== null) tx(this.core.db, () => {
        accept?.(verified)
        this.registerThread(ref, input)
      })
      return verified
    } finally {
      this.checking.delete(input)
    }
  }

  /** Normalize a platform thread identity consistently for generic Feed URLs and connector fullnames. */
  private rootAddress(platform: string, externalId: string): string {
    if (platform === 'reddit' && /^t3_[a-z0-9]+$/i.test(externalId)) return `https://reddit.com/comments/${externalId.slice(3).toLowerCase()}`
    return (canonicalAddress(externalId) ?? externalId).split('/_/')[0]!
  }

  /** Asked by the generic reader for every thread it stores. */
  guardsThread(channelId: Id, externalId: string): boolean {
    const scope = this.core.db.prepare('SELECT product_id AS productId, platform FROM channels WHERE id = ?').get(channelId) as { productId: Id; platform: string } | undefined
    if (!scope) return false
    const root = this.rootAddress(scope.platform, externalId)
    // Non-URL generic IDs match exactly; Reddit URL and fullname match their root.
    for (const pending of this.checking) {
      if (this.rootAddress(scope.platform, pending.externalId) !== root && this.rootAddress(scope.platform, pending.url) !== root) continue
      if (this.core.db.prepare('SELECT 1 FROM channels WHERE id = ? AND product_id = ? AND platform = ?').get(pending.channelId, scope.productId, scope.platform)) return true
    }
    const registered = this.core.db.prepare(`SELECT t.external_id AS externalId, t.url FROM research_threads t
      JOIN channels c ON c.id = t.channel_id JOIN research_studies s ON s.id = t.study_id WHERE s.product_id = ? AND c.platform = ?`)
      .all(scope.productId, scope.platform) as { externalId: string; url: string }[]
    if (registered.some((row) => this.rootAddress(scope.platform, row.externalId) === root || (row.url && this.rootAddress(scope.platform, row.url) === root))) return true
    const address = canonicalAddress(root)
    if (!address) return false
    // A Reddit citation is never a guard for an unrelated platform.
    if (address.startsWith('https://reddit.com/') && scope.platform !== 'reddit') return false
    const redditRoot = /^https:\/\/reddit\.com\/comments\/[a-z0-9]+$/.test(address)
    return Boolean(this.core.db.prepare(`SELECT 1 FROM research_evidence e JOIN research_studies s ON s.id = e.study_id
      WHERE s.product_id = ? AND (e.address = ? OR (? AND instr(e.address, ?) = 1))`).get(scope.productId, address, Number(redditRoot), `${address}/_/`))
  }

  private protectAddress(productId: Id, address: string): void {
    const thread = /^https:\/\/reddit\.com\/comments\/([a-z0-9]+)(?:\/_\/[a-z0-9]+)?$/.exec(address)
    if (thread) this.protectGenericRows(productId, 'reddit', `t3_${thread[1]}`)
    else this.protectGenericRows(productId, null, address)
  }

  /** Existing generic copies of a newly protected thread are reduced in place. */
  private protectGenericRows(productId: Id, platform: string | null, externalId: string): void {
    this.minimizeGuarded(productId, [{ platform, externalId }])
  }

  /**
   * The one place that reduces what the generic reader keeps of guarded threads: the post and its comments (`discussions`, `comments`), the Feed's
   * copy and what the AI wrote about it (`findings`, `finding_comments`, `finding_images`, `finding_translations`, `finding_assists`) and what a
   * stranger said to the owner (`people_interactions`). Row identities, our own words and everything of other products and other threads stay.
   * Called when a thread is named for a study, when a linked thread is taken out of the generic reader, and once for all known guards after an
   * upgrade (migration 428).
   */
  private minimizeGuarded(productId: Id, guards: readonly { platform: string | null; externalId: string; url?: string }[]): void {
    if (!guards.length) return
    const store = new FlowStore(this.core)
    const db = this.core.db
    for (const channel of this.core.repos.listChannels().filter((c) => c.productId === productId)) {
      const ids = new Set<string>()
      const roots = new Set<string>()
      for (const guard of guards) {
        if (guard.platform !== null && guard.platform !== channel.platform) continue
        ids.add(guard.externalId)
        for (const value of [guard.externalId, guard.url ?? '']) {
          const root = channel.platform === 'reddit' && /^t3_[a-z0-9]+$/.test(value) ? `https://reddit.com/comments/${value.slice(3)}` : canonicalAddress(value)?.split('/_/')[0]
          if (root) roots.add(root)
        }
      }
      if (!ids.size) continue
      const identities = new Set(store.productAccounts(productId, channel.accountId).filter((account) => account.platform === channel.platform).map((a) => normalizeIdentity(a.identity)).filter(Boolean))
      const ownIds = new Set([...store.confirmedExternalIds(channel.accountId), ...store.productConfirmedExternalIds(channel)])
      const matches = (id: string, url: string): boolean => ids.has(id) || roots.has(canonicalAddress(url)?.split('/_/')[0] ?? '')
      // What a stranger said stays a meeting with that person, without their words; the title stays only when the post is our own.
      const forgetWords = db.prepare("UPDATE people_interactions SET text = '', post_title = CASE WHEN ? THEN post_title ELSE '' END WHERE product_id = ? AND source_key = ?")
      const discussions = db.prepare('SELECT id, external_id, url, author FROM discussions WHERE channel_id = ?')
        .all(channel.id) as { id: Id; external_id: string; url: string; author: string }[]
      for (const discussion of discussions.filter((d) => matches(d.external_id, d.url))) {
        const ownPost = identities.has(normalizeIdentity(discussion.author)) || ownIds.has(discussion.external_id)
        if (!ownPost) {
          const body = db.prepare('SELECT title, body FROM discussions WHERE id = ?').get(discussion.id) as { title: string; body: string }
          db.prepare('UPDATE discussions SET title = ?, body = ? WHERE id = ?').run(researchExcerpt(body.title), researchExcerpt(body.body), discussion.id)
        }
        const comments = db.prepare('SELECT id, external_id, author, body FROM comments WHERE discussion_id = ?')
          .all(discussion.id) as { id: Id; external_id: string; author: string; body: string }[]
        for (const comment of comments.filter((item) => !identities.has(normalizeIdentity(item.author)) && !ownIds.has(item.external_id))) {
          db.prepare('UPDATE comments SET is_own = 0, body = ? WHERE id = ?').run(researchExcerpt(comment.body), comment.id)
          forgetWords.run(Number(ownPost), productId, commentKey(channel.id, comment.external_id))
        }
      }
      const findings = db.prepare('SELECT id, external_id, url, author, is_own FROM findings WHERE channel_id = ?')
        .all(channel.id) as { id: Id; external_id: string; url: string; author: string; is_own: number }[]
      for (const finding of findings.filter((f) => matches(f.external_id, f.url))) {
        const ownPost = identities.has(normalizeIdentity(finding.author)) || ownIds.has(finding.external_id)
        if (!ownPost) {
          // No previous AI prose (or the thread text) may bypass the guard.
          db.prepare(`UPDATE findings SET is_own = 0, title = CASE WHEN trim(title) = '' THEN '' ELSE '[source text omitted]' END,
            body = CASE WHEN trim(body) = '' THEN '' ELSE '[source text omitted]' END,
            relation = CASE WHEN trim(relation) = '' THEN '' ELSE '[source text omitted]' END, about = '',
            thread = '', reply_to = '', suggested_comment = '', analysis = '', topics_json = '[]' WHERE id = ?`).run(finding.id)
          db.prepare("UPDATE finding_images SET alt = '' WHERE finding_id = ?").run(finding.id)
          db.prepare('DELETE FROM finding_translations WHERE finding_id = ?').run(finding.id)
        } else {
          // The translation of our own post stays; the strangers' comments translated with it do not.
          db.prepare(`UPDATE finding_translations SET result_json = json_set(result_json, '$.comments', json('[]'))
            WHERE finding_id = ? AND json_valid(result_json) AND json_array_length(result_json, '$.comments') > 0`).run(finding.id)
        }
        // An own post's analysis and explanation can still describe third-party replies.
        db.prepare("UPDATE findings SET thread = '', about = '', reply_to = '', suggested_comment = '', analysis = '', topics_json = '[]' WHERE id = ?").run(finding.id)
        db.prepare('DELETE FROM finding_assists WHERE finding_id = ?').run(finding.id)
        const comments = db.prepare('SELECT id, author, text, url FROM finding_comments WHERE finding_id = ?').all(finding.id) as { id: Id; author: string; text: string; url: string }[]
        for (const comment of comments.filter((item) => !identities.has(normalizeIdentity(item.author)))) {
          // Before the text goes: the key of a comment without an address of its own is made of that text.
          forgetWords.run(Number(ownPost), productId, findingCommentKey(channel.id, finding.external_id, comment))
          db.prepare('UPDATE finding_comments SET text = ? WHERE id = ?').run(researchExcerpt(comment.text), comment.id)
        }
        // A comment whose text was already omitted is found by where it stands: under this post.
        const places = [...new Set([finding.url, ...comments.map((comment) => comment.url.trim())].filter((url) => url !== ''))]
        for (const url of places) {
          db.prepare(`UPDATE people_interactions SET text = '', post_title = CASE WHEN ? THEN post_title ELSE '' END
            WHERE product_id = ? AND channel_id = ? AND url = ? AND substr(source_key, 1, 2) = 'f:' AND (text <> '' OR post_title <> '')`).run(Number(ownPost), productId, channel.id, url)
        }
      }
    }
  }

  /**
   * After an upgrade, every thread a study already guards is reduced once by today's rule (migration 428 leaves the request in `settings`): an
   * earlier version reduced fewer tables. Nothing happens on any later start.
   */
  minimizeAfterUpgrade(): void {
    const requested = this.core.db.prepare('SELECT 1 FROM settings WHERE key = ?').get(MINIMIZE_REQUEST)
    if (!requested) return
    tx(this.core.db, () => {
      const products = this.core.db.prepare('SELECT DISTINCT product_id AS id FROM research_studies').all() as { id: Id }[]
      for (const product of products) {
        const threads = this.core.db.prepare(`SELECT c.platform, t.external_id AS externalId, t.url FROM research_threads t
          JOIN channels c ON c.id = t.channel_id JOIN research_studies s ON s.id = t.study_id WHERE s.product_id = ?`)
          .all(product.id) as { platform: string; externalId: string; url: string }[]
        const linked = this.core.db.prepare(`SELECT json_extract(l.target_json, '$.platform') AS platform, l.external_id AS externalId, l.url
          FROM research_linked_threads l JOIN research_studies s ON s.id = l.study_id WHERE s.product_id = ?`)
          .all(product.id) as { platform: string | null; externalId: string; url: string }[]
        const sources = (this.core.db.prepare(`SELECT e.address FROM research_evidence e JOIN research_studies s ON s.id = e.study_id
          WHERE s.product_id = ?`).all(product.id) as { address: string }[]).map(({ address }) => {
          const thread = /^https:\/\/reddit\.com\/comments\/([a-z0-9]+)(?:\/_\/[a-z0-9]+)?$/.exec(address)
          return thread ? { platform: 'reddit', externalId: `t3_${thread[1]}` } : { platform: null, externalId: address }
        })
        this.minimizeGuarded(product.id, [...threads, ...linked.filter((link) => link.platform !== null), ...sources])
      }
      this.core.db.prepare('DELETE FROM settings WHERE key = ?').run(MINIMIZE_REQUEST)
    })
  }

  /**
   * True when `externalId` is an owner-linked research question thread for the product of `channelId` on the same platform.
   * Linked research threads are routed away from generic full-text ingestion, opportunity creation, triage and automatic replies (REQ-021).
   */
  isLinkedThread(channelId: Id, externalId: string): boolean {
    const scope = this.core.db.prepare('SELECT product_id AS productId, platform FROM channels WHERE id = ?').get(channelId) as { productId: Id; platform: string } | undefined
    if (!scope) return false
    const root = this.rootAddress(scope.platform, externalId)
    const links = this.core.db.prepare(`SELECT l.external_id AS externalId, l.url FROM research_linked_threads l
      JOIN research_studies s ON s.id = l.study_id WHERE s.product_id = ? AND json_extract(l.target_json, '$.platform') = ?`)
      .all(scope.productId, scope.platform) as { externalId: string; url: string }[]
    return links.some((row) => this.rootAddress(scope.platform, row.externalId) === root || this.rootAddress(scope.platform, row.url) === root)
  }

  /**
   * Cleans generic discussion/comment/finding/opportunity rows that monitoring may have stored BEFORE a thread was linked to a study (DEC-067, REQ-021).
   * Pending generic opportunities are cancelled (approvals invalidated) so automatic replies can never run; unreferenced third-party rows are removed
   * and any row still referenced by a sent/in-flight action has third-party text replaced by an omission marker.
   */
  quarantineGenericThread(productId: Id, channelId: Id, externalId: string): void {
    const channel = this.core.db.prepare('SELECT platform FROM channels WHERE id = ? AND product_id = ?').get(channelId, productId) as { platform: string } | undefined
    if (!channel) return
    // Every copy that will stay (a row a sent action still refers to, a meeting with a person, a picture's description) is reduced first, while
    // the rows that say which copies belong to this thread are still there.
    this.minimizeGuarded(productId, [{ platform: channel.platform, externalId }])
    const now = this.core.clock.now().toISOString()
    const reason = 'This thread belongs to a research study; automatic replies are disabled.'
    const withdrawable = "('discovered','analyzing','needs_user','no_reply','draft','awaiting_approval','ready','deferred','error')"
    const locked = "('sending','confirmed','unknown_result')"

    const discussions = this.core.db.prepare(`
      SELECT d.id, d.channel_id, d.title, d.body
        FROM discussions d
        JOIN channels c ON c.id = d.channel_id
       WHERE c.product_id = ? AND c.platform = ? AND d.external_id = ?
    `).all(productId, channel.platform, externalId) as { id: Id; channel_id: Id; title: string; body: string }[]

    for (const d of discussions) {
      // Cancel all unsent opportunities on this discussion or its comments and invalidate their approvals.
      const pendingOpps = this.core.db.prepare(`
        SELECT id FROM opportunities
         WHERE (discussion_id = ? OR comment_id IN (SELECT id FROM comments WHERE discussion_id = ?))
           AND state IN ${withdrawable}
      `).all(d.id, d.id) as { id: Id }[]
      for (const opp of pendingOpps) {
        this.core.db.prepare(`
          UPDATE approvals SET invalidated_at = ?, invalid_reason = ?
           WHERE invalidated_at IS NULL AND draft_id IN (SELECT id FROM drafts WHERE opportunity_id = ?)
        `).run(now, reason, opp.id)
        this.core.db.prepare('UPDATE opportunities SET state = ?, reason = ?, scheduled_at = NULL, updated_at = ? WHERE id = ?')
          .run('cancelled', reason, now, opp.id)
      }

      // Remove people_interactions derived from this discussion's comments.
      const comments = this.core.db.prepare('SELECT id, external_id, body, is_own FROM comments WHERE discussion_id = ?')
        .all(d.id) as { id: Id; external_id: string; body: string; is_own: number }[]
      for (const c of comments) {
        this.core.db.prepare('DELETE FROM people_interactions WHERE product_id = ? AND source_key = ?')
          .run(productId, `c:${d.channel_id}:${c.external_id}`)
        const hasLocked = this.core.db.prepare(`SELECT 1 FROM opportunities WHERE comment_id = ? AND state IN ${locked} LIMIT 1`).get(c.id) !== undefined
        if (hasLocked) {
          if (!c.is_own) this.core.db.prepare('UPDATE comments SET body = ? WHERE id = ?').run(researchExcerpt(c.body), c.id)
        } else {
          this.core.db.prepare('DELETE FROM comments WHERE id = ?').run(c.id)
        }
      }

      const stillReferenced =
        this.core.db.prepare(`SELECT 1 FROM opportunities WHERE discussion_id = ? AND state IN ${locked} LIMIT 1`).get(d.id) !== undefined ||
        this.core.db.prepare('SELECT 1 FROM comments WHERE discussion_id = ? LIMIT 1').get(d.id) !== undefined
      if (stillReferenced) {
        this.core.db.prepare('UPDATE discussions SET title = ?, body = ? WHERE id = ?').run(researchExcerpt(d.title), researchExcerpt(d.body), d.id)
      } else {
        this.core.db.prepare('DELETE FROM discussions WHERE id = ?').run(d.id)
      }
    }

    // Clean any pre-existing Feed findings for this linked thread.
    const findings = this.core.db.prepare(`
      SELECT f.id, f.title, f.relation, f.about, f.thread, f.reply_to, f.suggested_comment, f.opportunity_id
        FROM findings f
        JOIN channels c ON c.id = f.channel_id
       WHERE f.product_id = ? AND c.platform = ? AND f.external_id = ?
    `).all(productId, channel.platform, externalId) as {
      id: Id; title: string; relation: string; about: string; thread: string; reply_to: string; suggested_comment: string; opportunity_id: Id | null
    }[]
    for (const f of findings) {
      this.core.db.prepare('DELETE FROM finding_comments WHERE finding_id = ?').run(f.id)
      const hasLocked = f.opportunity_id !== null &&
        this.core.db.prepare(`SELECT 1 FROM opportunities WHERE id = ? AND state IN ${locked} LIMIT 1`).get(f.opportunity_id) !== undefined
      if (hasLocked) {
        this.core.db.prepare('UPDATE findings SET title = ?, relation = ?, about = ?, thread = ?, reply_to = ?, suggested_comment = ? WHERE id = ?')
          .run(researchExcerpt(f.title), researchExcerpt(f.relation), researchExcerpt(f.about), '', '', '', f.id)
      } else {
        this.core.db.prepare('DELETE FROM findings WHERE id = ?').run(f.id)
      }
    }
  }

  // ───────────── diagnostics ─────────────

  /** The only way research writes to the log. `links` are source links that may stay readable in the line. */
  log(level: LogLevel, message: string, links: readonly string[] = [], channelId: Id | null = null): void {
    this.core.log.log(level, 'research', scrubDiagnostic(message, { keepLinks: links }), channelId)
  }

  /** A failure of research work, in words that are safe to show and to keep. */
  failure(error: unknown, _links: readonly string[] = []): string {
    if (error instanceof RequestLimitReached) return error.message
    if (error instanceof AiError && error.kind === 'cancelled') return 'Research work was stopped.'
    if (error instanceof AiError && error.kind === 'unavailable') return 'Choose an available AI engine in Settings to read research stories.'
    if (error instanceof AiError && error.kind === 'timeout') return 'The AI engine did not answer in time. Retry this step.'
    if (error instanceof AiError && error.kind === 'invalid_output') return 'The AI engine answered in a form that could not be used. Retry this step.'
    return 'Research work could not finish. Try again when the source and AI engine are available.'
  }
}
