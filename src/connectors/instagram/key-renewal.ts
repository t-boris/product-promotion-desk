// The renewal of an Instagram Login token, which lasts 60 days.
import type { HttpPort, KeptKey, KeyTimes } from '../../core/ports'
import { InstagramApi, isUnifiedInstagramToken } from './api'
import { refusal, tokenRefused } from './refusals'

const DAY_MS = 24 * 3_600_000
/** A token of 60 days is renewed once less than this is left of it by the application's own count: a week after it was last renewed. */
const RENEW_BELOW_MS = 53 * DAY_MS

/** Whether a token is old enough to be renewed, and near enough to its end. */
function renewalDue(now: Date, times: KeyTimes): boolean {
  const changedMs = times.changedAt ? Date.parse(times.changedAt) : Number.NaN
  // A key saved before the application remembered such times is taken as old enough.
  if (!Number.isNaN(changedMs) && now.getTime() - changedMs < DAY_MS) return false
  const endsMs = times.expiresAt ? Date.parse(times.expiresAt) : Number.NaN
  return Number.isNaN(endsMs) || endsMs - now.getTime() <= RENEW_BELOW_MS
}

/**
 * Makes a token of 60 days last 60 days again. Instagram cannot be asked when a token ends, so the application goes by what it remembers: a
 * token is renewed a day after it was saved (Instagram renews only one that is at least a day old), and a week after each renewal.
 */
export async function renewedKey(http: HttpPort, key: string, now: Date, times: KeyTimes): Promise<KeptKey | null> {
  // Unified Login System User tokens (EAA…) talk to graph.facebook.com and do not use ig_refresh_token.
  if (isUnifiedInstagramToken(key) || !renewalDue(now, times)) return null
  const renewed = await new InstagramApi(http, key).refresh()
  if (!renewed.ok) throw tokenRefused(renewed) ? Object.assign(new Error(refusal(renewed)), { name: 'LoginRequiredError' }) : new Error(`Instagram did not renew the token (${renewed.message}).`)
  const token = renewed.result
  if (!token.access_token) throw new Error('Instagram answered the renewal with no token.')
  const lasts = typeof token.expires_in === 'number' && token.expires_in > 0 ? token.expires_in * 1000 : 60 * DAY_MS
  return { key: token.access_token, expiresAt: new Date(now.getTime() + lasts).toISOString() }
}
