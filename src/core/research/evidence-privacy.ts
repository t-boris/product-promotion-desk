// Personal details recognised later than they were stored: a name or an address a new read gives away is removed from every retained copy.

import { EVIDENCE_LIMITS, type CorrectableField, type StudyRef } from '../../shared/research'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { PRIVATE_LINK, privateCitation } from './evidence-addresses'
import { aliasGroup } from './evidence-grouping'
import { redactConclusion, type Sensitive, type StoredConclusion } from './evidence-history'
import { EXTRACTED, LIMIT, type EvidenceRecords, type EvidenceRow } from './evidence-records'
import { publicAddress } from './intake'
import { childNames, scrubDiagnostic, scrubText } from './scrub'
import type { ResearchStudies } from './studies'

const EXTRACTED_LIMIT = { ...LIMIT, channel: EVIDENCE_LIMITS.channel, title: EVIDENCE_LIMITS.title }

export class EvidencePrivacy {
  private redactingSnapshot = false

  constructor(
    private readonly core: Core,
    private readonly studies: ResearchStudies,
    private readonly records: EvidenceRecords
  ) {
    // The database itself refuses any change of a saved conclusion while this answers 0.
    this.core.db.function('research_privacy_redaction_allowed', () => Number(this.redactingSnapshot))
  }

  scrubRetainedAliases(ref: StudyRef, ids: readonly Id[], names: readonly string[]): boolean {
    const study = this.studies.require(ref)
    const scoped = aliasGroup(this.core, ids).filter((id) => this.core.db.prepare('SELECT 1 FROM research_evidence WHERE id = ? AND study_id = ?').get(id, study.id))
    let changed = false
    for (const id of scoped) changed = this.scrubRetained(id, names) || changed
    if (names.length) {
      this.redactHistory(study.id, { names })
      this.scrubLog(names)
    }
    return changed
  }

