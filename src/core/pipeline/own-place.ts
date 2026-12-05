// Whose place a channel is: the owner's own page, or somebody else's place the product only watches (a community, a stranger's page). One rule,
// asked by the reading of who follows (a stranger's followers must never be taken for the owner's) and by the Overview ("My pages" / "Watched").
import { handleFromProfileUrl, handleKey } from '../../shared/people'
import type { Channel } from '../../shared/types'
import type { Core } from '../core'

/** Platforms whose channels are communities many people write in: never a page of the owner's own. */
const COMMUNITIES = new Set(['reddit'])

/** A community many people write in: the owner posts there among the others, though it is nobody's own page. */
export const isCommunity = (channel: Pick<Channel, 'platform'>): boolean => COMMUNITIES.has(channel.platform)

/** The product has a confirmed post of its own (not a reply) on this channel, whenever it was sent. */
export function publishesOn(core: Core, channel: Pick<Channel, 'id'>): boolean {
  return (
    core.db
      .prepare("SELECT 1 FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id WHERE o.channel_id = ? AND o.kind = 'standalone' AND a.state = 'confirmed' LIMIT 1")
      .get(channel.id) !== undefined
  )
}

/** The product has sent, or tried to send, something of the owner's on this channel: a post, or a reply under somebody's post. */
function sendsOn(core: Core, channel: Pick<Channel, 'id'>): boolean {
  return core.db.prepare('SELECT 1 FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id WHERE o.channel_id = ? LIMIT 1').get(channel.id) !== undefined
}

/**
 * Whether the channel is somebody else's page that the product only reads: it is set to observe (nothing is drafted for it), it is not the owner's
 * own place, not a community the owner writes in, and nothing of the owner's was ever sent there. Nobody acts there, so the question "which
 * profile does the browser act as" (DEC-105) has no answer to look for. The first reply the owner sends there ends it: its mission checks the
 * account, and the channel shows that check from then on.
 */
export function onlyWatched(core: Core, channel: Channel): boolean {
  return channel.mode === 'observe' && !isCommunity(channel) && !ownPlace(core, channel) && !sendsOn(core, channel)
}

/**
 * Whether the channel is the owner's own page:
 *  - a community is nobody's own page;
 *  - a channel of an account worked through an API key is the place that key names: the owner's own;
 *  - a channel of a browser account can be anybody's page (one that is only watched): it is the owner's own when the account is named as the page
 *    is, or when the owner publishes there.
 */
export function ownPlace(core: Core, channel: Channel): boolean {
  const account = core.repos.findAccount(channel.accountId)
  if (!account || COMMUNITIES.has(channel.platform)) return false
  if (account.access === 'api') return true
  const handle = handleFromProfileUrl(channel.platform, channel.url)
  if (account.identity && handle !== null && handleKey(account.identity) === handleKey(handle)) return true
  return publishesOn(core, channel)
}
