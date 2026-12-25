// Several records that turn out to be one story: they are joined into the earliest of them, and the owner's choices go with it.

import { ApiError } from '../../shared/api'
import type { ResearchStudy, StudyRef } from '../../shared/research'
import type { Id, IsoTime } from '../../shared/types'
import type { Core } from '../core'
import { newId, tx } from '../db/database'
import { knownOwn, knownRemoved } from './evidence-ownership'
import { canonicalAddress, type MinimalEvidence } from './intake'
import { scrubText } from './scrub'
import type { ResearchStudies } from './studies'

/** The owner's corrections and reviews of a record leave it and are kept aside: what they were said about is no longer there. */
export function retireReviews(core: Core, id: Id, now: IsoTime): void {
  const records = core.db.prepare(`SELECT field AS label, value, kind FROM research_corrections WHERE evidence_id = ? AND field <> 'quote'
      UNION ALL SELECT label, value, kind FROM research_label_reviews WHERE evidence_id = ?`).all(id, id) as { label: string; value: string; kind: string }[]
  for (const record of records) core.db.prepare('INSERT INTO research_retired_reviews VALUES (?, ?, ?, ?, ?, ?)')
    .run(newId(), id, record.label, scrubText(record.value, 500), record.kind, now)
  core.db.prepare('DELETE FROM research_corrections WHERE evidence_id = ?').run(id)
  core.db.prepare('DELETE FROM research_label_reviews WHERE evidence_id = ?').run(id)
}

/** Owner wording replaces the extracted quote. Never persist two current excerpts of one source. */
export function keepOneQuote(core: Core, id: Id): void {
  core.db.prepare(`UPDATE research_evidence SET quote = '' WHERE id = ? AND EXISTS
      (SELECT 1 FROM research_corrections WHERE evidence_id = ? AND field = 'quote')`).run(id, id)
}

/** Identity sets retain every source row after grouping; a new name hint protects retired aliases, too. */
export function aliasGroup(core: Core, ids: readonly Id[]): Id[] {
  const aliases = core.db.prepare('SELECT alias_id AS alias, target_id AS target FROM research_evidence_aliases').all() as { alias: Id; target: Id }[]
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

export class EvidenceGrouping {
  constructor(
    private readonly core: Core,
    private readonly studies: ResearchStudies
  ) {}

  /**
   * Records kept before every form of a Reddit thread link (any host of the site, a profile prefix, a wrapped mobile page) was known as one
   * address stand under the form they were found in, one record per form. When the thread is read again, the earliest of them takes the
   * thread's address and the others join it, with the owner's choices and corrections; they stay on the list, marked, and count nothing.
   */
  adoptEarlierForms(ref: StudyRef, studyId: Id, record: MinimalEvidence): void {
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

  mergeReplyAliases(ref: StudyRef, targetId: Id, aliasIds: readonly Id[]): void {
    const study = this.studies.require(ref)
    const now = this.core.clock.now().toISOString()
    tx(this.core.db, () => {
      const target = this.core.db.prepare('SELECT id FROM research_evidence WHERE study_id = ? AND id = ?').get(study.id, targetId)
      if (!target) throw new ApiError('not_found', 'Source not found in this study.')
      let merged = false
      for (const alias of new Set(aliasIds)) {
        if (alias !== targetId) merged = this.joinStory(study, targetId, alias, now) || merged
      }
      if (merged) this.studies.evidenceChanged(ref)
    })
  }

  /** One record becomes a part of the target story. False when it is not of this study or was joined before. */
  private joinStory(study: ResearchStudy, targetId: Id, alias: Id, now: IsoTime): boolean {
    const { db } = this.core
    const row = db.prepare('SELECT included FROM research_evidence WHERE study_id = ? AND id = ?').get(study.id, alias) as { included: number } | undefined
    if (!row) return false
    if (!db.prepare('INSERT OR IGNORE INTO research_evidence_aliases (alias_id, target_id) VALUES (?, ?)').run(alias, targetId).changes) return false
    // A removed message cannot contribute its old corrections to a new group.
    const { address } = db.prepare('SELECT address FROM research_evidence WHERE id = ?').get(alias) as { address: string }
    if (!knownRemoved(this.core, study.productId, address) && !knownOwn(this.core, study.productId, address)) {
      if (!row.included) db.prepare('UPDATE research_evidence SET included = 0 WHERE id = ?').run(targetId)
      this.passCuration(alias, targetId)
    }
    retireReviews(this.core, alias, now)
    db.prepare("UPDATE research_evidence SET quote = '' WHERE id = ?").run(alias)
    db.prepare('UPDATE research_thread_messages SET evidence_id = ? WHERE study_id = ? AND evidence_id = ?').run(targetId, study.id, alias)
    db.prepare("UPDATE research_evidence SET source_state = 'unverifiable', unverifiable_at = ?, updated_at = ? WHERE id = ?").run(now, now, alias)
    return true
  }

  /** The corrections, reviews and stances of a joined record go to the target story where it has none of its own. */
  private passCuration(alias: Id, targetId: Id): void {
    const { db } = this.core
    db.prepare(`INSERT OR IGNORE INTO research_corrections (evidence_id, field, value, corrected_at, kind)
      SELECT ?, field, value, corrected_at, kind FROM research_corrections WHERE evidence_id = ?`).run(targetId, alias)
    keepOneQuote(this.core, targetId)
    db.prepare(`INSERT OR IGNORE INTO research_label_reviews SELECT ?, label, value, kind FROM research_label_reviews WHERE evidence_id = ?`).run(targetId, alias)
    db.prepare(`INSERT OR IGNORE INTO research_story_stances SELECT ?, assumption_id, question_version, statement, ai_stance FROM research_story_stances WHERE evidence_id = ?`).run(targetId, alias)
    db.prepare(`INSERT OR IGNORE INTO research_evidence_versions (evidence_id, question_version, labels_pending) SELECT ?, question_version, labels_pending FROM research_evidence_versions WHERE evidence_id = ?`).run(targetId, alias)
  }
}
