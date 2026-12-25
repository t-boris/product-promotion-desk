// The conclusions of a study: each is saved with a copy of the records it stands on.

import { ApiError } from '../../shared/api'
import { EVIDENCE_LIMITS, type AnalysisResult, type ConclusionSnapshot, type StudyRef } from '../../shared/research'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { newId } from '../db/database'
import { maskHistory, redactionMark } from './evidence-history'
import type { EvidenceRecords } from './evidence-records'
import { scrubText } from './scrub'
import type { ResearchStudies } from './studies'

export interface ConclusionInput { questionVersion: number; text: string; evidenceIds: readonly Id[]; analysis?: AnalysisResult }

export class EvidenceConclusions {
  constructor(
    private readonly core: Core,
    private readonly studies: ResearchStudies,
    private readonly records: EvidenceRecords
  ) {}

  list(ref: StudyRef): ConclusionSnapshot[] {
    const study = this.studies.require(ref)
    const rows = this.core.db.prepare(
      'SELECT id, study_id AS studyId, question_version AS questionVersion, text, evidence, created_at AS createdAt, privacy_redacted_at AS redactedAt, privacy_fields_json AS privacyFields FROM research_conclusions WHERE study_id = ? ORDER BY created_at DESC, rowid DESC'
    ).all(study.id) as (Omit<ConclusionSnapshot, 'evidence'> & { evidence: string; redactedAt: string | null; privacyFields: string })[]
    return rows.map(({ evidence, redactedAt, privacyFields, ...row }) => {
      const { shown, fields } = maskHistory({ text: row.text, evidence: JSON.parse(evidence) as ConclusionSnapshot['evidence'] })
      return { ...row, ...shown, ...redactionMark(row.createdAt, redactedAt, privacyFields, fields) }
    })
  }

  record(ref: StudyRef, input: ConclusionInput): ConclusionSnapshot {
    const study = this.studies.require(ref)
    const text = scrubText(input.text, EVIDENCE_LIMITS.conclusion)
    if (text === '') throw new ApiError('invalid_input', 'The conclusion is empty.')
    if (!Array.isArray(input.evidenceIds)) throw new ApiError('invalid_input', 'The sources of the conclusion are missing.')
    const evidence = this.copyOfSources(ref, input.evidenceIds)
    const known = this.core.db.prepare('SELECT 1 FROM research_questions WHERE study_id = ? AND version = ?').get(study.id, input.questionVersion)
    if (!known) throw new ApiError('invalid_input', 'The conclusion names a question this study never had.')
    const id = newId()
    this.core.db.prepare('INSERT INTO research_conclusions (id, study_id, question_version, text, evidence, created_at, analysis_json) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, study.id, input.questionVersion, text, JSON.stringify(evidence), this.core.clock.now().toISOString(), input.analysis ? JSON.stringify(input.analysis) : null)
    this.core.events.changed('research')
    return this.list(ref).find((snapshot) => snapshot.id === id) as ConclusionSnapshot
  }

  private copyOfSources(ref: StudyRef, evidenceIds: readonly Id[]): ConclusionSnapshot['evidence'] {
    const usable = new Map(this.records.list(ref).filter((evidence) => evidence.counts).map((evidence) => [evidence.id, evidence]))
    return [...new Set(evidenceIds)].map((id) => {
      const record = usable.get(id)
      if (!record) throw new ApiError('invalid_state', 'A conclusion can stand only on included sources whose originals can still be opened.')
      return { evidenceId: record.id, url: record.url, origin: record.origin, channel: record.channel, summary: record.summary, quote: record.quote }
    })
  }
}
