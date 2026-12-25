// How one attempt to send can end, and how what a connector or the AI browser said is read into it. Nothing here writes or asks a platform.

import type { LocationOutcome, PostLocation } from '../../shared/post-location'
import type { PublishOutcome } from '../ports'
import type { GateGrant } from './gate'
import { isLoginError } from './login-watch'

export interface ConfirmedOutcome {
  kind: 'confirmed'
  url: string
  externalId: string
  location?: LocationOutcome
}

/** `loginLike`: the failure is worded like "not signed in", which makes the session worth checking. */
export interface FailedOutcome {
  kind: 'failed'
  error: string
  note?: string
  loginLike?: boolean
  /** Nothing was submitted and the AI browser could not be used; the approval stays and the owner may press Send again. */
  hold?: boolean
}

export interface UnknownOutcome {
  kind: 'unknown'
  error: string
  note?: string
  loginLike?: boolean
  location?: LocationOutcome
}

export type AttemptOutcome = ConfirmedOutcome | FailedOutcome | UnknownOutcome

const wordsOr = (value: unknown, otherwise: string): string => (typeof value === 'string' && value.trim() !== '' ? value : otherwise)

/**
 * What became of the place of a send, as the connector or the mission said (`said`), checked for shape. A send that was given a place and says
 * nothing of it put none on: it is marked, with the reason, so a post that went out without its place is never shown as if it had one (DEC-001).
 */
export function placeOf(said: unknown, asked: PostLocation | null): { location?: LocationOutcome } {
  if (!asked) return {}
  const o = said as { attached?: unknown; place?: unknown; reason?: unknown } | null | undefined
  const place = wordsOr(o?.place, asked.name)
  if (o?.attached === true) return { location: { attached: true, place } }
  if (o?.attached === false) return { location: { attached: false, place, reason: wordsOr(o.reason, 'the place could not be put on the post.') } }
  return { location: { attached: false, place, reason: 'this way of publishing puts no place on a post.' } }
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

/** A success is trusted only with a link or an id to show for it. */
function readConfirmed(said: { url?: unknown; externalId?: unknown; location?: unknown }, asked: PostLocation | null): AttemptOutcome {
  const url = text(said.url)
  const externalId = text(said.externalId)
  if (url || externalId) return { kind: 'confirmed', url, externalId, ...placeOf(said.location, asked) }
  return { kind: 'unknown', error: 'The connector reported success without a link or an id, so the result cannot be trusted.', ...placeOf(said.location, asked) }
}

/** `asked`: the place the send was given; what the connector says became of it is kept, and a connector that says nothing put none on. */
export function readOutcome(outcome: PublishOutcome, asked: PostLocation | null): AttemptOutcome {
  const o = outcome as { status?: unknown; url?: unknown; externalId?: unknown; error?: unknown; location?: unknown }
  if (o?.status === 'confirmed') return readConfirmed(o, asked)
  if (o?.status === 'failed') {
    const error = text(o.error) || 'The platform rejected the publication.'
    return { kind: 'failed', error, loginLike: isLoginError(error) }
  }
  if (o?.status === 'unknown') {
    const error = text(o.error) || 'The result could not be confirmed.'
    return { kind: 'unknown', error, loginLike: isLoginError(error), ...placeOf(o.location, asked) }
  }
  return { kind: 'unknown', error: 'The connector returned an unrecognised result.' }
}

/** What the owner reads: the application's wording, then what the AI or the site said (bounded, see MissionResult). The log gets the wording only. */
export const shownToOwner = (outcome: FailedOutcome | UnknownOutcome): string => (outcome.note ? `${outcome.error} ${outcome.note}` : outcome.error)

/** The line for the log and the run list: the application's wording only, never the free text of `note`. */
export function describeOutcome(grant: GateGrant, outcome: AttemptOutcome): string {
  const what = grant.opportunity.kind === 'standalone' ? 'Post' : 'Reply'
  if (outcome.kind === 'confirmed') return `${what} sent to ${grant.request.destination}${outcome.url ? ` (${outcome.url})` : ''}`
  if (outcome.kind === 'failed') return `${what} not sent: ${outcome.error}`
  return `${what} result unknown: ${outcome.error}`
}
