import type { AnalysisStory, ResearchSample, ResearchUnit } from '../../shared/research'
import { sampleCounts } from '../../shared/research-filters'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { canonicalAddress } from './intake'

export interface MessageUnit {
  evidenceId: Id
  url: string
  threadUrl: string
}
const threadAddress = (url: string): string => (canonicalAddress(url) ?? url).replace(/^(https:\/\/reddit\.com\/comments\/[a-z0-9]+)\/_\/[a-z0-9]+$/, '$1')

function units(rows: { id: string; url: string; evidenceId: Id }[]): ResearchUnit[] {
  const grouped = new Map<string, ResearchUnit>()
  for (const row of rows) {
    const unit = grouped.get(row.id) ?? { id: row.id, url: row.url, evidenceIds: [] }
    if (!unit.evidenceIds.includes(row.evidenceId)) unit.evidenceIds.push(row.evidenceId)
    grouped.set(row.id, unit)
  }
  return [...grouped.values()]
}

/** The replies of the study's own threads that stories were made from, while the thread can still be verified. */
export function linkedMessages(core: Core, studyId: Id): MessageUnit[] {
  return core.db.prepare(`
      SELECT m.evidence_id AS evidenceId, m.url, l.url AS threadUrl FROM research_thread_messages m
      JOIN research_linked_threads l ON l.id = m.linked_thread_id
      WHERE m.study_id = ? AND m.is_own = 0 AND m.state = 'active' AND m.evidence_id IS NOT NULL
      AND l.thread_state = 'verifiable'
    `).all(studyId) as MessageUnit[]
}

/** Use the same record membership for summaries and future filtered tab drill-downs. */
export function researchSample(stories: AnalysisStory[], messages: MessageUnit[]): ResearchSample {
  const included = stories.filter((story) => story.evidence.counts)
  const ids = new Set(included.map((story) => story.evidence.id))
  const linked = messages.filter((message) => ids.has(message.evidenceId))
  const replyIds = new Set(linked.map((message) => message.evidenceId))
  const explicit = included.filter((s) => /\/comments\/[a-z0-9]+\/_\/[a-z0-9]+$/.test(canonicalAddress(s.evidence.url) ?? '') && !replyIds.has(s.evidence.id))
  const messageUnits = units([
    ...linked.map((m) => ({ id: canonicalAddress(m.url) ?? m.url, url: m.url, evidenceId: m.evidenceId })),
    ...explicit.map((s) => ({ id: canonicalAddress(s.evidence.url)!, url: s.evidence.url, evidenceId: s.evidence.id }))
  ])
  return {
    threads: units([
      ...linked.map((m) => ({ id: threadAddress(m.threadUrl), url: m.threadUrl, evidenceId: m.evidenceId })),
      ...included.filter((s) => !replyIds.has(s.evidence.id)).map((s) => ({ id: threadAddress(s.evidence.url), url: threadAddress(s.evidence.url), evidenceId: s.evidence.id }))
    ]),
    messages: messageUnits,
    // The filtered tabs use this same function, so their numbers are the summary's numbers.
    ...sampleCounts(included, replyIds, new Set(messageUnits.flatMap((unit) => unit.evidenceIds)))
  }
}
