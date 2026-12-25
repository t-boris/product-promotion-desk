// Standalone publications (SRC-001 section 5, REQ-003 criterion 5): written by the owner or proposed by the AI
// from approved knowledge and the channel. They ALWAYS need the owner's own approval (never an automatic rule),
// and what the connector can actually post (text, link, images) is decided by the connector and the channel's
// verified capabilities, not here.

import { ApiError, type DraftInput } from '../../shared/api'
import { nextFreeSlot } from '../../shared/schedule'
import type { Id, IsoTime, Opportunity } from '../../shared/types'
import type { Core } from '../core'
import { assertInstagramMediaFits, assertQuickPlatformFits, assertTopicFits, assertVideoAsFits, normalizeDraftInput } from './draft-input'
import { suggestPersonalPost } from './publication-personal'
import { suggestPost } from './publication-suggestion'
import { suggestUpdatePost } from './publication-update'
import { takesInstagramMedia, takesReel } from './send-ways'
import { SEND_LOCKED_STATES, type FlowStore } from './store'

export class PublicationsFlow {
  constructor(
    private readonly core: Core,
    private readonly store: FlowStore
  ) {}

  /** The owner writes a publication by hand. */
  async create(channelId: Id, input: DraftInput): Promise<Opportunity> {
    const channel = this.store.requireChannel(channelId)
    const content = await normalizeDraftInput(input, { productId: channel.productId, media: this.core.services.media! })
    if (!content.text && !content.link && content.attachments.length === 0) {
      throw new ApiError('invalid_input', 'A publication needs text, a link or an image.')
    }
    assertQuickPlatformFits(channel.platform, content)
    assertTopicFits(channel.platform, content)
    assertVideoAsFits(channel.platform, takesReel(this.core, channel), content)
    assertInstagramMediaFits(channel.platform, takesInstagramMedia(this.core, channel), content)
    const opp = this.core.db.transaction(() => {
      const created = this.store.createStandalone(channel, 'draft', 'Written by you')
      this.store.insertDraft(created.id, content, { knowledgeVersionId: null, usedClaimLineageIds: [], rationale: '', author: 'user' })
      return created
    })()
    // The entry says that a draft was written, not what it says, and later edits of it stay out of the log (BUG-066).
    this.core.log.info('pipeline', `Draft written for ${channel.target}`, channel.id)
    this.store.notify()
    return opp
  }

  /**
   * The AI proposes a topic and a draft for the channel. Nothing is published; the owner edits and approves. `focus` and `origin` are for
   * the content mix (DEC-033): what the post is for, and how its card says where it came from.
   */
  suggest(channelId: Id, options: { focus?: string; origin?: string } = {}): Promise<Opportunity> {
    return suggestPost({ core: this.core, store: this.store }, channelId, options)
  }

  /**
   * An own update (DEC-033): the AI writes one post, as the channel's login, from ONE unused note of the owner and from nothing else. The post
   * may state what the note says; a number the note does not contain, an address it does not contain, a fact the model itself says it added,
   * a price, a discount or a prohibited statement refuses it. A draft only: it waits for the owner, as every post does.
   */
  suggestUpdate(channelId: Id, noteId: Id, options: { origin?: string } = {}): Promise<Opportunity> {
    return suggestUpdatePost({ core: this.core, store: this.store }, channelId, noteId, options)
  }

  /**
   * A natural, non-promotional personal post for an individual human profile (Facebook personal profile,
   * Instagram personal, etc.) so the account stays alive and authentic between promotional posts.
   * Requires NO approved product facts, forbids mentioning the product or including any links, and
   * always saves as a draft waiting for owner review and approval.
   */
  suggestPersonal(channelId: Id, options: { origin?: string } = {}): Promise<Opportunity> {
    return suggestPersonalPost({ core: this.core, store: this.store }, channelId, options)
  }

  /**
   * Sets (or clears) the planned send time of a post or a reply, on any channel: where no connector can post, the AI browser carries it when the time comes
   * (DEC-053). Scheduling does not approve: the item still needs the owner's approval, given before that time.
   */
  schedule(id: Id, at: IsoTime | null): Opportunity {
    const opp = this.store.requireOpportunity(id)
    if (SEND_LOCKED_STATES.includes(opp.state)) throw new ApiError('invalid_state', 'This publication has already been sent or is being sent.')
    let scheduledAt: string | null = null
    if (at !== null) {
      const time = Date.parse(at)
      if (Number.isNaN(time)) throw new ApiError('invalid_input', 'The scheduled time is not a valid date.')
      scheduledAt = new Date(time).toISOString()
    }
    this.store.updateOpportunity(id, { scheduledAt })
    this.store.notify()
    return this.store.requireOpportunity(id)
  }

  /**
   * Puts the item on the channel's next free posting time (DEC-053): the first of the channel's times that no other unsent item of the channel holds.
   * It is `schedule` with the time chosen by the channel's own times, so nothing else about the item changes and it still needs the owner's approval.
   */
  enqueue(id: Id): Opportunity {
    const opp = this.store.requireOpportunity(id)
    const channel = this.store.requireChannel(opp.channelId)
    if (channel.settings.postingSlots.length === 0) {
      throw new ApiError('invalid_state', `${channel.target} has no posting times yet. Add them on the channel's page (Posting times), or set a time here.`)
    }
    const taken = (
      this.core.db
        .prepare("SELECT scheduled_at AS at FROM opportunities WHERE channel_id = ? AND id <> ? AND scheduled_at IS NOT NULL AND state NOT IN ('cancelled', 'confirmed', 'failed')")
        .all(channel.id, id) as { at: string }[]
    ).map((row) => row.at)
    const at = nextFreeSlot(channel.settings.postingSlots, taken, this.core.clock.now())
    if (!at) throw new ApiError('invalid_state', `Every posting time of ${channel.target} within a year is taken.`)
    return this.schedule(id, at.toISOString())
  }
}
