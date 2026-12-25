import { ApiError } from '../../shared/api'
import {
  ASSUMPTION_STATES,
  type AnalysisResult, type AnalysisView, type AssumptionState, type EvidenceRef, type LabelReviewInput, type StudyRef
} from '../../shared/research'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { tx } from '../db/database'
import { assumptionSummaries, evidenceKey, researchThemes } from './analysis-assumptions'
import { collectionIssues } from './analysis-collection'
import { checkDecisionInput, recordDecision, type DecisionInput } from './analysis-decision'
import { correctionMetrics, ownerDecisions, savedSnapshots } from './analysis-history'
import { ResearchLabelling } from './analysis-labelling'
import { openConfirmations, ResearchLabelReviews } from './analysis-review'
import { linkedMessages, researchSample } from './analysis-sample'
import { ResearchStories } from './analysis-stories'
import type { ResearchEvidence } from './evidence'
import type { ResearchInsightReader } from './insights'
import type { ResearchStudies } from './studies'

export { researchSample } from './analysis-sample'

export class ResearchAnalysis {
  private readonly running = new Set<Id>()
  private readonly stories: ResearchStories
  private readonly reviews: ResearchLabelReviews
  private readonly labelling: ResearchLabelling

  constructor(private readonly core: Core, private readonly studies: ResearchStudies, private readonly evidence: ResearchEvidence,
    private readonly insights: ResearchInsightReader) {
    this.stories = new ResearchStories(core, studies, evidence)
    this.reviews = new ResearchLabelReviews(core, studies, evidence, this.stories)
    this.labelling = new ResearchLabelling(core, studies, evidence, this.stories)
  }

  private calculate(ref: StudyRef): AnalysisResult {
    const study = this.studies.require(ref)
    const stories = this.stories.list(ref)
    const included = stories.filter((s) => s.evidence.counts)
    const messages = linkedMessages(this.core, study.id)
    const assumptions = assumptionSummaries(this.core, study, stories)
    return {
      questionVersion: study.version, stories, sample: researchSample(included, messages),
      themes: researchThemes(included, messages, assumptions), assumptions, collectionIssues: collectionIssues(this.core, ref, study),
      fit: this.insights.fit(study, included), insights: this.insights.insights(study.id)
    }
  }

  view(ref: StudyRef): AnalysisView {
    const study = this.studies.require(ref)
    const current = this.calculate(ref)
    const decisions = ownerDecisions(this.core, study.id)
    const labelIssue = this.labelIssue(study.id, current)
    const insightsIssue = this.insights.issue(study, current)
    return {
      current, snapshots: savedSnapshots(this.core, study.id), decisions,
      ...(insightsIssue && { insightsIssue }), ...(labelIssue !== undefined && { labelIssue }),
      metrics: correctionMetrics(this.core, study.id, current.stories, decisions)
    }
  }

  /** Why some stories have no AI labels yet; undefined when every counted story has them. */
  private labelIssue(studyId: Id, current: AnalysisResult): string | undefined {
    if (current.sample.pendingLabels.evidenceIds.length === 0) return undefined
    if (current.stories.some((story) => story.evidence.counts && story.awaitingSourceRefresh)) return 'Some replies need a complete source refresh before AI labelling.'
    const { issue } = this.core.db.prepare('SELECT label_issue AS issue FROM research_studies WHERE id = ?').get(studyId) as { issue: string | null }
    return issue ?? 'Some stories still need AI labels. Recalculate when the AI engine chosen in Settings is available.'
  }

  review(ref: EvidenceRef, input: LabelReviewInput): AnalysisView {
    this.reviews.apply(ref, input)
    return this.view(ref)
  }

  /**
   * The owner looked at a story and found its labels right: every AI label of it that is not reviewed yet is confirmed in one step.
   * Labels still waiting for the AI are left alone, as are those the owner already confirmed or corrected.
   */
  confirmStory(ref: EvidenceRef): AnalysisView {
    const story = this.stories.find(ref, ref.evidenceId)
    if (!story) throw new ApiError('not_found', 'Source not found in this study.')
    for (const confirmation of openConfirmations(story)) this.review(ref, confirmation)
    return this.view(ref)
  }

