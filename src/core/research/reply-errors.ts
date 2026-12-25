// What is recorded and shown when a linked thread could not be read. The replies collected before are kept.

import type { ResearchThreadErrorKind, StudyRef } from '../../shared/research'
import type { Id, IsoTime } from '../../shared/types'
import type { LinkedThreadRow, ReplyServices } from './reply-rows'
import { scrubDiagnostic } from './scrub'

export const MONITOR_ACCESS_ERRORS = {
  login: 'Sign in to the selected Reddit account to refresh replies.',
  captcha: 'Solve the CAPTCHA on the selected account to refresh replies.',
  takeover: 'You are controlling the browser; refresh resumes when you hand it back.',
  unreachable: 'The selected channel cannot read the thread right now. Accumulated replies are kept.'
} as const

/** The error of a thread in the words shown to the owner. */
export function threadError(row: Pick<LinkedThreadRow, 'lastError' | 'lastErrorKind' | 'url'>): string | null {
  if (!row.lastError) return null
  if (row.lastErrorKind === 'takeover') return MONITOR_ACCESS_ERRORS.takeover
  if (row.lastErrorKind === 'login') {
    if (/CAPTCHA/i.test(row.lastError)) return MONITOR_ACCESS_ERRORS.captcha
    if (/^(Account .* (?:is signed out|is not available)|The site asks)/i.test(row.lastError)) return MONITOR_ACCESS_ERRORS.login
  }
  if (row.lastErrorKind === 'unreachable' && /^(Account .* is not available|Reading the channel failed)/i.test(row.lastError)) {
    return MONITOR_ACCESS_ERRORS.unreachable
  }
  return scrubDiagnostic(row.lastError, { keepLinks: [row.url] })
}

/** A thread cannot be read, or what came back is not that thread: the reason is recorded on the thread and nothing else changes. */
export class ReadRefused extends Error {
  constructor(message: string, readonly kind: ResearchThreadErrorKind) {
    super(message)
  }
}

export function recordThreadError({ core, studies }: ReplyServices, linkedThreadId: Id, now: IsoTime, message: string, kind: ResearchThreadErrorKind): void {
  const prior = core.db.prepare(`SELECT l.study_id AS studyId, s.product_id AS productId, l.last_error_kind AS kind
    FROM research_linked_threads l JOIN research_studies s ON s.id = l.study_id WHERE l.id = ?`)
    .get(linkedThreadId) as (StudyRef & { kind: string | null }) | undefined
  core.db.prepare(`
    UPDATE research_linked_threads
       SET last_run_at = ?, last_error = ?, last_error_kind = ?
     WHERE id = ?
  `).run(now, message, kind, linkedThreadId)
  if (prior && prior.kind !== kind) studies.evidenceChanged(prior)
}
