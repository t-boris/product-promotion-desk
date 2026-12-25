// One post for several channels (DEC-032). The owner writes a post once; each channel gets a version of it. A group is a wrapper and nothing
// more: every version is an ordinary standalone opportunity of one channel, with its own drafts, its own approval (bound to its own exact
// content, account and destination), its own send and its own failure. The gate, the hash, the sending flow and the scheduler do not know
// groups exist, so what the owner approved is what is sent, as for a single post, and a version that fails never holds another back.
//
// What a group adds is only convenience, and every step of it is the owner's press or a proposal:
//  - the AI rewrites the master for each platform (`adapt`); a version the owner changed by hand, or approved, is left alone unless the owner
//    points at it, and the AI's text never replaces what the owner wrote while it was being written;
//  - one press approves every version after the owner has read it (`approve`): each by its own approval, only for the draft the owner was
//    shown (`seen`), and a version that cannot be approved is named with its reason and left out;
//  - one press sends the versions that were approved at that moment, one after another (`sendAll`): a version approved, changed or edited
//    after the press is not sent by it.
// Nothing here approves or sends by itself: this file is not reached from the scheduler.

import { ApiError, type DraftInput } from '../../shared/api'
import { mixedKindReasonOfType, postTypeOfPlatform, type PostType } from '../../shared/quick-post'
import type { PostContent } from '../../shared/post-format'
import type { Channel, GroupChannelOption, Id, IsoTime, Opportunity, PostGroupCard, PostGroupOutcome, PostGroupResult, PostMaster, PostVersion } from '../../shared/types'
import type { Core } from '../core'
import { buildCard } from './cards'
import { assertQuickPlatformFits, normalizeDraftInput } from './draft-input'
import type { DraftHelp } from './draft-help'
import { GroupAdapter } from './post-group-adapt'
import { GroupApprovals, type PostGroupsOptions, type SeenDrafts } from './post-group-approvals'
import { availabilityProblem, channelOption, fitProblems, publishingBarred } from './post-group-fit'
import { SiteLinkRepair } from './post-group-link-repair'
import { editedByHand, GroupLinks } from './post-group-links'
import { GroupRecords, OWN_WORDS, type Provenance, type StoredGroup } from './post-group-records'
import { labelOf } from './post-group-results'
import type { PublicationsFlow } from './publications'
import type { ReviewFlow } from './review'
import { chooseExecutor, sendWays } from './send-ways'
import type { SendingFlow } from './sending'
import { SEND_LOCKED_STATES, type FlowStore } from './store'

export { adaptInstruction } from './post-group-adapt'
export { GROUP_SEND_GAP_MS, type PostGroupsOptions } from './post-group-approvals'
export { editedByHand } from './post-group-links'

/** The master of a group made from this post. `link`: the one every version shares. */
function masterOf(content: Omit<PostMaster, 'markup'> & Partial<Pick<PostMaster, 'markup'>>, link: string | null): PostMaster {
  const master: PostMaster = { title: content.title, text: content.text, link, attachments: content.attachments, markup: content.markup ?? 'legacy' }
  // A quick post's group carries its type and card, so every version is a quick post with the same picture (DEC-046).
  if (content.postType === 'quick') {
    master.postType = 'quick'
    master.card = content.card ?? null
  }
  // The cover belongs to the video, so every version carries it; a channel that cannot be given it says so on its preview.
  if (content.videoCover) master.videoCover = content.videoCover
  return master
}

/** The post in the form, as far as it is written, to be judged for each channel. */
const contentOf = (input: DraftInput): PostContent => ({
  title: (input.title ?? '').trim() || null,
  text: (input.text ?? '').trim(),
  link: (input.link ?? '').trim() || null,
  attachments: input.attachments ?? [],
  markup: input.markup === 'markdown' ? 'markdown' : 'legacy',
  ...(input.postType === 'quick' ? { postType: 'quick' as const } : {})
})

function assertSeen(seen: SeenDrafts): void {
  if (typeof seen !== 'object' || seen === null || Array.isArray(seen)) throw new ApiError('invalid_input', 'Say which text of each version you were shown.')
}

/** The flows of a single post, of which a post for several channels uses these steps for each of its versions. */
export interface SinglePostFlows {
  review: Pick<ReviewFlow, 'approve' | 'saveDraft' | 'reject' | 'currentHash'>
  sending: Pick<SendingFlow, 'send'>
  help: Pick<DraftHelp, 'refine'>
  publications: Pick<PublicationsFlow, 'schedule' | 'enqueue'>
}

