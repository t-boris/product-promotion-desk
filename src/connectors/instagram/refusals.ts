// What Instagram refused, in words, and which refusals mean that the access token itself is not accepted.
import type { InstagramAnswer } from './api'

/** The Graph's own code for "the token is not accepted", and its code for "no such object, or you may not see it". */
const TOKEN_REFUSED = 190
export const NO_SUCH_OBJECT = 100

export type Refusal = Extract<InstagramAnswer<unknown>, { ok: false }>

export const tokenRefused = (answer: Refusal): boolean => answer.code === TOKEN_REFUSED || answer.status === 401

/** What Instagram refused, in words. */
export function refusal(answer: Refusal): string {
  if (tokenRefused(answer)) return 'Instagram does not accept the access token: it ended or was withdrawn. Generate a new one (the steps on the account\'s page) and save it there.'
  if (answer.status === 429) return `Instagram asks to wait before the next request (${answer.message}).`
  return `Instagram refused it: ${answer.message}`
}

/** A refusal while reading. The name of a refused token makes the monitor read it as a sign-in problem of the account, which it is. */
export function unreadable(answer: Refusal): Error {
  const error = new Error(refusal(answer))
  return tokenRefused(answer) ? Object.assign(error, { name: 'LoginRequiredError' }) : error
}