  /** Old installations may have retained raw research diagnostics. Only the
   * research logger has enough scope here; other diagnostic streams are untouched.
   */
  private scrubLog(names: readonly string[]): void {
    const logs = this.core.db.prepare("SELECT id, message FROM log_events WHERE source = 'research'").all() as { id: number; message: string }[]
    for (const log of logs) {
      const links = log.message.match(/https?:\/\/[^\s<>'")\]]+/g) ?? []
      const safeLinks = links.filter((link) => publicAddress(link, names))
      const clean = scrubDiagnostic(log.message, { names, keepLinks: safeLinks })
      if (clean !== log.message) this.core.db.prepare('UPDATE log_events SET message = ? WHERE id = ?').run('Research diagnostic removed for privacy.', log.id)
    }
  }

  /** An extraction can identify a sensitive address or name after the first collection.
   * Keep a non-usable identity digest so a later reader cannot resurrect the citation.
   */
  reconcile(ref: StudyRef, canonical: string, names: readonly string[]): void {
    const study = this.studies.require(ref)
    const rows = this.core.db.prepare(`SELECT e.id, e.study_id AS studyId, e.url, e.address FROM research_evidence e
      JOIN research_studies s ON s.id = e.study_id WHERE s.product_id = ? AND e.address IN (?, ?)`)
      .all(study.productId, canonical, privateCitation(canonical)) as { id: Id; studyId: Id; url: string; address: string }[]
    for (const row of rows) {
      const scoped = { productId: study.productId, studyId: row.studyId }
      this.scrubRetainedAliases(scoped, [row.id], names)
      if (row.url === PRIVATE_LINK || publicAddress(row.url, names)) continue
      this.core.db.prepare('UPDATE research_evidence SET address = ?, url = ? WHERE id = ?').run(privateCitation(row.address), PRIVATE_LINK, row.id)
      this.records.setSourceState({ ...scoped, evidenceId: row.id }, 'unverifiable')
      this.redactHistory(row.studyId, { names, address: canonical })
    }
  }

  /** Privacy-only masking is the sole permitted historical edit. Count membership, labels,
   * stance values, timestamps and all other non-text fields are retained byte-for-byte.
   */
  private redactHistory(studyId: Id, sensitive: Sensitive): void {
    // What the AI wrote from the texts as they were is not kept: the next recalculation reads the redacted stories again.
    this.core.db.prepare('UPDATE research_insights SET insights_key = NULL, insights_json = NULL WHERE study_id = ?').run(studyId)
    const rows = this.core.db.prepare(`SELECT id, text, evidence, analysis_json AS analysis, privacy_fields_json AS fields
      FROM research_conclusions WHERE study_id = ?`).all(studyId) as StoredConclusion[]
    for (const row of rows) {
      const redacted = redactConclusion(row, sensitive)
      if (redacted) this.replaceConclusion(redacted)
    }
  }

  private replaceConclusion({ id, text, evidence, analysis, fields }: StoredConclusion): void {
    try {
      this.redactingSnapshot = true
      this.core.db.prepare(`UPDATE research_conclusions SET text = ?, evidence = ?, analysis_json = ?,
        privacy_redacted_at = ?, privacy_fields_json = ? WHERE id = ?`).run(text, evidence, analysis, this.core.clock.now().toISOString(), fields, id)
    } finally {
      this.redactingSnapshot = false
    }
  }

  /** A later read or owner edit may identify a name present in retained fields or an earlier correction. */
  private scrubRetained(id: Id, given: readonly string[]): boolean {
    const { db } = this.core
    const row = db.prepare('SELECT * FROM research_evidence WHERE id = ?').get(id) as EvidenceRow
    const corrections = db.prepare('SELECT field, value FROM research_corrections WHERE evidence_id = ?').all(id) as { field: CorrectableField; value: string }[]
    const themes = db.prepare('SELECT theme FROM research_story_analysis WHERE evidence_id = ?').all(id) as { theme: string }[]
    const reviews = db.prepare("SELECT value FROM research_label_reviews WHERE evidence_id = ? AND label = 'theme'").all(id) as { value: string }[]
    const retired = db.prepare('SELECT id, value FROM research_retired_reviews WHERE evidence_id = ?').all(id) as { id: Id; value: string }[]
    const messages = db.prepare('SELECT id, excerpt FROM research_thread_messages WHERE evidence_id = ? AND excerpt <> ?').all(id, '') as { id: Id; excerpt: string }[]
    const names = [...new Set([...given, ...[
      ...EXTRACTED.map((field) => row[field]), ...corrections.map((c) => c.value), ...themes.map((t) => t.theme), ...reviews.map((r) => r.value)
    ].flatMap((text) => childNames(text))])]
    if (!names.length) return false

    /** Writes a retained text back without the names; false when there was nothing to remove from it. */
    const clean = (text: string, limit: number, write: (text: string) => void): boolean => {
      const scrubbed = scrubText(text, limit, { names })
      if (scrubbed === text) return false
      write(scrubbed)
      return true
    }
    const changes = [
      this.scrubExtracted(row, names),
      ...corrections.map(({ field, value }) => clean(value, LIMIT[field], (text) => db.prepare('UPDATE research_corrections SET value = ? WHERE evidence_id = ? AND field = ?').run(text, id, field))),
      ...retired.map((entry) => clean(entry.value, 500, (text) => db.prepare('UPDATE research_retired_reviews SET value = ? WHERE id = ?').run(text, entry.id))),
      ...reviews.map((review) => clean(review.value, 120, (text) => db.prepare("UPDATE research_label_reviews SET value = ? WHERE evidence_id = ? AND label = 'theme'").run(text, id))),
      ...themes.map(({ theme }) => clean(theme, 120, (text) => db.prepare('UPDATE research_story_analysis SET theme = ? WHERE evidence_id = ?').run(text, id))),
      ...messages.map((message) => clean(message.excerpt, EVIDENCE_LIMITS.quote, (text) => db.prepare('UPDATE research_thread_messages SET excerpt = ? WHERE id = ?').run(text, message.id)))
    ]
    return changes.includes(true)
  }

  private scrubExtracted(row: EvidenceRow, names: readonly string[]): boolean {
    const values = Object.fromEntries(EXTRACTED.map((field) => [field, scrubText(row[field], EXTRACTED_LIMIT[field], { names })]))
    if (EXTRACTED.every((field) => values[field] === row[field])) return false
    this.core.db.prepare(`UPDATE research_evidence SET ${EXTRACTED.map((field) => `${field} = @${field}`).join(', ')} WHERE id = @id`).run({ ...values, id: row.id })
    return true
  }
}
