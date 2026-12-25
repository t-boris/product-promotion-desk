// How the application asks Pinterest as the developer app of an account: the token each app is given, asked for anew when it has ended or was
// withdrawn, and what a refusal of Pinterest means in words.
import type { ConnectorContext } from '../../core/ports'
import { PinterestApi, askToken, type PinterestAnswer } from './api'

const DAY_MS = 24 * 3_600_000

export type Refusal = Extract<PinterestAnswer<unknown>, { ok: false }>

export const keyRefused = (answer: Refusal): boolean => answer.status === 401

/** What Pinterest refused, in words. */
export function refusal(answer: Refusal): string {
  if (keyRefused(answer)) return `Pinterest does not accept the app id and the app secret key (${answer.message}). See both on the app's page in “My apps” and save them again on the account's page; the account that owns the app needs two-factor authentication.`
  if (answer.status === 429) return `Pinterest asks to wait before the next request (${answer.message}).`
  if (answer.status === 403) return `Pinterest does not allow it (${answer.message}). An app registered after 14 September 2026 reads boards and pins only of a business account.`
  return `Pinterest refused it: ${answer.message}`
}

export function unreadable(answer: Refusal): Error {
  const error = new Error(refusal(answer))
  return keyRefused(answer) ? Object.assign(error, { name: 'LoginRequiredError' }) : error
}

/** The two values the vault keeps as one word: the app id, a colon, the app secret key. */
function splitKept(kept: string): { appId: string; secretKey: string } | null {
  const at = kept.indexOf(':')
  return at > 0 ? { appId: kept.slice(0, at), secretKey: kept.slice(at + 1) } : null
}

/** How long a new token works, by Pinterest's answer: thirty days when it does not say. */
const lastsMs = (expiresIn: number | undefined): number => (typeof expiresIn === 'number' && expiresIn > 0 ? expiresIn * 1000 : 30 * DAY_MS)

export class PinterestClients {
  /** The token Pinterest gave each account's app, kept in memory only, and when it ends. */
  private readonly tokens = new Map<string, { token: string; untilMs: number }>()

  /** The next request of the account asks for a new token. */
  forget(accountId: string): void {
    this.tokens.delete(accountId)
  }

  /** A client with a token that has at least a day left; a new token is asked for when there is none. Null when no key is saved. */
  async client(ctx: ConnectorContext, fresh = false): Promise<PinterestApi | null> {
    const kept = await ctx.apiKey()
    if (!kept) return null
    const now = ctx.clock.now().getTime()
    const has = fresh ? undefined : this.tokens.get(ctx.account.id)
    if (has && has.untilMs - now > DAY_MS) return new PinterestApi(ctx.http, has.token)
    const pair = splitKept(kept)
    if (!pair) throw Object.assign(new Error('The saved Pinterest key is not an app id with a secret key. Save both again on the account\'s page.'), { name: 'LoginRequiredError' })
    const answer = await askToken(ctx.http, pair.appId, pair.secretKey)
    if (!answer.ok) throw unreadable(answer)
    const token = answer.result.access_token
    if (!token) throw new Error('Pinterest answered with no token.')
    this.tokens.set(ctx.account.id, { token, untilMs: now + lastsMs(answer.result.expires_in) })
    return new PinterestApi(ctx.http, token)
  }

  private async requireClient(ctx: ConnectorContext): Promise<PinterestApi> {
    const api = await this.client(ctx)
    if (!api) throw Object.assign(new Error('No Pinterest app id and secret key are saved for this account. Save them on the account\'s page.'), { name: 'LoginRequiredError' })
    return api
  }

  /** One request; a token Pinterest no longer takes (withdrawn before its time) is asked for anew once, and the request made again. */
  async ask<T>(ctx: ConnectorContext, call: (api: PinterestApi) => Promise<PinterestAnswer<T>>): Promise<PinterestAnswer<T>> {
    const first = await call(await this.requireClient(ctx))
    if (first.ok || !keyRefused(first)) return first
    const again = await this.client(ctx, true)
    return again ? call(again) : first
  }
}
