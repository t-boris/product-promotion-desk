import {
  PAYMENT_STATES, STORY_SCENARIOS, STANCES, STORY_LABELS,
  type AnalysisStory, type Assumption, type Evidence, type LabelReview, type PaymentState, type Stance, type StoryScenario,
  type StoryStance, type StudyRef
} from '../../shared/research'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import type { ResearchEvidence } from './evidence'
import { assumptionsFor, statedPrice } from './labels'
import { scrubOwnText, scrubText } from './scrub'
import type { ResearchStudies } from './studies'

export const EXTRA_LABELS = ['payment', 'price', 'scenario', 'theme'] as const
export type ExtraLabel = (typeof EXTRA_LABELS)[number]
interface LabelRow {
  evidence_id: Id
  question_version: number | null
  labelled: number
  payment: PaymentState
  price: string
  scenario: StoryScenario
  theme: string
}
interface StanceRow {
  evidence_id: Id
  assumption_id: Id
  question_version: number
  statement: string
  ai_stance: Stance
}
interface ReviewRow {
  evidence_id: Id
  label: string
  kind: 'confirmed' | 'corrected'
  value: string
}
interface VersionRow {
  id: Id
  version: number
  pending: number
}
/** What the AI itself said, apart from any owner review. Null where the AI has produced nothing yet. */
export interface AiLabels {
  labels: Record<ExtraLabel, string> | null
  stances: Map<string, Stance>
}
/** The stories as shown, and beside them what the AI itself said, which a review is compared with. */
export interface StoryReading {
  stories: AnalysisStory[]
  ai: Map<Id, AiLabels>
}
/** Everything stored about the stories of one study. */
interface StudyRecords {
  labels: LabelRow[]
  stances: StanceRow[]
  versions: VersionRow[]
  /** Stories whose reply must be read from its source again before the AI may label it. */
  awaitingRefresh: Set<Id>
  /** Stories that came from a reply in one of the study's own threads. */
  replies: Set<Id>
  reviews: ReviewRow[]
}
/** Everything stored about one story. */
interface StoryRecords {
  row: LabelRow | undefined
  stances: StanceRow[]
  /** The owner's reviews by label. */
  own: Map<string, ReviewRow>
  versions: number[]
  pending: number[]
}
/** The wording an assumption had in a question version. */
type StatementLookup = (id: Id, version: number) => string | undefined

export const stanceKey = (id: Id, version: number): string => `stance:${version}:${id}`
const STANCE_KEY = /^stance:(\d+):(.+)$/
const rowKey = (row: StanceRow): string => stanceKey(row.assumption_id, row.question_version)

const paymentOf = (value: string): PaymentState => PAYMENT_STATES.find((v) => v === value) ?? 'no_data'
const scenarioOf = (value: string): StoryScenario => STORY_SCENARIOS.find((v) => v === value) ?? 'other'
const themeOf = (value: string): string => scrubText(value, 120)

/** Each version's assumptions are read once, and only when a story asks for them. */
function statementLookup(core: Core, studyId: Id): StatementLookup {
  const statements = new Map<number, Assumption[]>()
  return (id, version) => {
    if (!statements.has(version)) statements.set(version, assumptionsFor(core, studyId, version))
    return statements.get(version)!.find((a) => a.id === id)?.statement
  }
}

function recordsOf(id: Id, records: StudyRecords): StoryRecords {
  const versions = records.versions.filter((v) => v.id === id)
  return {
    row: records.labels.find((a) => a.evidence_id === id),
    stances: records.stances.filter((a) => a.evidence_id === id),
    own: new Map(records.reviews.filter((r) => r.evidence_id === id).map((r) => [r.label, r])),
    versions: versions.map((v) => v.version),
    pending: versions.filter((v) => v.pending).map((v) => v.version)
  }
}

function aiLabels({ row, stances, pending }: StoryRecords): AiLabels {
  if (!row?.labelled) return { labels: null, stances: new Map() }
  return {
    labels: { payment: paymentOf(row.payment), price: statedPrice(row.price), scenario: scenarioOf(row.scenario), theme: themeOf(row.theme) },
    stances: new Map(stances.filter((a) => !pending.includes(a.question_version)).map((a) => [rowKey(a), a.ai_stance]))
  }
}

/** The labels as shown: the owner's word where there is one, otherwise the AI's. */
function shownLabels({ row, own }: StoryRecords): Pick<AnalysisStory, 'payment' | 'price' | 'scenario' | 'theme' | 'reviews'> {
  const shown = (label: ExtraLabel): string => own.get(label)?.value ?? row?.[label] ?? ''
  const review = (label: string): LabelReview => own.get(label)?.kind ?? 'unconfirmed'
  return {
    payment: paymentOf(shown('payment')),
    price: statedPrice(shown('price')) || null,
    scenario: scenarioOf(shown('scenario')),
    theme: themeOf(shown('theme')),
    reviews: Object.fromEntries(STORY_LABELS.map((label) => [label, review(label)])) as AnalysisStory['reviews']
  }
}