export class PostGroupsFlow {
  private readonly review: SinglePostFlows['review']
  private readonly help: SinglePostFlows['help']
  private readonly publications: SinglePostFlows['publications']
  private readonly busy = new Set<Id>()
  private readonly records: GroupRecords
  private readonly links: GroupLinks
  private readonly approvals: GroupApprovals

  constructor(
    private readonly core: Core,
    private readonly store: FlowStore,
    flows: SinglePostFlows,
    options: PostGroupsOptions = {}
  ) {
    this.review = flows.review
    this.help = flows.help
    this.publications = flows.publications
    this.records = new GroupRecords(core, store)
    this.links = new GroupLinks(core)
    this.approvals = new GroupApprovals(core, store, flows.review, flows.sending, options)
  }

  // ───────────── making a group ─────────────

  async create(productId: Id, channelIds: Id[], input: DraftInput): Promise<PostGroupCard> {
    const channels = this.channelsOf(productId, channelIds, 2)
    const content = await normalizeDraftInput(input, { productId, media: this.core.services.media! })
    if (!content.text && !content.link && content.attachments.length === 0) throw new ApiError('invalid_input', 'A post needs text, a link or a picture.')
    // Q-008 / DEC-041 / DEC-095: picture channels and article channels are never mixed in one group, and a quick post stays on picture platforms.
    const kinds = channels.map((c) => postTypeOfPlatform(c.platform))
    for (const kind of kinds) {
      const mixed = mixedKindReasonOfType(kind, kinds)
      if (mixed) throw new ApiError('invalid_input', mixed)
    }
    for (const channel of channels) assertQuickPlatformFits(channel.platform, content)
    const master = masterOf(content, this.links.shared(productId, content.link))
    const id = this.core.db.transaction(() => {
      const group = this.records.insert(productId, master, OWN_WORDS)
      // The topic the owner typed is no part of the master (it is not words): it goes to the versions of the platforms that have a field for it.
      for (const channel of channels) this.records.addVersion(group, channel, content.topicTag ?? null)
      return group.id
    })()
    this.core.log.info('pipeline', `A post was written for ${channels.length} channels`, productId)
    this.store.notify()
    return this.get(id)
  }

  /** "Also post to…": the owner's existing post joins a group (made from it if it has none) and gets a version for each of the channels. */
  async extend(opportunityId: Id, channelIds: Id[]): Promise<PostGroupCard> {
    const opp = this.store.requireOpportunity(opportunityId)
    if (opp.kind !== 'standalone') throw new ApiError('invalid_state', 'Only a post of your own can go to more channels.')
    if (opp.state === 'cancelled') throw new ApiError('invalid_state', 'This post was deleted.')
    const draft = this.core.repos.latestDraft(opp.id)
    if (!draft) throw new ApiError('no_draft', 'This post has no text yet.')
    const id = this.core.db.transaction(() => {
      let group: StoredGroup
      if (opp.groupId) group = this.records.require(opp.groupId)
      else {
        const master = masterOf(draft, this.links.shared(opp.productId, draft.link, this.store.requireChannel(opp.channelId)))
        const provenance: Provenance = { knowledgeVersionId: draft.knowledgeVersionId, usedClaimLineageIds: draft.usedClaimLineageIds, rationale: draft.rationale, author: draft.author }
        group = this.records.insert(opp.productId, master, provenance)
        this.store.updateOpportunity(opp.id, { groupId: group.id })
      }
      const taken = new Set(this.records.liveVersions(group.id).map((v) => v.channelId))
      const channels = this.channelsOf(opp.productId, channelIds.filter((c) => !taken.has(c)), 1)
      // Q-008 / DEC-095: the existing post's own type decides (an older article on Facebook stays an article and extends to article channels, not picture channels).
      const groupKind: PostType = group.master.postType ?? 'article'
      for (const channel of channels) {
        const mixed = mixedKindReasonOfType(postTypeOfPlatform(channel.platform), [groupKind])
        if (mixed) throw new ApiError('invalid_input', mixed)
        assertQuickPlatformFits(channel.platform, { postType: groupKind })
      }
      for (const channel of channels) this.records.addVersion(group, channel, draft.topicTag)
      return group.id
    })()
    this.store.notify()
    return this.get(id)
  }

