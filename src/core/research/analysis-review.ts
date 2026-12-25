import { ApiError } from '../../shared/api'
import {
  EVIDENCE_FIELDS, PAYMENT_STATES, STANCES, STORY_LABELS, STORY_SCENARIOS,
  type AnalysisStory, type EvidenceField, type EvidenceRef, type LabelReviewInput, type StoryLabel
} from '../../shared/research'
import { labelAwaitingAi, stanceAwaitingAi } from '../../shared/research-filters'
import type { Id } from '../../shared/types'
import { holdsCredential, isRecord } from '../assist/kit'
import type { Core } from '../core'
import { tx } from '../db/database'
import { EXTRA_LABELS, stanceKey, type AiLabels, type ExtraLabel, type ResearchStories } from './analysis-stories'
import type { ResearchEvidence } from './evidence'
import { assumptionsFor, statedPrice } from './labels'
import { scrubText } from './scrub'
import type { ResearchStudies } from './studies'

interface ShownLabel {
  current: string
  reviewed: boolean
  /** What is shown before the AI has labelled the story is a placeholder: there is nothing to confirm yet. */
  placeholder: boolean
}
interface FieldTarget extends ShownLabel {
  kind: 'field'
  field: EvidenceField
}
interface AnalysisTarget extends ShownLabel {
  kind: ExtraLabel | 'stance'
  /** The name the review is stored under. */
  key: string
}

/** How a typed value is stored. Undefined: it is not a value this label can have. */
const STORED_VALUE: Record<AnalysisTarget['kind'], (value: string) => string | undefined> = {
  payment: (value) => PAYMENT_STATES.find((v) => v === value),
  scenario: (value) => STORY_SCENARIOS.find((v) => v === value),
  stance: (value) => STANCES.find((v) => v === value),
  // An empty price means that it is unknown; words that are not a stated price are refused.
  price: (value) => (value === '' ? '' : statedPrice(value) || undefined),
  theme: (value) => scrubText(value, 120)
}
const invalidLabel = (): ApiError => new ApiError('invalid_input', 'Choose a valid label or an explicitly stated price.')
const labelChanged = (): ApiError => new ApiError('invalid_state', 'The label changed. Review the current value.')

function checkReviewInput(input: LabelReviewInput): void {
  if (!isRecord(input) || typeof input.expectedValue !== 'string' ||
      (input.value !== undefined && input.value !== null && typeof input.value !== 'string')) throw new ApiError('invalid_input', 'Check the label review.')
}

/** The label of the story that the review is about; undefined when the story has none like it. */
function reviewTarget(story: AnalysisStory, input: LabelReviewInput): FieldTarget | AnalysisTarget | undefined {
  const state = (label: StoryLabel): Omit<ShownLabel, 'current'> =>
    ({ reviewed: story.reviews[label] !== 'unconfirmed', placeholder: labelAwaitingAi(story, label) })
  const field = EVIDENCE_FIELDS.find((f) => f === input.label)
  if (field) return { kind: 'field', field, current: story.evidence[field], ...state(field) }
  const extra = EXTRA_LABELS.find((f) => f === input.label)
  if (extra) return { kind: extra, key: extra, current: story[extra] ?? '', ...state(extra) }
  if (input.label !== 'stance') return undefined
  const stance = story.stances.find((s) => s.id === input.assumptionId && s.questionVersion === input.questionVersion)
  return stance && {
    kind: 'stance', key: stanceKey(stance.id, stance.questionVersion), current: stance.stance,
    reviewed: stance.review !== 'unconfirmed', placeholder: stanceAwaitingAi(story, stance)
  }
}

/** The review says what is already there. A value given to a placeholder is the owner's own word, even when it is the same. */
function nothingToReview(target: FieldTarget | AnalysisTarget, value: string | null | undefined): boolean {
  // Confirming applies to an unreviewed AI label only. Explicit correction and confirmation are distinct operations.
  if (value === undefined) return target.reviewed
  if (value === null || value.trim() !== target.current.trim()) return false
  return !target.placeholder || target.kind === 'field'
}

function aiValueOf(ai: AiLabels | undefined, target: AnalysisTarget): string | null {
  if (target.kind === 'stance') return ai?.stances.get(target.key) ?? null
  return ai?.labels?.[target.kind] ?? null
}

/** The confirmations of every AI label of the story that the owner has not reviewed yet. */
export function openConfirmations(story: AnalysisStory): LabelReviewInput[] {
  const shown = (label: StoryLabel): string => {
    const field = EVIDENCE_FIELDS.find((f) => f === label)
    return field ? story.evidence[field] : story[label as ExtraLabel] ?? ''
  }
  const labels = STORY_LABELS.filter((label) => story.reviews[label] === 'unconfirmed' && !labelAwaitingAi(story, label))
  const stances = story.stances.filter((stance) => stance.review === 'unconfirmed' && !stanceAwaitingAi(story, stance))
  return [
    ...labels.map((label) => ({ label, expectedValue: shown(label) })),
    ...stances.map((s) => ({ label: 'stance' as const, assumptionId: s.id, questionVersion: s.questionVersion, expectedValue: s.stance }))
  ]
}