/** A stance the owner gave where the AI gave none exists only as the owner's review: taking it back leaves nothing behind. */
function ownStances({ stances, own }: StoryRecords, statementFor: StatementLookup): StoryStance[] {
  const fromAi = new Set(stances.map(rowKey))
  return [...own.values()].flatMap((r) => {
    const [, version, id] = STANCE_KEY.exec(r.label) ?? []
    const stance = STANCES.find((v) => v === r.value)
    if (!version || !id || !stance || fromAi.has(r.label)) return []
    const statement = statementFor(id, Number(version))
    return statement ? [{ id, statement, questionVersion: Number(version), stance, review: r.kind }] : []
  })
}

function shownStances(records: StoryRecords, statementFor: StatementLookup): StoryStance[] {
  const reviewed = records.stances.map((a): StoryStance => {
    const review = records.own.get(rowKey(a))
    return {
      id: a.assumption_id, statement: scrubOwnText(a.statement, 240), questionVersion: a.question_version,
      stance: STANCES.find((v) => v === review?.value) ?? a.ai_stance,
      review: review?.kind ?? 'unconfirmed'
    }
  })
  return [...reviewed, ...ownStances(records, statementFor)]
    .sort((a, b) => a.questionVersion - b.questionVersion || a.id.localeCompare(b.id))
}

/** Reads the stories of a study with their labels, stances and the owner's reviews put together. */
export class ResearchStories {
  constructor(private readonly core: Core, private readonly studies: ResearchStudies, private readonly evidence: ResearchEvidence) {}

  list(ref: StudyRef): AnalysisStory[] {
    return this.read(ref).stories
  }

  find(ref: StudyRef, evidenceId: Id): AnalysisStory | undefined {
    return this.list(ref).find((s) => s.evidence.id === evidenceId)
  }

  read(ref: StudyRef): StoryReading {
    const study = this.studies.require(ref)
    const records = this.records(study.id)
    const statementFor = statementLookup(this.core, study.id)
    const ai = new Map<Id, AiLabels>()
    const stories = this.evidence.list(ref).map((evidence: Evidence): AnalysisStory => {
      const own = recordsOf(evidence.id, records)
      ai.set(evidence.id, aiLabels(own))
      return {
        evidence, questionVersion: own.row?.question_version ?? null,
        questionVersions: own.versions,
        pendingQuestionVersions: own.pending,
        awaitingSourceRefresh: records.awaitingRefresh.has(evidence.id),
        effectiveOrigin: records.replies.has(evidence.id) ? 'reply' : evidence.origin, labelled: Boolean(own.row?.labelled),
        ...shownLabels(own),
        stances: shownStances(own, statementFor)
      }
    })
    return { stories, ai }
  }

  private records(studyId: Id): StudyRecords {
    const { db } = this.core
    const labels = db.prepare('SELECT a.* FROM research_story_analysis a JOIN research_evidence e ON e.id = a.evidence_id WHERE e.study_id = ?')
      .all(studyId) as LabelRow[]
    const stances = db.prepare('SELECT a.* FROM research_story_stances a JOIN research_evidence e ON e.id = a.evidence_id WHERE e.study_id = ? ORDER BY a.question_version, a.assumption_id')
      .all(studyId) as StanceRow[]
    const versions = db.prepare(`SELECT v.evidence_id AS id, v.question_version AS version, v.labels_pending AS pending FROM research_evidence_versions v
      JOIN research_evidence e ON e.id = v.evidence_id WHERE e.study_id = ? ORDER BY v.question_version`).all(studyId) as VersionRow[]
    const awaitingRefresh = this.pendingExtraction(studyId)
    const replies = new Set((db.prepare(`SELECT DISTINCT m.evidence_id AS id FROM research_thread_messages m
      JOIN research_linked_threads l ON l.id = m.linked_thread_id WHERE m.study_id = ? AND m.is_own = 0 AND m.state = 'active'
      AND m.evidence_id IS NOT NULL AND l.thread_state = 'verifiable'`).all(studyId) as { id: Id }[]).map((m) => m.id))
    const reviews = db.prepare(`
      SELECT a.evidence_id, a.label, a.kind, a.value FROM research_label_reviews a JOIN research_evidence e ON e.id = a.evidence_id WHERE e.study_id = ?
      UNION ALL
      SELECT c.evidence_id, c.field, c.kind, c.value FROM research_corrections c JOIN research_evidence e ON e.id = c.evidence_id WHERE e.study_id = ?
    `).all(studyId, studyId) as ReviewRow[]
    return { labels, stances, versions, awaitingRefresh, replies, reviews }
  }

  pendingExtraction(studyId: Id): Set<Id> {
    return new Set((this.core.db.prepare(`SELECT DISTINCT evidence_id AS id FROM research_thread_messages
      WHERE study_id = ? AND state = 'active' AND extraction_pending = 1 AND evidence_id IS NOT NULL`).all(studyId) as { id: Id }[]).map((row) => row.id))
  }
}
