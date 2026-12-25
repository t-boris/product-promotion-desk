// What Threads answers when it does not do what it was asked, and how that is said to the owner.
import type { ThreadsAnswer } from './api'

/** The Graph's own code for "the token is not accepted". */
const TOKEN_REFUSED = 190

type Refusal = Extract<ThreadsAnswer<unknown>, { ok: false }>

export const tokenRefused = (answer: Refusal): boolean => answer.code === TOKEN_REFUSED || answer.status === 401

/** What Threads refused, in words. */
export function refusal(answer: Refusal): string {
  if (tokenRefused(answer)) return 'Threads does not accept the access token: it ended or was withdrawn. Make a new one (the steps on the account\'s page) and save it there.'
  if (answer.status === 429) return `Threads asks to wait before the next request (${answer.message}).`
  return `Threads refused it: ${answer.message}`
}

/** A refusal while reading. The name of a refused token makes the monitor read it as a sign-in problem of the account, which it is. */
export function unreadable(answer: Refusal): Error {
  const error = new Error(refusal(answer))
  return tokenRefused(answer) ? Object.assign(error, { name: 'LoginRequiredError' }) : error
}