  /** Retry missing labels from minimized material, including manual links and databases upgraded from I-5. */
  labelPending(ref: StudyRef, only?: Id[]): Promise<void> {
    return this.labelling.labelPending(ref, only)
  }

  /** A recalculation is under way in the study. */
  isRunning(studyId: Id): boolean {
    return this.running.has(studyId)
  }

  /**
   * The labels of new stories and the reading of the stories brought up to date, with no conclusion saved: between the rounds of a continued
   * research (DEC-079). Each part asks the AI only for what changed.
   */
  async refreshReading(ref: StudyRef): Promise<void> {
    await this.labelPending(ref)
    await this.insights.refresh(ref, () => this.calculate(ref))
  }

  async recalculate(ref: StudyRef, expectedVersion: number): Promise<AnalysisView> {
    const study = this.studies.startJob(ref, (s) => s)
    if (study.version !== expectedVersion || this.running.has(study.id)) throw new ApiError('invalid_state', 'Reopen the study before recalculating.')
    this.running.add(study.id)
    try {
      await this.labelPending(ref)
      // The reading of the stories is an addition to the counts: when the AI cannot give it, the counts are saved without it.
      await this.insights.refresh(ref, () => this.calculate(ref))
      tx(this.core.db, () => {
        const current = this.studies.startJob(ref, (s) => s)
        if (current.version !== expectedVersion) throw new ApiError('invalid_state', 'The question changed. Recalculate for the current version.')
        const result = this.calculate(ref)
        // Snapshot only the included, verifiable records; the live list keeps exclusions and deletions.
        result.stories = result.stories.filter((s) => s.evidence.counts)
        this.evidence.recordConclusion(ref, {
          questionVersion: current.version, text: `${result.sample.stories.evidenceIds.length} included stories.`,
          evidenceIds: result.sample.stories.evidenceIds, analysis: result
        })
        this.studies.summaryReady(ref, current.version)
      })
      return this.view(ref)
    } finally {
      this.running.delete(study.id)
    }
  }

  decide(ref: StudyRef, input: DecisionInput): AnalysisView {
    const study = this.studies.require(ref)
    checkDecisionInput(input)
    const view = this.view(ref)
    if (!recordDecision(this.core, study, view, input)) return view
    this.core.events.changed('research')
    return this.view(ref)
  }

  setAssumptionState(ref: StudyRef, assumptionId: Id, state: AssumptionState | null): AnalysisView {
    const study = this.studies.require(ref)
    if (typeof assumptionId !== 'string' || !assumptionId.trim()) throw new ApiError('invalid_input', 'Choose an assumption.')
    if (state !== null && !ASSUMPTION_STATES.includes(state)) throw new ApiError('invalid_input', 'Choose a valid assumption evidence state.')
    // The state is always confirmed for the complete study, whatever filter the screen shows.
    const summary = this.calculate(ref).assumptions.find((a) => a.id === assumptionId)
    if (!summary) throw new ApiError('not_found', 'Assumption not found in this study.')
    const key = evidenceKey(summary)
    const saved = this.core.db.prepare('SELECT state, evidence_key AS evidenceKey FROM research_assumption_states WHERE study_id = ? AND assumption_id = ?')
      .get(study.id, assumptionId) as { state: AssumptionState; evidenceKey: string | null } | undefined
    // Nothing to write: the same state for the same counted stories, or taking back a confirmation that is not there.
    if (state === null ? !saved : saved?.state === state && saved.evidenceKey === key) return this.view(ref)
    const now = this.core.clock.now().toISOString()
    tx(this.core.db, () => {
      if (state === null) {
        this.core.db.prepare('DELETE FROM research_assumption_states WHERE study_id = ? AND assumption_id = ?').run(study.id, assumptionId)
      } else {
        this.core.db.prepare(`INSERT INTO research_assumption_states (study_id, assumption_id, state, confirmed_at, evidence_key) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(study_id, assumption_id) DO UPDATE SET state = excluded.state, confirmed_at = excluded.confirmed_at,
            evidence_key = excluded.evidence_key`).run(study.id, assumptionId, state, now, key)
      }
      this.studies.evidenceChanged(ref)
    })
    this.core.events.changed('research')
    return this.view(ref)
  }
}
