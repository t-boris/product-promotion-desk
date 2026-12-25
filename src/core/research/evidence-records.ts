// The records of a study as they are stored and as they are shown, and the two marks a record carries: whether the owner includes it and
// whether its original can still be read.

import { ApiError } from '../../shared/api'
import {
  CORRECTABLE_FIELDS, EVIDENCE_FIELDS, EVIDENCE_LIMITS,
  type CorrectableField, type Evidence, type EvidenceRef, type SourceState, type StudyRef
} from '../../shared/research'
import type { Id, IsoTime } from '../../shared/types'
import { requireText } from '../channels/errors'
import type { Core } from '../core'
import { PRIVATE_LINK } from './evidence-addresses'
import { canonicalAddress } from './intake'
import { childNames, scrubText, unresolvedCue, type KeptPart } from './scrub'
import type { ResearchStudies } from './studies'

/** The columns filled with what was extracted from a source. */
export const EXTRACTED = ['channel', 'title', 'region', 'summary', 'relevance', 'quote', ...EVIDENCE_FIELDS] as const

export const LIMIT: Record<CorrectableField, number> = {
  summary: EVIDENCE_LIMITS.summary, relevance: EVIDENCE_LIMITS.field, region: EVIDENCE_LIMITS.region, quote: EVIDENCE_LIMITS.quote,
  situation: EVIDENCE_LIMITS.field, difficulty: EVIDENCE_LIMITS.field, action: EVIDENCE_LIMITS.field, outcome: EVIDENCE_LIMITS.field, spending: EVIDENCE_LIMITS.field
}

export interface EvidenceRow extends Record<(typeof EXTRACTED)[number], string> {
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

/** The owner's wording of one record, by field. */
type OwnWording = Map<CorrectableField, { value: string; kind: string }>

export class EvidenceRecords {
  constructor(
    private readonly core: Core,
    private readonly studies: ResearchStudies
  ) {}

  private view(row: EvidenceRow, corrections: Map<Id, OwnWording>, activeLinks: Map<Id, string[]>): Evidence {
    const own: OwnWording = corrections.get(row.id) ?? new Map()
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
    ).all(...(evidenceId ? [studyId, evidenceId] : [studyId])) as EvidenceRow[]
    const corrections = new Map<Id, OwnWording>()
    const stored = this.core.db.prepare(
      'SELECT c.evidence_id AS id, c.field, c.value, c.kind FROM research_corrections c JOIN research_evidence e ON e.id = c.evidence_id WHERE e.study_id = ?'
    ).all(studyId) as { id: Id; field: CorrectableField; value: string; kind: string }[]
    for (const c of stored) corrections.set(c.id, (corrections.get(c.id) ?? (new Map() as OwnWording)).set(c.field, c))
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

  one(ref: EvidenceRef): Evidence {
    const study = this.studies.require(ref)
    const [evidence] = this.rows(study.id, requireText(ref.evidenceId, 'The source'))
    if (!evidence) throw new ApiError('not_found', 'Source not found in this study.')
    return evidence
  }

  /** Tells the study and the screens that a record changed, and returns the record as it is now. */
  touched(ref: EvidenceRef): Evidence {
    this.studies.evidenceChanged(ref)
    this.core.events.changed('research')
    return this.one(ref)
  }

  setIncluded(ref: EvidenceRef, included: boolean): Evidence {
    if (typeof included !== 'boolean') throw new ApiError('invalid_input', 'Choose whether the source is included.')
    const evidence = this.one(ref)
    if (evidence.included === included) return evidence
    this.core.db.prepare('UPDATE research_evidence SET included = ?, updated_at = ? WHERE id = ?').run(Number(included), this.core.clock.now().toISOString(), evidence.id)
    return this.touched(ref)
  }

  setSourceState(ref: EvidenceRef, state: SourceState): Evidence {
    if (state !== 'verifiable' && state !== 'unverifiable') throw new ApiError('invalid_input', 'Unknown source state.')
    const evidence = this.one(ref)
    if (evidence.source === state) return evidence
    const now = this.core.clock.now().toISOString()
    this.core.db.prepare('UPDATE research_evidence SET source_state = ?, unverifiable_at = ?, updated_at = ? WHERE id = ?')
      .run(state, state === 'unverifiable' ? now : null, now, evidence.id)
    return this.touched(ref)
  }
}
