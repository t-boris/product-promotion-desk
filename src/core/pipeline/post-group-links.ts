// The site's address on the versions of a group (DEC-044): which address each channel's version is given, which link is shared by all of them, and whether
// a version differs from the master by the owner's hand or only by the address the application wrote.

import { channelDisplayName } from '../../shared/channel-name'
import { siteLinkFor } from '../../shared/post-format'
import type { Channel, Draft, Id, PostMaster } from '../../shared/types'
import type { Core } from '../core'

/** A cover the owner changed, or took off, on one version is a change by hand: the AI's adaptation must not put the shared one back. */
const sameCover = (draft: Draft, master: PostMaster): boolean =>
  (draft.videoCover?.atMs ?? null) === (master.videoCover?.atMs ?? null) && (draft.videoCover?.picture.sha256 ?? null) === (master.videoCover?.picture.sha256 ?? null)

/**
 * `siteLinks`: the site addresses the application writes (DEC-044): this version's own, which the core put at the end of its first draft, and the ones
 * it tagged for the product's other channels (the form of 0.129.0 gave every version the first channel's). None of them is a change the owner made.
 */
const sameLink = (draft: Draft, master: PostMaster, siteLinks: ReadonlySet<string>): boolean =>
  draft.link === master.link || (master.link === null && draft.link !== null && siteLinks.has(draft.link))

const sameMaster = (draft: Draft, master: PostMaster, siteLinks: ReadonlySet<string>): boolean =>
  draft.title === master.title &&
  draft.text === master.text &&
  sameLink(draft, master, siteLinks) &&
  draft.markup === master.markup &&
  draft.postType === (master.postType ?? 'article') &&
  sameCover(draft, master) &&
  JSON.stringify(draft.attachments.map((a) => a.sha256)) === JSON.stringify(master.attachments.map((a) => a.sha256))

/** The owner changed this version by hand: the latest draft is theirs and is not the master any more. */
export const editedByHand = (draft: Draft | null, master: PostMaster, siteLinks: ReadonlySet<string> = new Set()): boolean => draft !== null && draft.author === 'user' && !sameMaster(draft, master, siteLinks)

export class GroupLinks {
  constructor(private readonly core: Core) {}

  /** The site's address that ends a new post on this channel (DEC-044), or null: what the first draft of a version was given besides the master. */
  ofChannel(productId: Id, channel: Channel): string | null {
    return siteLinkFor(channel.platform, this.core.repos.product(productId), channel.target)
  }

  /**
   * The link every version shares. The site's address the application wrote for one channel is not shared: each version is given its own channel's
   * (`ofChannel`, when its first draft is written), or a visit from Threads would be counted as one from the channel the post was written for.
   * `from`: the channel of the post the group is made from; its own site address, tagged or not (Instagram's is not), is that channel's only.
   */
  shared(productId: Id, link: string | null, from?: Channel): string | null {
    if (link === null) return null
    if (from && link === this.ofChannel(productId, from)) return null
    return this.tagged(productId).has(link) ? null : link
  }

  /**
   * Every site address with a channel's tags the application writes for this product: each channel's own (its target), and the one the post form wrote
   * before 0.129.1 (its display name). A link the owner wrote is never among them, even one to the site with tags of their own (`?utm_campaign=spring`).
   */
  tagged(productId: Id): Set<string> {
    const product = this.core.repos.product(productId)
    const bare = product.websiteUrl?.trim() ?? ''
    const links = new Set<string>()
    for (const channel of this.core.repos.listChannels().filter((c) => c.productId === productId)) {
      for (const name of [channel.target, channelDisplayName(channel)]) {
        const link = siteLinkFor(channel.platform, product, name)
        if (link !== null && link !== bare) links.add(link)
      }
    }
    return links
  }

  /**
   * The site addresses that are no change of the owner's on a version of `channel` (`editedByHand`): any the application tagged for one of the product's
   * channels, and the version's own. The plain address is the version's own only where its platform takes it so (Instagram, or tagging off): the owner
   * who takes the tags off a Threads version's address has changed it.
   */
  writtenByApp(tagged: ReadonlySet<string>, productId: Id, channel: Channel): ReadonlySet<string> {
    const own = this.ofChannel(productId, channel)
    return own === null || tagged.has(own) ? tagged : new Set([...tagged, own])
  }
}
