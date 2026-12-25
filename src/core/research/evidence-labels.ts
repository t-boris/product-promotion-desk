// The labels the AI gave a story: payment, price, scenario, theme, and its stance on every assumption of a question version.

import { EVIDENCE_FIELDS, type Assumption, type EvidenceField, type EvidenceRef } from '../../shared/research'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { tx } from '../db/database'
import { keepOneQuote } from './evidence-grouping'
import type { EvidencePrivacy } from './evidence-privacy'
import type { EvidenceRow } from './evidence-records'
import { copiesSourceText, minimize, sourceNames } from './intake'
import type { LabelInput } from './labels'
import type { ResearchStudies } from './studies'

/** The labels of one story as a reader supplied them, with the question context captured at dispatch. */
export interface StoryLabels {
  evidenceId: Id
  /** Undefined while the story still waits for the AI. */
  labels: LabelInput | undefined
  version: number | null
  assumptions: readonly Assumption[]
  /** What was extracted from the story changed, so labels given to its earlier text no longer hold. */
  changed: boolean
  /** The labels of the whole group stay: only one message of it was found again. */
  preserveFacts?: boolean
}

interface SavedLabels { labelled: number; payment: string; price: string; scenario: string; theme: string }

const NO_LABELS: LabelInput = { payment: 'no_data', price: '', scenario: 'other', theme: '', stances: [] }

/** Saves the labels of a story. True when anything stored about them changed. */
export function storeLabels(core: Core, story: StoryLabels): boolean {
  const { evidenceId, labels, version } = story
  const existing = core.db.prepare('SELECT * FROM research_story_analysis WHERE evidence_id = ?').get(evidenceId) as SavedLabels | undefined
  const rewrite = Boolean(labels) || story.changed
  let updated = version !== null && markPending(core, evidenceId, version, !labels)
  if (!story.preserveFacts && (rewrite || !existing)) updated = saveLabels(core, story, existing) || updated
  return saveStances(core, story, rewrite) || updated
}

function markPending(core: Core, evidenceId: Id, version: number, pending: boolean): boolean {
  return core.db.prepare(`INSERT INTO research_evidence_versions (evidence_id, question_version, labels_pending) VALUES (?, ?, ?)
    ON CONFLICT(evidence_id, question_version) DO UPDATE SET labels_pending = excluded.labels_pending
    WHERE labels_pending <> excluded.labels_pending`).run(evidenceId, version, Number(pending)).changes > 0
}

function saveLabels(core: Core, { evidenceId, labels, version }: StoryLabels, existing: SavedLabels | undefined): boolean {
  const { payment, price, scenario, theme } = labels ?? NO_LABELS
  const next: SavedLabels = { labelled: Number(Boolean(labels)), payment, price, scenario, theme }
  if (existing && (['labelled', 'payment', 'price', 'scenario', 'theme'] as const).every((column) => existing[column] === next[column])) return false
  core.db.prepare(`
    INSERT INTO research_story_analysis (evidence_id, question_version, labelled, payment, price, scenario, theme)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(evidence_id) DO UPDATE SET labelled = excluded.labelled, payment = excluded.payment, price = excluded.price,
      scenario = excluded.scenario, theme = excluded.theme
  `).run(evidenceId, version, next.labelled, payment, price, scenario, theme)
  return true
}

/** Every assumption gets a stance, `unclear` when the AI gave none. A stance already stored is replaced only when `rewrite` says so. */
function saveStances(core: Core, { evidenceId, labels, version, assumptions }: StoryLabels, rewrite: boolean): boolean {
  let updated = false
  for (const assumption of assumptions) {
    const stance = labels?.stances.find((entry) => entry.assumptionId === assumption.id)?.stance ?? 'unclear'
    const result = core.db.prepare(`
      INSERT INTO research_story_stances (evidence_id, assumption_id, question_version, statement, ai_stance)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(evidence_id, assumption_id, question_version) DO UPDATE SET ai_stance = excluded.ai_stance
      WHERE ? AND ai_stance <> excluded.ai_stance
    `).run(evidenceId, assumption.id, version, assumption.statement, stance, Number(rewrite))
    updated ||= result.changes > 0
  }
  return updated
}

/** What the AI read out of an already stored story. */
export interface SummaryReading {
  fields: Record<EvidenceField, string>
  labels: LabelInput
  names: string[]
  version: number | null
  assumptions: Assumption[]
}

/** Whether an extracted field says again what one of the quotes of the story says. */
function repeatsQuote(value: string, quotes: readonly string[]): boolean {
  const flat = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  return flat(value) !== '' && quotes.some((quote) => flat(value) === flat(quote) ||
    (flat(quote).length >= 24 && (flat(value).includes(flat(quote)) || copiesSourceText(value, quote))))
}

export class EvidenceLabelling {
  constructor(
    private readonly core: Core,
    private readonly studies: ResearchStudies,
    private readonly privacy: EvidencePrivacy
  ) {}

  labelFromSummary(ref: EvidenceRef, reading: SummaryReading): boolean {
    const { labels, names, version, assumptions } = reading
    const study = this.studies.require(ref)
    const row = this.core.db.prepare('SELECT * FROM research_evidence WHERE id = ? AND study_id = ?')
      .get(ref.evidenceId, study.id) as EvidenceRow | undefined
    if (!row) return false
    const fields = this.withoutQuote(row, reading.fields)
    const minimal = minimize({ ...row, ...fields, url: row.url, origin: row.origin, names, labels, publishedAt: row.published_at })
    if (!minimal.ok || !minimal.record.labels) return false
    const record = minimal.record
    tx(this.core.db, () => {
      this.core.db.prepare(`UPDATE research_evidence SET situation = @situation, difficulty = @difficulty, action = @action,
        outcome = @outcome, spending = @spending, title = @title, channel = @channel, region = @region,
        summary = @summary, relevance = @relevance, quote = @quote, updated_at = @now WHERE id = @id`)
        .run({ ...record, id: row.id, now: this.core.clock.now().toISOString() })
      storeLabels(this.core, { evidenceId: row.id, labels: record.labels, version, assumptions, changed: true })
      this.privacy.scrubRetainedAliases(ref, [row.id], sourceNames({ ...row, ...fields, names, labels }))
      keepOneQuote(this.core, row.id)
      this.studies.evidenceChanged(ref)
    })
    this.core.events.changed('research')
    return true
  }

  /** The model was shown the stored quote: an extracted field that repeats it would keep the quote a second time (DEC-066: one quote). */
  private withoutQuote(row: EvidenceRow, fields: SummaryReading['fields']): SummaryReading['fields'] {
    const corrected = this.core.db.prepare("SELECT value FROM research_corrections WHERE evidence_id = ? AND field = 'quote'").get(row.id) as { value: string } | undefined
    const quotes = [row.quote, corrected?.value ?? ''].filter((quote) => quote.trim() !== '')
    return Object.fromEntries(EVIDENCE_FIELDS.map((field) => [field, repeatsQuote(fields[field] ?? '', quotes) ? '' : fields[field]])) as SummaryReading['fields']
  }
}