  /**
   * Before 0.129.1 the form gave every version of a picture post the site's address tagged for the first channel ticked, and a picture post has no field
   * to change it. Each version not yet approved (state draft) whose link carries another channel's tags gets its own channel's, as a new draft by the
   * same author; nothing approved is changed under the owner. Run at start; how many were given their own link.
   */
  giveVersionsTheirOwnSiteLinks(): Promise<number> {
    return new SiteLinkRepair(this.core, this.store, this.review, this.links).run()
  }

  // ───────────── reading ─────────────

  get(id: Id): PostGroupCard {
    const { provenance: _provenance, ...group } = this.records.require(id)
    const tagged = this.links.tagged(group.productId)
    return { group, versions: this.records.liveVersions(id).map((opp) => this.versionOf(group, opp, tagged)) }
  }

  private versionOf(group: PostGroupCard['group'], opp: Opportunity, tagged: ReadonlySet<string>): PostVersion {
    const card = buildCard(this.core, this.store, opp)
    const channel = this.store.requireChannel(opp.channelId)
    const ways = sendWays(this.core, undefined, channel)
    const draft = card.draft
    const account = this.core.repos.account(channel.accountId)
    const problems = draft ? fitProblems(this.core, channel.platform, draft, ways) : []
    const unavailable = availabilityProblem(channel, account.status)
    return {
      card,
      problems: unavailable ? [...problems, unavailable] : problems,
      edited: editedByHand(draft, group.master, this.links.writtenByApp(tagged, group.productId, channel)),
      // A channel no connector can post to goes out by the AI browser or not at all: the line names that way, and the problems say what stops it now.
      way: ways.noConnector ? 'ai_browser' : draft ? chooseExecutor(ways, draft, channel.platform) : 'connector'
    }
  }

  list(productId: Id): PostGroupCard[] {
    const rows = this.core.db
      .prepare(
        `SELECT g.id FROM post_groups g WHERE g.product_id = ? AND EXISTS (SELECT 1 FROM opportunities o WHERE o.group_id = g.id AND o.state <> 'cancelled') ORDER BY g.rowid DESC`
      )
      .all(productId) as { id: string }[]
    return rows.map((r) => this.get(r.id))
  }

  /**
   * Every channel of the product that could carry a post, and whether this post fits it as it is. The app suggests those that fit and are not
   * chosen yet; it chooses nothing. A rule, not the AI: the limits of a platform are facts, and a post that does not fit says what is wrong.
   * It judges what the approval judges (the platform's limits and pictures).
   */
  channels(productId: Id, input: DraftInput, chosen: Id[] = [], from?: Id): GroupChannelOption[] {
    const content = contentOf(input)
    // The link every row shares, once: a site address the application wrote for one channel (the draft "Also post to…" asks with) is that channel's.
    const shared = this.links.shared(productId, content.link, from === undefined ? undefined : this.store.requireChannel(from))
    const options = this.core.repos
      .listChannels()
      .filter((channel) => channel.productId === productId && publishingBarred(channel) === null)
      // Judged as this channel's version will be written: with the shared link, else with the site's address tagged for this channel.
      .map((channel) => channelOption(this.core, channel, { ...content, link: shared ?? this.links.ofChannel(productId, channel) }, chosen))
    return options.sort((a, b) => Number(b.fits) - Number(a.fits) || a.platform.localeCompare(b.platform) || a.target.localeCompare(b.target))
  }

  // ───────────── the group-wide steps (each is the owner's press) ─────────────

  /**
   * The AI rewrites the master for each version's platform. It stores a new draft by the AI; any approval of the version no longer applies.
   * Without `opportunityIds` it leaves alone what the owner has a claim on: a version they changed by hand, one they approved, one they put
   * off, one that was sent. Naming a version asks for it (an edited one also needs `force`). If the owner changes a version while the AI is
   * writing, the AI's text is dropped and the owner's stays.
   */
  async adapt(id: Id, opportunityIds: Id[] | undefined, force: boolean): Promise<PostGroupOutcome> {
    const group = this.records.require(id)
    if (opportunityIds && opportunityIds.some((one) => !this.records.liveVersions(id).some((v) => v.id === one))) {
      throw new ApiError('invalid_input', 'That is not a version of this post.')
    }
    return this.whileClaimed(id, async () => {
      const live = this.records.liveVersions(id)
      const versions = opportunityIds !== undefined ? live.filter((opp) => opportunityIds.includes(opp.id)) : live
      const adapter = new GroupAdapter(this.core, this.store, this.links, this.review, this.help)
      return adapter.adapt(group, versions, { picked: opportunityIds !== undefined, force })
    })
  }

