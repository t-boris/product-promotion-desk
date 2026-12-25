// Account health (DEC-064): counted by the application from what the account sent and what was read under its posts. Nothing is stored.
import { ApiError } from '../../shared/api'
import { channelDisplayName } from '../../shared/channel-name'
import { HEALTH_DAYS, carriesOwnLink, reachOf, warmUpOf, type WarmUp } from '../../shared/account-health'
import type { PostNumbers } from '../../shared/post-numbers'
import type { AccountHealthView, Id } from '../../shared/types'
import { found, requireText } from '../channels/errors'
import type { Core } from '../core'

const DAY_MS = 86_400_000
/** The reach of a channel is taken from the posts of this long. */
const REACH_DAYS = 120

interface SentRow {
  kind: string
  product_id: Id
  text: string
  link: string | null
}

/** What the account sent and the site confirmed, from a moment on. */
function sentSince(core: Core, accountId: Id, sinceIso: string): SentRow[] {
  return core.db
    .prepare(
      `SELECT o.kind, o.product_id, d.text, d.link FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id JOIN drafts d ON d.id = a.draft_id
       WHERE a.account_id = ? AND a.state = 'confirmed' AND a.completed_at >= ?`
    )
    .all(accountId, sinceIso) as SentRow[]
}

/** Tells whether a sent text carries a link to its own product's site; the site of each product is read once. */
function ownLinkTest(core: Core): (sent: SentRow) => boolean {
  const sites = new Map<Id, string | null>()
  const siteOf = (productId: Id): string | null => {
    if (!sites.has(productId)) {
      // A product deleted since has no site to look for.
      const row = core.db.prepare('SELECT website_url FROM products WHERE id = ?').get(productId) as { website_url: string | null } | undefined
      sites.set(productId, row?.website_url ?? null)
    }
    return sites.get(productId) ?? null
  }
  return (sent) => carriesOwnLink(sent.text, sent.link, siteOf(sent.product_id))
}

/** How far the account's warm-up plan has come; null when none was started. */
function warmUpProgress(core: Core, accountId: Id, nowMs: number, hasOwnLink: (sent: SentRow) => boolean): WarmUp | null {
  const started = core.db.prepare('SELECT started_at FROM account_warmups WHERE account_id = ?').get(accountId) as { started_at: string } | undefined
  if (!started) return null
  const since = sentSince(core, accountId, started.started_at)
  return warmUpOf(
    started.started_at,
    nowMs,
    since.filter((s) => s.kind !== 'standalone').length,
    since.filter((s) => s.kind === 'standalone' && hasOwnLink(s)).length
  )
}

/** The numbers read under the posts of a channel sent since a moment, the oldest first. */
function postNumbersSince(core: Core, channelId: Id, sinceIso: string): PostNumbers[] {
  const rows = core.db
    .prepare(
      "SELECT a.likes, a.comments, a.views FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id WHERE o.channel_id = ? AND o.kind = 'standalone' AND a.state = 'confirmed' AND a.numbers_read_at IS NOT NULL AND a.completed_at >= ? ORDER BY a.completed_at"
    )
    .all(channelId, sinceIso) as PostNumbers[]
  return rows.map((r) => ({ likes: r.likes, comments: r.comments, views: r.views }))
}

export function accountHealth(core: Core, args: { accountId: Id }): AccountHealthView {
  const account = found(() => core.repos.account(requireText(args.accountId, 'The account')), 'The account')
  const nowMs = core.clock.now().getTime()
  const sends = sentSince(core, account.id, new Date(nowMs - HEALTH_DAYS * DAY_MS).toISOString())
  const hasOwnLink = ownLinkTest(core)
  const count = (kind: 'post' | 'reply') => {
    const of = sends.filter((s) => (s.kind === 'standalone') === (kind === 'post'))
    return { sent: of.length, withLink: of.filter(hasOwnLink).length }
  }
  const warmUp = warmUpProgress(core, account.id, nowMs, hasOwnLink)
  const channels = core.repos.listChannels().filter((c) => c.accountId === account.id)
  const reachSince = new Date(nowMs - REACH_DAYS * DAY_MS).toISOString()
  return {
    accountId: account.id,
    days: HEALTH_DAYS,
    posts: count('post'),
    replies: count('reply'),
    warmUp,
    reach: channels.map((channel) => {
      const numbers = postNumbersSince(core, channel.id, reachSince)
      return { channelId: channel.id, target: channelDisplayName(channel), platform: channel.platform, posts: numbers.length, ...reachOf(numbers) }
    })
  }
}

/** Starts or stops the warm-up plan of an account (DEC-068). Starting again keeps the day it was started on. It stops nothing and blocks nothing. */
export function setWarmUp(core: Core, args: { accountId: Id; on: boolean }): AccountHealthView {
  const account = found(() => core.repos.account(requireText(args.accountId, 'The account')), 'The account')
  if (typeof args.on !== 'boolean') throw new ApiError('invalid_input', 'Say whether the plan is on.')
  if (args.on) core.db.prepare('INSERT OR IGNORE INTO account_warmups (account_id, started_at) VALUES (?, ?)').run(account.id, core.clock.now().toISOString())
  else core.db.prepare('DELETE FROM account_warmups WHERE account_id = ?').run(account.id)
  core.events.changed('accounts')
  return accountHealth(core, { accountId: account.id })
}
