// The kept sign-in of an X account, and what X says when it does not accept it or refuses a request.
import type { KeptKey } from '../../core/ports'
import type { XAnswer, XToken } from './api'

/** What the vault keeps for an X account, as one word: the app's Client ID, the access token of two hours, and the refresh token that gives the next pair. */
export interface Kept {
  c: string
  a: string
  r: string
}

export function parseKept(key: string): Kept | null {
  try {
    const kept = JSON.parse(key) as Partial<Kept>
    return typeof kept.c === 'string' && typeof kept.a === 'string' && typeof kept.r === 'string' ? { c: kept.c, a: kept.a, r: kept.r } : null
  } catch {
    return null
  }
}

export type Refusal = Extract<XAnswer<unknown>, { ok: false }>

export const signInAgain = (said: string): Error => Object.assign(new Error(`X no longer accepts the saved sign-in (${said}). Press “Sign in with X” on the account's page again.`), { name: 'LoginRequiredError' })

/** What X refused, in words. */
export function refusal(answer: Refusal): string {
  if (answer.status === 401) return `X no longer accepts the saved sign-in (${answer.message}). Press “Sign in with X” on the account's page again.`
  if (answer.status === 429) return `X asks to wait before the next request (${answer.message}).`
  if (answer.status === 402 || /usage-capped|credits/i.test(`${answer.type} ${answer.message}`)) return `X did not take it for a reason of payment (${answer.message}). See the credits and the limits of your app in X's Developer Console.`
  if (answer.status === 403) return `X does not allow it (${answer.message}).`
  return `X refused it: ${answer.message}`
}

export const unreadable = (answer: Refusal): Error => (answer.status === 401 ? signInAgain(answer.message) : new Error(refusal(answer)))

/** The pair X gave, as the vault keeps it with the app's id, and when its access token ends. */
export function keptFrom(clientId: string, token: XToken, now: Date): KeptKey {
  if (!token.access_token || !token.refresh_token) throw new Error('X answered without the tokens of a sign-in that stays (the permission “offline.access”). Nothing was saved.')
  const lasts = typeof token.expires_in === 'number' && token.expires_in > 0 ? token.expires_in : 7_200
  return { key: JSON.stringify({ c: clientId, a: token.access_token, r: token.refresh_token } satisfies Kept), expiresAt: new Date(now.getTime() + lasts * 1000).toISOString() }
}
