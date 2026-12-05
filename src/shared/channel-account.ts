// Who a channel posts as, the other addresses of its place, and its last account check (DEC-105). Kept per channel, never on the account: the
// identity an approval was bound to (the account's) does not move when a check learns who a channel acts as.

import type { IsoTime } from './types'

/**
 * Where the expected identity of a channel comes from. `target`: the channel's own address names it (an Instagram handle, a Facebook Page's number), or
 * the account's own login does (a Reddit user). `first_check`: nothing could be told from the address, so the identity seen on the first check that
 * passed is kept. `owner`: the owner said it.
 */
export type IdentityHow = 'target' | 'first_check' | 'owner'

/** The identity a channel posts as. `ids` are the keys an address of the profile gives (a handle, a Facebook number or vanity name), lower case. */
export interface ChannelIdentity {
  handle: string | null
  name: string | null
  profileUrl: string | null
  ids: string[]
  how: IdentityHow
}

/**
 * Who the browser was seen acting as: the name the site shows, and the address of the profile link the page has for it. A site may show the acting
 * profile as a name without a link: then `profileUrl` is null and `readFrom` says on which account control the application read the name itself.
 * A name without either proves nothing.
 */
export interface SeenIdentity {
  name: string | null
  profileUrl: string | null
  readFrom?: 'top_bar' | 'account_menu'
}

/** `redirect`: the site sent the channel's address there when the application opened it. `seen`: the profile link of the channel's identity a check saw. */
export type PlaceHow = 'redirect' | 'seen'

export interface ChannelPlace {
  address: string
  how: PlaceHow
  learnedAt: IsoTime
}

/** What the channel page shows of the account check. Names and addresses are data of the site and are shown as they are. */
export interface ChannelAccountView {
  /** The other addresses the channel's place opens as. */
  places: ChannelPlace[]
  /** Who the channel posts as, as far as it is known; null when nothing is known yet. */
  postsAs: { label: string; profileUrl: string | null; how: IdentityHow } | null
  /** Whether "Not this one" applies: the identity was kept from a check, not told by the channel's own address. */
  canReject: boolean
  /**
   * The channel is somebody else's page that is only watched: nothing of the owner's is posted there, so nobody acts there and there is no profile to
   * check. The card says so in one line (`cannotCheck`) instead of "Posts as", the last check and "Check the account now".
   */
  onlyWatched: boolean
  /** Why "Check the account now" cannot run for this channel (its account is connected through its key only, or the page is only watched), in a plain sentence; null when it can. */
  cannotCheck: string | null
  /** The last account check, before a mission or on the owner's press; null before the first one. */
  lastCheck: { at: IsoTime; passed: boolean; result: string; seenName: string | null; seenUrl: string | null } | null
}
