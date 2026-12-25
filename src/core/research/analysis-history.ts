import type { AnalysisResult, AnalysisSnapshot, AnalysisStory, AnalysisView, ResearchDecision } from '../../shared/research'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { maskHistory, redactionMark } from './evidence'

type SnapshotRow = Omit<AnalysisSnapshot, 'result'> & { result: string; redactedAt: string | null; privacyFields: string }

/** The saved summaries of the study, newest first. */
export function savedSnapshots(core: Core, studyId: Id): AnalysisSnapshot[] {
  const rows = core.db.prepare(`SELECT id, created_at AS createdAt, analysis_json AS result,
      privacy_redacted_at AS redactedAt, privacy_fields_json AS privacyFields FROM research_conclusions
      WHERE study_id = ? AND analysis_json IS NOT NULL ORDER BY created_at DESC, rowid DESC`).all(studyId) as SnapshotRow[]
  return rows.map(({ result, redactedAt, privacyFields, ...row }) => {
    // Shown by today's privacy rules, as the saved conclusion's sources are (`ResearchEvidence.conclusions`): the stored row stays as it is.
    const { shown: parsed, fields } = maskHistory(JSON.parse(result) as AnalysisResult)
    return { ...row, result: { ...parsed, assumptions: parsed.assumptions ?? [] }, ...redactionMark(row.createdAt, redactedAt, privacyFields, fields) }
  })
}

/** The owner's decisions in the study, newest first. */
export function ownerDecisions(core: Core, studyId: Id): ResearchDecision[] {
  return core.db.prepare(`SELECT id, snapshot_id AS snapshotId, question_version AS questionVersion,
      status, decision, next_test AS nextTest, conclusion_correction AS conclusionCorrection, created_at AS createdAt FROM research_owner_decisions
      WHERE study_id = ? ORDER BY created_at DESC, rowid DESC`).all(studyId) as ResearchDecision[]
}

/** Decisions are newest first: a conclusion counts as corrected while the latest word on it still holds a correction. */
function correctedConclusionCount(decisions: ResearchDecision[]): number {
  const latestForSnapshot = new Map<Id, ResearchDecision>()
  for (const d of decisions) if (d.snapshotId && !latestForSnapshot.has(d.snapshotId)) latestForSnapshot.set(d.snapshotId, d)
  return [...latestForSnapshot.values()].filter((d) => d.conclusionCorrection).length
}

/** Saving the same decision for a new summary is not a revision of it. */
function decisionCorrectionCount(decisions: ResearchDecision[]): number {
  return decisions.filter((d, i) => {
    const earlier = decisions[i + 1]
    return earlier !== undefined && (d.status !== earlier.status || d.decision !== earlier.decision || d.nextTest !== earlier.nextTest)
  }).length
}

/** How often the owner had to correct the AI and himself. */
export function correctionMetrics(core: Core, studyId: Id, stories: AnalysisStory[], decisions: ResearchDecision[]): AnalysisView['metrics'] {
  const correctedLabels = stories.reduce((n, s) =>
    n + Object.values(s.reviews).filter((r) => r === 'corrected').length + s.stances.filter((a) => a.review === 'corrected').length, 0)
  const { n: labelCorrectionEvents } = core.db.prepare(`SELECT count(*) AS n FROM research_label_correction_events c
      JOIN research_evidence e ON e.id = c.evidence_id WHERE e.study_id = ?`).get(studyId) as { n: number }
  return {
    correctedLabels, labelCorrectionEvents,
    decisionCorrections: decisionCorrectionCount(decisions), correctedConclusions: correctedConclusionCount(decisions)
  }
}
