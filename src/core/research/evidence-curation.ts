// The owner's own wording of a source: corrections of its fields and the confirmation of what the AI extracted.

import { ApiError } from '../../shared/api'
import {
  CORRECTABLE_FIELDS, EVIDENCE_FIELDS,
  type CorrectableField, type Evidence, type EvidenceCorrections, type EvidenceField, type EvidenceRef
} from '../../shared/research'
import type { Id, IsoTime } from '../../shared/types'
import type { Core } from '../core'
import { newId, tx } from '../db/database'
import { keepOneQuote } from './evidence-grouping'
import type { EvidencePrivacy } from './evidence-privacy'
import { LIMIT, type EvidenceRecords } from './evidence-records'
import { childNames, scrubText, unresolvedCue } from './scrub'

/** The owner's own words are held to the same rules: no child's name, contact or exact date is kept even when typed in. */
function ownWording(field: CorrectableField, value: unknown, names: readonly string[]): string {
  if (typeof value !== 'string') throw new ApiError('invalid_input', 'A correction must be text.')
  const text = scrubText(value, LIMIT[field], { names })
  // What the rules cannot remove with confidence (a lower-case name after "my son", a contact without a handle) is refused, as it is
  // on the way in from a source: the owner rewrites it without the name.
  if (unresolvedCue(text, field === 'quote' ? 'quote' : 'field')) {
    throw new ApiError('invalid_input', 'The correction still gives personal details that could not be removed. Write it without the name or contact.')
  }
  if (field === 'summary' && text === '') throw new ApiError('invalid_input', 'A source needs a summary.')
  return text
}

function correctableField(name: string): CorrectableField {
  const field = CORRECTABLE_FIELDS.find((f) => f === name)
  if (!field) throw new ApiError('invalid_input', 'That part of a source cannot be corrected.')
  return field
}

export class EvidenceCuration {
  constructor(
    private readonly core: Core,
    private readonly records: EvidenceRecords,
    private readonly privacy: EvidencePrivacy
  ) {}

  correct(ref: EvidenceRef, changes: EvidenceCorrections): Evidence {
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw new ApiError('invalid_input', 'The corrections are missing.')
    const evidence = this.records.one(ref)
    const now = this.core.clock.now().toISOString()
    let changed = false
    // A child named in one correction is a child in all of them.
    const names = Object.values(changes).flatMap((value) => typeof value === 'string' ? childNames(value) : [])
    tx(this.core.db, () => {
      for (const [name, value] of Object.entries(changes)) {
        const field = correctableField(name)
        if (value !== undefined) changed = this.correctField(evidence, field, value, { names, now }) || changed
      }
      changed = this.privacy.scrubRetainedAliases(ref, [evidence.id], names) || changed
      keepOneQuote(this.core, evidence.id)
      if (changed) this.core.db.prepare('UPDATE research_evidence SET updated_at = ? WHERE id = ?').run(now, evidence.id)
    })
    return changed ? this.records.touched(ref) : evidence
  }

  /** Writes one correction, or takes it back when the value is null. True when anything changed. */
  private correctField(evidence: Evidence, field: CorrectableField, value: unknown, { names, now }: { names: readonly string[]; now: IsoTime }): boolean {
    if (value === null) return this.takeBack(evidence.id, field)
    return this.replace(evidence, field, ownWording(field, value, names), now)
  }

  private takeBack(evidenceId: Id, field: CorrectableField): boolean {
    return this.core.db.prepare('DELETE FROM research_corrections WHERE evidence_id = ? AND field = ?').run(evidenceId, field).changes > 0
  }

  private replace(evidence: Evidence, field: CorrectableField, text: string, now: IsoTime): boolean {
    if (text === evidence[field]) return false
    this.core.db.prepare(`
      INSERT INTO research_corrections (evidence_id, field, value, corrected_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (evidence_id, field) DO UPDATE SET value = excluded.value, corrected_at = excluded.corrected_at, kind = 'corrected'
    `).run(evidence.id, field, text, now)
    if (EVIDENCE_FIELDS.some((label) => label === field)) this.recordLabelCorrection(evidence.id, field)
    return true
  }

  recordLabelCorrection(evidenceId: Id, label: string): void {
    this.core.db.prepare('INSERT INTO research_label_correction_events (id, evidence_id, label, created_at) VALUES (?, ?, ?, ?)')
      .run(newId(), evidenceId, label, this.core.clock.now().toISOString())
  }

  confirmField(ref: EvidenceRef, field: EvidenceField): void {
    const evidence = this.records.one(ref)
    const result = this.core.db.prepare(`INSERT INTO research_corrections (evidence_id, field, value, corrected_at, kind) VALUES (?, ?, ?, ?, 'confirmed')
      ON CONFLICT(evidence_id, field) DO NOTHING`).run(evidence.id, field, evidence[field], this.core.clock.now().toISOString())
    if (result.changes) this.records.touched(ref)
  }
}
