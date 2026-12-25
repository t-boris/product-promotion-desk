// The life of a Threads access token: what the vault keeps for a pasted one, and its renewal before it ends.
import { HttpNoAnswerError } from '../../core/net/http'
import type { HttpPort, KeptKey } from '../../core/ports'
import { ThreadsApi, type ThreadsAnswer, type ThreadsToken, type ThreadsTokenFacts } from './api'
import { tokenRefused, unreadable } from './refusal'

const DAY_MS = 24 * 3_600_000
/** A token of an hour is a short one; anything that lasts longer than this is kept as it is. */
const SHORT_TOKEN_MS = 2 * DAY_MS
/** A token of 60 days is renewed once less than this is left of it, so a Mac that was off for weeks still finds it alive. */
const RENEW_BELOW_MS = 45 * DAY_MS

const untilOf = (now: Date, token: ThreadsToken): string | null =>
  typeof token.expires_in === 'number' && token.expires_in > 0 ? new Date(now.getTime() + token.expires_in * 1000).toISOString() : null

/** Threads gives a moment in seconds since 1970, and 0 or nothing when it does not know it. */
const momentMs = (seconds: number | undefined): number | null => (typeof seconds === 'number' && seconds > 0 ? seconds * 1000 : null)

const factsIn = (answer: ThreadsAnswer<ThreadsTokenFacts>): ThreadsTokenFacts['data'] => (answer.ok ? answer.result.data : undefined)

/** Asks Threads while a token is being saved: with no answer nothing is saved, and the owner is told so. */
async function askBeforeSaving<T>(ask: () => Promise<T>): Promise<T> {
  try {
    return await ask()
  } catch (error) {
    if (error instanceof HttpNoAnswerError) throw new Error(`Threads did not answer (${error.message}), so the token was not saved. Try again.`, { cause: error })
    throw error
  }
}

async function exchanged(api: ThreadsApi, secret: string, now: Date): Promise<KeptKey> {
  const long = await askBeforeSaving(() => api.exchange(secret))
  if (!long.ok) throw new Error(`Threads did not exchange the token for one that lasts (${long.message}). Check that the secret is the “Threads app secret” of the same app, and that the token is less than an hour old.`)
  if (!long.result.access_token) throw new Error('Threads answered the exchange with no token. Nothing was saved.')
  return { key: long.result.access_token, expiresAt: untilOf(now, long.result) }
}

export async function tokenToKeep(http: HttpPort, pasted: { key: string; secret: string | null }, now: Date): Promise<KeptKey> {
  const api = new ThreadsApi(http, pasted.key)
  const facts = await askBeforeSaving(() => api.facts())
  if (!facts.ok && tokenRefused(facts)) throw new Error('Threads does not accept this token: it ended, or it was not copied whole. Generate a new one and paste it at once.')
  const data = factsIn(facts)
  if (data?.is_valid === false) throw new Error('Threads says this token is no longer valid. Generate a new one and paste it at once.')
  const endsMs = momentMs(data?.expires_at)
  if (endsMs !== null && endsMs - now.getTime() > SHORT_TOKEN_MS) return { key: pasted.key, expiresAt: new Date(endsMs).toISOString() }
  if (pasted.secret) return exchanged(api, pasted.secret, now)
  // Threads said when the token ends, and it is within the day: saved as it is, the account would stop working in an hour.
  if (endsMs !== null) throw new Error('This token is a short one: Threads gives it for an hour. Paste it again together with the “Threads app secret” of your app (“App settings”, “Basic”), and the application exchanges the two for a token that lasts 60 days.')
  // Threads did not say how long it lasts: it is kept as it is, and the sign-in check says whether it works.
  return { key: pasted.key, expiresAt: null }
}

export async function renewedToken(http: HttpPort, key: string, now: Date): Promise<KeptKey | null> {
  const api = new ThreadsApi(http, key)
  const facts = await api.facts()
  if (!facts.ok && tokenRefused(facts)) throw unreadable(facts)
  const data = factsIn(facts)
  const endsMs = momentMs(data?.expires_at)
  const madeMs = momentMs(data?.issued_at)
  if (endsMs !== null && endsMs - now.getTime() > RENEW_BELOW_MS) return null
  if (madeMs !== null && now.getTime() - madeMs < DAY_MS) return null
  return renewed(api, now)
}

async function renewed(api: ThreadsApi, now: Date): Promise<KeptKey> {
  const answer = await api.refresh()
  if (!answer.ok) throw tokenRefused(answer) ? unreadable(answer) : new Error(`Threads did not renew the token (${answer.message}).`)
  if (!answer.result.access_token) throw new Error('Threads answered the renewal with no token.')
  return { key: answer.result.access_token, expiresAt: untilOf(now, answer.result) }
}