/** The owner's word on the labels of a story: confirming what the AI said, correcting it, or going back to it. */
export class ResearchLabelReviews {
  constructor(private readonly core: Core, private readonly studies: ResearchStudies, private readonly evidence: ResearchEvidence,
    private readonly stories: ResearchStories) {}

  apply(ref: EvidenceRef, input: LabelReviewInput): void {
    const study = this.studies.require(ref)
    const read = this.stories.read(ref)
    const story = read.stories.find((s) => s.evidence.id === ref.evidenceId)
    if (!story) throw new ApiError('not_found', 'Source not found in this study.')
    checkReviewInput(input)
    const target = reviewTarget(story, input)
    if (!target) {
      this.addOwnStance(ref, study.id, input)
      return
    }
    if (target.current !== input.expectedValue) throw labelChanged()
    if (input.value === undefined && target.placeholder) {
      throw new ApiError('invalid_state', 'This label is still waiting for the AI. Set it yourself, or recalculate to get the AI label first.')
    }
    if (nothingToReview(target, input.value)) return
    if (target.kind === 'field') this.reviewField(ref, story, target.field, input.value)
    else this.reviewAnalysis(ref, target, input.value, aiValueOf(read.ai.get(ref.evidenceId), target))
  }

  /** A stance on an assumption the AI has not linked with the story. */
  private addOwnStance(ref: EvidenceRef, studyId: Id, input: LabelReviewInput): void {
    const { label, assumptionId, questionVersion } = input
    if (label !== 'stance' || typeof assumptionId !== 'string' || typeof questionVersion !== 'number' ||
        !Number.isSafeInteger(questionVersion) || questionVersion < 1) throw new ApiError('invalid_input', 'Unknown label.')
    if (input.expectedValue !== '') throw labelChanged()
    const stance = STANCES.find((v) => v === input.value)
    if (!stance) throw invalidLabel()
    const assumption = assumptionsFor(this.core, studyId, questionVersion).find((a) => a.id === assumptionId)
    if (!assumption) throw new ApiError('invalid_input', 'Unknown label.')
    const key = stanceKey(assumption.id, questionVersion)
    // Only the owner's own word is stored. No AI stance is invented for it, so Revert to AI removes the link again.
    tx(this.core.db, () => {
      this.saveReview(ref.evidenceId, key, stance, 'corrected')
      this.studies.evidenceChanged(ref)
    })
    this.core.events.changed('research')
  }

  private reviewField(ref: EvidenceRef, story: AnalysisStory, field: EvidenceField, value: string | null | undefined): void {
    if (value === undefined) {
      this.evidence.confirmField(ref, field)
      return
    }
    if (value === null) {
      this.evidence.correct(ref, { [field]: null })
      return
    }
    const { ai } = this.core.db.prepare(`SELECT ${field} AS ai FROM research_evidence WHERE id = ?`).get(ref.evidenceId) as { ai: string }
    // Going back to what the AI said is agreeing with the AI, not a correction of it.
    if (story.labelled && value.trim() === ai.trim()) {
      this.evidence.correct(ref, { [field]: null })
      this.evidence.confirmField(ref, field)
    } else this.evidence.correct(ref, { [field]: value })
  }

  private reviewAnalysis(ref: EvidenceRef, target: AnalysisTarget, given: string | null | undefined, aiValue: string | null): void {
    const value = given === undefined ? target.current : given
    if (value !== null && holdsCredential(value)) throw new ApiError('invalid_input', 'A label must not contain credentials.')
    const clean = value === null ? null : STORED_VALUE[target.kind](value)
    if (clean === undefined) throw invalidLabel()
    // Only a review that was really written changes the evidence and makes a saved summary need review.
    const written = tx(this.core.db, () => {
      const changed = clean === null ? this.removeReview(ref.evidenceId, target.key) : this.replaceReview(ref.evidenceId, target.key, clean, aiValue)
      if (changed) this.studies.evidenceChanged(ref)
      return changed
    })
    if (written) this.core.events.changed('research')
  }

  private removeReview(evidenceId: Id, key: string): boolean {
    return this.core.db.prepare('DELETE FROM research_label_reviews WHERE evidence_id = ? AND label = ?').run(evidenceId, key).changes > 0
  }

  /** False when the same word is already stored. */
  private replaceReview(evidenceId: Id, key: string, value: string, aiValue: string | null): boolean {
    // A value equal to the AI's own is a confirmation, whatever was stored in between.
    const kind = aiValue !== null && value === aiValue ? 'confirmed' : 'corrected'
    const saved = this.core.db.prepare('SELECT value, kind FROM research_label_reviews WHERE evidence_id = ? AND label = ?')
      .get(evidenceId, key) as { value: string; kind: string } | undefined
    if (saved?.value === value && saved.kind === kind) return false
    this.saveReview(evidenceId, key, value, kind)
    return true
  }

  private saveReview(evidenceId: Id, key: string, value: string, kind: 'confirmed' | 'corrected'): void {
    this.core.db.prepare(`INSERT INTO research_label_reviews (evidence_id, label, value, kind) VALUES (?, ?, ?, ?)
          ON CONFLICT(evidence_id, label) DO UPDATE SET value = excluded.value, kind = excluded.kind`).run(evidenceId, key, value, kind)
    if (kind === 'corrected') this.evidence.recordLabelCorrection(evidenceId, key)
  }
}
