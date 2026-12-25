// Which Instagram account a saved token speaks for: asked from Instagram, by the way of each kind of token, and remembered for a while.
import type { ConnectorContext } from '../../core/ports'
import { InstagramApi, type InstagramAnswer, type InstagramList, type InstagramProfile } from './api'
import { handleOf } from './ids'
import { tokenRefused, unreadable } from './refusals'

const PROFILE_FIELDS = 'user_id,username,name,account_type,followers_count'
const UNIFIED_PROFILE_FIELDS = 'id,username,name,followers_count'

/** The profile of a token with the id its posts are made under. */
export type OwnProfile = InstagramProfile & { accountId: string }

/** One piece of work for one account: where it is done for, the API with the account's token, and whose token it is. */
export interface InstagramSession {
  ctx: ConnectorContext
  api: InstagramApi
  profile: OwnProfile
}

/** The API with the token of the account; null when none is saved. */
export async function clientOf(ctx: ConnectorContext): Promise<InstagramApi | null> {
  const token = await ctx.apiKey()
  return token ? new InstagramApi(ctx.http, token) : null
}

export async function requireClient(ctx: ConnectorContext): Promise<InstagramApi> {
  const api = await clientOf(ctx)
  if (!api) throw Object.assign(new Error('No Instagram access token is saved for this account. Save it on the account\'s page.'), { name: 'LoginRequiredError' })
  return api
}

/** The profile as one object: Meta's pages show it both plain and inside a `data` list. */
function profileOf(body: InstagramProfile & { data?: InstagramProfile[] }): InstagramProfile {
  return Array.isArray(body.data) && body.data[0] ? body.data[0] : body
}

/** The id the publishing pages put into their addresses: the professional account's, which Instagram names `user_id`. */
export const accountIdOf = (profile: InstagramProfile): string | null => profile.user_id ?? profile.id ?? null

export const profileAddress = (profile: InstagramProfile): string => (profile.username ? `https://www.instagram.com/${profile.username}/` : 'https://www.instagram.com/')

/** The account of that name among those a token may use; the first one when none has it. */
function pickAccount(list: InstagramProfile[], preferredHandle?: string | null): InstagramProfile | null {
  const wanted = preferredHandle?.replace(/^@/, '').trim().toLowerCase()
  const exact = wanted ? list.find((item) => item.username?.toLowerCase() === wanted) : undefined
  return exact ?? list[0] ?? null
}

const NO_ACCOUNT: InstagramAnswer<InstagramProfile> = {
  ok: false,
  status: 404,
  code: 0,
  message: 'This token has no assigned Instagram professional account. In Meta for Developers open your Instagram use case, add your professional Instagram account, and generate a token for it.'
}

async function assignedAccounts(api: InstagramApi): Promise<InstagramAnswer<InstagramProfile[]>> {
  const assigned = await api.get<InstagramList<InstagramProfile>>('me/assigned_instagram_accounts', { fields: UNIFIED_PROFILE_FIELDS })
  return assigned.ok ? { ok: true, result: assigned.result.data ?? [] } : assigned
}

async function pageLinkedAccounts(api: InstagramApi): Promise<InstagramAnswer<InstagramProfile[]>> {
  const pages = await api.get<InstagramList<{ instagram_business_account?: InstagramProfile }>>('me/accounts', {
    fields: `instagram_business_account{${UNIFIED_PROFILE_FIELDS}}`
  })
  if (!pages.ok) return pages
  return { ok: true, result: (pages.result.data ?? []).flatMap((p) => (p.instagram_business_account ? [p.instagram_business_account] : [])) }
}

/** What one list of accounts settles: the account it gives, or that the token is not accepted at all. Null when another list is to be asked. */
function settledBy(list: InstagramAnswer<InstagramProfile[]>, preferredHandle?: string | null): InstagramAnswer<InstagramProfile> | null {
  if (!list.ok) return tokenRefused(list) ? list : null
  const hit = pickAccount(list.result, preferredHandle)
  return hit ? { ok: true, result: hit } : null
}

/** Asks Instagram whose token it is. A Unified Login token may have several accounts: the one of the preferred name is taken. */
export async function askAccount(api: InstagramApi, preferredHandle?: string | null): Promise<InstagramAnswer<InstagramProfile>> {
  if (!api.unified) {
    const me = await api.get<InstagramProfile & { data?: InstagramProfile[] }>('me', { fields: PROFILE_FIELDS })
    return me.ok ? { ok: true, result: profileOf(me.result) } : me
  }
  const assigned = await assignedAccounts(api)
  const own = settledBy(assigned, preferredHandle)
  if (own) return own
  // Fallback for classic Facebook Login tokens whose Instagram account is linked to a Facebook Page.
  const linked = await pageLinkedAccounts(api)
  const onPage = settledBy(linked, preferredHandle)
  if (onPage) return onPage
  return !assigned.ok && !linked.ok ? assigned : NO_ACCOUNT
}

/** The account each token belongs to, as Instagram named it at the last check. */
export class InstagramAccounts {
  private readonly profiles = new Map<string, InstagramProfile>()

  forget(ctx: ConnectorContext): void {
    this.profiles.delete(ctx.account.id)
  }

  remember(ctx: ConnectorContext, profile: InstagramProfile): void {
    this.profiles.set(ctx.account.id, profile)
  }

  /** Whose token it is: asked from Instagram, and remembered until the next sign-in check. */
  async profile(ctx: ConnectorContext, api: InstagramApi): Promise<OwnProfile> {
    const wanted = ctx.channel.url ? handleOf(ctx.channel.url) : ctx.account.identity?.replace(/^@/, '') ?? null
    const cached = this.profiles.get(ctx.account.id)
    const kept = cached && (!wanted || !cached.username || cached.username.toLowerCase() === wanted) ? cached : await this.fresh(ctx, api, wanted)
    const accountId = accountIdOf(kept)
    if (!accountId) throw new Error('Instagram named no id for the account of this token.')
    return { ...kept, accountId }
  }

  private async fresh(ctx: ConnectorContext, api: InstagramApi, preferredHandle: string | null): Promise<InstagramProfile> {
    const me = await askAccount(api, preferredHandle)
    if (!me.ok) throw unreadable(me)
    this.remember(ctx, me.result)
    return me.result
  }
}
