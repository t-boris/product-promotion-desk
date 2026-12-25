// What research may say about its own work: lines for the log and the words of a failure, without any text of a source.

import type { Id, LogLevel } from '../../shared/types'
import type { Core } from '../core'
import { AiError, type AiErrorKind } from '../ports'
import { RequestLimitReached } from './requests'
import { scrubDiagnostic } from './scrub'

const AI_FAILURE: Partial<Record<AiErrorKind, string>> = {
  cancelled: 'Research work was stopped.',
  unavailable: 'Choose an available AI engine in Settings to read research stories.',
  timeout: 'The AI engine did not answer in time. Retry this step.',
  invalid_output: 'The AI engine answered in a form that could not be used. Retry this step.'
}

export function logResearch(core: Core, level: LogLevel, message: string, links: readonly string[] = [], channelId: Id | null = null): void {
  core.log.log(level, 'research', scrubDiagnostic(message, { keepLinks: links }), channelId)
}

export function failureWords(error: unknown): string {
  if (error instanceof RequestLimitReached) return error.message
  const known = error instanceof AiError ? AI_FAILURE[error.kind] : undefined
  return known ?? 'Research work could not finish. Try again when the source and AI engine are available.'
}