  /**
   * The owner's one press, after reading every version. Each version is approved by the same call as a single post (its own checks, its own
   * hash), and only if its latest draft is the one the owner was shown: a version that changed since is left for the owner to read again.
   */
  async approve(id: Id, seen: Record<Id, Id>): Promise<PostGroupOutcome> {
    this.records.require(id)
    assertSeen(seen)
    return this.whileClaimed(id, () => this.approvals.approve(this.records.liveVersions(id), seen))
  }

  /**
   * One planned send time for every approved version whose latest draft is the one the owner was shown (`seen`, DEC-093).
   * A version that is not approved, changed after being shown, has a stale approval or was already sent is named with its reason and left untouched.
   */
  scheduleAll(id: Id, at: IsoTime, seen: Record<Id, Id>): PostGroupOutcome {
    if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) throw new ApiError('invalid_input', 'The scheduled time is not a valid date.')
    const scheduledAt = new Date(Date.parse(at)).toISOString()
    return this.planVersions(id, seen, (opp) => this.publications.schedule(opp.id, scheduledAt))
  }

  /**
   * Spreads the approved versions across their channels' next free posting times (DEC-093), each by the same rule as a single version (`enqueue`).
   * A channel without posting times, or a version that is not approved or changed since `seen`, is named with its reason and left untouched; the rest get their slot.
   */
  enqueueAll(id: Id, seen: Record<Id, Id>): PostGroupOutcome {
    return this.planVersions(id, seen, (opp) => this.publications.enqueue(opp.id))
  }

  private planVersions(id: Id, seen: Record<Id, Id>, apply: (opp: Opportunity) => Opportunity): PostGroupOutcome {
    this.records.require(id)
    assertSeen(seen)
    this.claim(id)
    try {
      const results = this.approvals.plan(this.records.liveVersions(id), seen, apply)
      return { card: this.get(id), results }
    } finally {
      this.busy.delete(id)
    }
  }

  /**
   * The owner's one press. It sends the versions that were approved AT THAT MOMENT, as they were approved (the approval of each is
   * noted at the press): one approved, changed or edited afterwards is not sent by it. They go out one after another with a pause; one that
   * fails or is held stops nothing else.
   */
  async sendAll(id: Id): Promise<PostGroupOutcome> {
    this.records.require(id)
    return this.whileClaimed(id, () => this.approvals.send(this.records.liveVersions(id)))
  }

  /** Deletes the versions that were not sent. A version that was sent stays, as an ordinary post. */
  remove(id: Id): PostGroupCard {
    this.records.require(id)
    for (const opp of this.records.liveVersions(id)) {
      if (SEND_LOCKED_STATES.includes(opp.state)) continue
      this.review.reject(opp.id, 'Deleted with its post for several channels.')
    }
    return this.get(id)
  }

  // ───────────── parts ─────────────

  private claim(id: Id): void {
    if (this.busy.has(id)) throw new ApiError('busy', 'This post is being worked on right now. Wait until it is done.')
    this.busy.add(id)
  }

  /** One press at a time on a group; the card is read again when the press is done. */
  private async whileClaimed(id: Id, work: () => Promise<PostGroupResult[]>): Promise<PostGroupOutcome> {
    this.claim(id)
    try {
      const results = await work()
      return { card: this.get(id), results }
    } finally {
      this.busy.delete(id)
    }
  }

  /** The channels for a group: of this product, each once, each able to publish (what is only held for now is shown, not refused). */
  private channelsOf(productId: Id, channelIds: Id[], atLeast: number): Channel[] {
    const unique = [...new Set(channelIds)]
    if (unique.length < atLeast) throw new ApiError('invalid_input', atLeast > 1 ? 'Choose two or more channels for one post.' : 'Choose the channels the post should also go to.')
    return unique.map((channelId) => {
      const channel = this.store.requireChannel(channelId)
      if (channel.productId !== productId) throw new ApiError('invalid_input', 'A post for several channels stays within one product.')
      const barred = publishingBarred(channel)
      if (barred !== null) throw new ApiError('channel_cannot_publish', `${labelOf(channel)} cannot publish posts (${barred}).`)
      return channel
    })
  }
}
