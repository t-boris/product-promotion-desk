// How a look of the AI in the browser ended, said to the owner in words. The looks differ (a channel watched, one post read, the numbers under the
// owner's posts), and what cuts them short does not: the sentences that are the same for all of them are here.
import { WATCH_TIMEOUT_MS, type WatchOutcome } from '../browser-agent/watch'

const MINUTE_MS = 60_000

/** The look was cut short by its time or by an error; null when it was not. */
export function cutShort(outcome: WatchOutcome): string | null {
  if (outcome.ended === 'timeout') return `The AI did not finish in ${WATCH_TIMEOUT_MS / MINUTE_MS} minutes and was stopped.`
  if (outcome.ended === 'error') return `The AI stopped because of an error: ${outcome.error ?? 'unknown error'}`
  return null
}

/** The AI reported that it cannot go on without a person; null when it did not. */
export function needsOwner({ reported }: WatchOutcome): string | null {
  if (reported?.status !== 'needs_owner') return null
  return `The AI needs you: ${reported.reason || 'the site asks for something only a person can do.'}`
}

/** What kept a look the owner may start again from its end: its time, an error, a human check, something only a person can do. Null when nothing did. */
export function keptFromEnd(outcome: WatchOutcome): string | null {
  const cut = cutShort(outcome)
  if (cut !== null) return cut
  if (outcome.humanCheck) return `The site shows a human check (${outcome.humanCheck}): solve it in the account's browser, then try again.`
  return needsOwner(outcome)
}

/** The AI's own last words, for the end of a sentence; '' when it said nothing. */
export const lastWords = (outcome: WatchOutcome): string => (outcome.said ? ` (its last words: "${outcome.said}")` : '')
