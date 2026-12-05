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
import { channelDisplayName } from '../../shared/channel-name'
import { mixedKindReasonOfType, postTypeOfPlatform, type PostType } from '../../shared/quick-post'
import { hasTopicField } from '../../shared/topic-tag'
import { carouselRule, characterCount, deadAddressNote, formOf, judgedForFit, kindsOf, platformLabel, renderForPlatform, siteLinkFor, type PostContent, type SendWays } from '../../shared/post-format'
import type {
  Channel,
  Draft,
  GroupChannelOption,
  Id,
  IsoTime,
  Opportunity,
  PostGroup,
  PostGroupCard,
  PostGroupOutcome,
  PostGroupResult,
  PostMaster,
  PostVersion
} from '../../shared/types'
import { newId, toJson } from '../db/database'
import type { Core } from '../core'
import { buildCard } from './cards'
import { assertQuickPlatformFits, normalizeDraftInput } from './draft-input'
import type { DraftHelp } from './draft-help'
import { SendBlockedError } from './gate'
import type { PublicationsFlow } from './publications'
import type { ReviewFlow } from './review'
import { chooseExecutor, sendFitProblems, sendWays } from './send-ways'
import type { SendingFlow } from './sending'
import { SEND_LOCKED_STATES, type FlowStore } from './store'
import { errorMessage } from './util'

/** A pause between one send of a group and the next: the sites see a person posting, not a burst. */
export const GROUP_SEND_GAP_MS = 5000

const FINISHED: Opportunity['state'][] = ['sending', 'confirmed', 'unknown_result']
const NOT_PUBLISHABLE = ['unavailable', 'restricted']
const BLOCKS_A_SEND = ['unavailable', 'restricted', 'needs_user']
/** A platform with a limit above this has none worth telling the AI (Reddit's 40,000 is not a limit a post is shortened for). */
const WISH_LIMIT_MAX = 5000

export interface PostGroupsOptions {
  /** The pause between two sends; tests make it nothing. */
  sleep?: (ms: number) => Promise<void>
  gapMs?: number
}

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** The wish to the AI for one platform, in the words of the platform's own limits (it must stay within the AI helper's length for a wish). */
export function adaptInstruction(platform: string, link: string | null = null): string {
  const form = formOf(platform)
  const parts = [`Adapt this post for ${platformLabel(platform)}.`, form.format === 'markdown' ? 'Markdown is fine.' : 'Write plain text with no markdown marks.']
  if (form.textLimit !== null && form.textLimit <= WISH_LIMIT_MAX) {
    // Where the link goes at the end of the text (DEC-036) it takes room of the limit: the words get what is left.
    const taken = form.link === 'in_text' && link?.trim() ? characterCount(link.trim()) + 2 : 0
    const room = form.textLimit - taken > 20 ? form.textLimit - taken : form.textLimit
    parts.push(room < form.textLimit ? `At most ${room} characters, because the link is added after the text (aim for ${Math.floor(room * 0.9)}).` : `At most ${form.textLimit} characters (aim for ${Math.floor(form.textLimit * 0.9)}).`)
  }
  parts.push('Keep the meaning, every fact and every link; add no new claim.')
  return parts.join(' ')
}

/**
 * `siteLinks`: the site addresses the application writes (DEC-044): this version's own, which the core put at the end of its first draft, and the ones
 * it tagged for the product's other channels (the form of 0.129.0 gave every version the first channel's). None of them is a change the owner made.
 */
const sameMaster = (draft: Draft, master: PostMaster, siteLinks: ReadonlySet<string>): boolean =>
  draft.title === master.title &&
  draft.text === master.text &&
  (draft.link === master.link || (master.link === null && draft.link !== null && siteLinks.has(draft.link))) &&
  draft.markup === master.markup &&
  draft.postType === (master.postType ?? 'article') &&
  // A cover the owner changed, or took off, on one version is a change by hand: the AI's adaptation must not put the shared one back.
  (draft.videoCover?.atMs ?? null) === (master.videoCover?.atMs ?? null) &&
  (draft.videoCover?.picture.sha256 ?? null) === (master.videoCover?.picture.sha256 ?? null) &&
  JSON.stringify(draft.attachments.map((a) => a.sha256)) === JSON.stringify(master.attachments.map((a) => a.sha256))

/** The owner changed this version by hand: the latest draft is theirs and is not the master any more. */
export const editedByHand = (draft: Draft | null, master: PostMaster, siteLinks: ReadonlySet<string> = new Set()): boolean => draft !== null && draft.author === 'user' && !sameMaster(draft, master, siteLinks)

const labelOf = (channel: Channel): string => `${platformLabel(channel.platform)} ${channelDisplayName(channel)}`

/**
 * Where the master came from, copied into every version made from it: a post the AI proposed from approved facts keeps the facts it stands on,
 * so a fact that is withdrawn later returns every copy of it to review, not only the first.
 */
interface Provenance {
  knowledgeVersionId: Id | null
  usedClaimLineageIds: Id[]
  rationale: string
  author: 'ai' | 'user'
}

const OWN_WORDS: Provenance = { knowledgeVersionId: null, usedClaimLineageIds: [], rationale: '', author: 'user' }

type StoredGroup = PostGroup & { provenance: Provenance }

export class PostGroupsFlow {
  private readonly busy = new Set<Id>()

  constructor(
    private readonly core: Core,
    private readonly store: FlowStore,
    private readonly review: Pick<ReviewFlow, 'approve' | 'saveDraft' | 'reject' | 'currentHash'>,
    private readonly sending: Pick<SendingFlow, 'send'>,
    private readonly help: Pick<DraftHelp, 'refine'>,
    private readonly publications: Pick<PublicationsFlow, 'schedule' | 'enqueue'>,
    private readonly options: PostGroupsOptions = {}
  ) {}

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
    const master: PostMaster = { title: content.title, text: content.text, link: this.masterLink(productId, content.link), attachments: content.attachments, markup: content.markup ?? 'legacy' }
    // A quick post's group carries its type and card, so every version is a quick post with the same picture (DEC-046).
    if (content.postType === 'quick') {
      master.postType = 'quick'
      master.card = content.card ?? null
    }
    // The cover belongs to the video, so every version carries it; a channel that cannot be given it says so on its preview.
    if (content.videoCover) master.videoCover = content.videoCover
    const id = this.core.db.transaction(() => {
      const group = this.insertGroup(productId, master, OWN_WORDS)
      // The topic the owner typed is no part of the master (it is not words): it goes to the versions of the platforms that have a field for it.
      for (const channel of channels) this.addVersion(group, channel, content.topicTag ?? null)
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
      if (opp.groupId) group = this.requireGroup(opp.groupId)
      else {
        const master: PostMaster = { title: draft.title, text: draft.text, link: this.masterLink(opp.productId, draft.link, this.store.requireChannel(opp.channelId)), attachments: draft.attachments, markup: draft.markup }
        if (draft.postType === 'quick') {
          master.postType = 'quick'
          master.card = draft.card
        }
        if (draft.videoCover) master.videoCover = draft.videoCover
        const provenance: Provenance = { knowledgeVersionId: draft.knowledgeVersionId, usedClaimLineageIds: draft.usedClaimLineageIds, rationale: draft.rationale, author: draft.author }
        group = this.insertGroup(opp.productId, master, provenance)
        this.store.updateOpportunity(opp.id, { groupId: group.id })
      }
      const taken = new Set(this.liveVersions(group.id).map((v) => v.channelId))
      const channels = this.channelsOf(opp.productId, channelIds.filter((c) => !taken.has(c)), 1)
      // Q-008 / DEC-095: the existing post's own type decides (an older article on Facebook stays an article and extends to article channels, not picture channels).
      const groupKind: PostType = group.master.postType ?? 'article'
      for (const channel of channels) {
        const mixed = mixedKindReasonOfType(postTypeOfPlatform(channel.platform), [groupKind])
        if (mixed) throw new ApiError('invalid_input', mixed)
        assertQuickPlatformFits(channel.platform, { postType: groupKind })
      }
      for (const channel of channels) this.addVersion(group, channel, draft.topicTag)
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
  async giveVersionsTheirOwnSiteLinks(): Promise<number> {
    const known = new Map<Id, Set<string>>()
    const tagged = (productId: Id): Set<string> => known.get(productId) ?? known.set(productId, this.taggedSiteLinks(productId)).get(productId)!
    // The groups' shared link first: a master that holds one channel's address would call every other version changed by hand, and "Also post to…" would copy it.
    const groups = this.core.db
      .prepare("SELECT g.id, g.product_id, g.master_json FROM post_groups g JOIN products p ON p.id = g.product_id WHERE json_extract(g.master_json, '$.link') IS NOT NULL")
      .all() as { id: string; product_id: string; master_json: string }[]
    for (const row of groups) {
      try {
        const master = JSON.parse(row.master_json) as PostMaster
        if (master.link && tagged(row.product_id).has(master.link)) {
          this.core.db.prepare('UPDATE post_groups SET master_json = ? WHERE id = ?').run(toJson({ ...master, link: null }), row.id)
        }
      } catch (error) {
        this.core.log.warn('pipeline', `A post's shared link could not be cleared: ${errorMessage(error)}`)
      }
    }
    // Versions nobody approved yet (being written, or waiting for the approval); an approved one is never changed under the owner.
    const rows = this.core.db
      .prepare("SELECT id FROM opportunities WHERE group_id IS NOT NULL AND kind = 'standalone' AND state IN ('draft', 'awaiting_approval')")
      .all() as { id: string }[]
    let fixed = 0
    for (const { id } of rows) {
      try {
        const opp = this.store.requireOpportunity(id)
        const draft = this.core.repos.latestDraft(id)
        if (!draft || draft.link === null || this.core.repos.activeApproval(draft.id) || !tagged(opp.productId).has(draft.link)) continue
        const own = this.siteLinkOf(opp.productId, this.store.requireChannel(opp.channelId))
        if (own === null || own === draft.link) continue
        await this.review.saveDraft(id, { title: draft.title, text: draft.text, link: own, attachments: draft.attachments, markup: draft.markup }, { author: draft.author, expectDraftId: draft.id })
        // The line that says what last happened to it (a send that failed) still holds: only the address changed.
        if (opp.reason) this.store.updateOpportunity(id, { reason: opp.reason })
        this.core.log.info('pipeline', `Post version ${id} was given its own channel's site link in place of another channel's`)
        fixed += 1
      } catch (error) {
        // One version that cannot be saved (its picture is gone, it changed meanwhile) does not stop the others; it is tried again at the next start.
        this.core.log.warn('pipeline', `A post version could not be given its own site link: ${errorMessage(error)}`)
      }
    }
    return fixed
  }

  // ───────────── reading ─────────────

  get(id: Id): PostGroupCard {
    const { provenance: _provenance, ...group } = this.requireGroup(id)
    const tagged = this.taggedSiteLinks(group.productId)
    const versions = this.liveVersions(id).map((opp): PostVersion => {
      const card = buildCard(this.core, this.store, opp)
      const channel = this.store.requireChannel(opp.channelId)
      const ways = sendWays(this.core, undefined, channel)
      const draft = card.draft
      const account = this.core.repos.account(channel.accountId)
      const problems: string[] = []
      if (draft) {
        problems.push(...this.fitProblems(channel.platform, draft, ways))
      }
      const unavailable = this.availabilityProblem(channel, account.status)
      if (unavailable) problems.push(unavailable)
      return {
        card,
        problems,
        edited: editedByHand(draft, group.master, this.appSiteLinks(tagged, group.productId, channel)),
        // A channel no connector can post to goes out by the AI browser or not at all: the line names that way, and the problems say what stops it now.
        way: ways.noConnector ? 'ai_browser' : draft ? chooseExecutor(ways, draft, channel.platform) : 'connector'
      }
    })
    return { group, versions }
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
    const content: PostContent = {
      title: (input.title ?? '').trim() || null,
      text: (input.text ?? '').trim(),
      link: (input.link ?? '').trim() || null,
      attachments: input.attachments ?? [],
      markup: input.markup === 'markdown' ? 'markdown' : 'legacy',
      ...(input.postType === 'quick' ? { postType: 'quick' as const } : {})
    }
    const options: GroupChannelOption[] = []
    // The link every row shares, once: a site address the application wrote for one channel (the draft "Also post to…" asks with) is that channel's.
    const shared = this.masterLink(productId, content.link, from === undefined ? undefined : this.store.requireChannel(from))
    for (const channel of this.core.repos.listChannels().filter((c) => c.productId === productId)) {
      const publish = channel.capabilities.find((c) => c.key === 'publish_post')
      if (publish && NOT_PUBLISHABLE.includes(publish.status)) continue
      const account = this.core.repos.account(channel.accountId)
      // Judged as this channel's version will be written: with the shared link, else with the site's address tagged for this channel.
      const own: PostContent = { ...content, link: shared ?? this.siteLinkOf(productId, channel) }
      const rendered = renderForPlatform(own, channel.platform)
      const problems = this.fitProblems(channel.platform, own, sendWays(this.core, undefined, channel))
      const unavailable = this.availabilityProblem(channel, account.status)
      const fits = problems.length === 0 && unavailable === null
      // An address the platform will not open is what the owner must hear on that row, before what it takes.
      const fit = fits ? (deadAddressNote(channel.platform, own.text) ?? this.fitReason(channel.platform, rendered.text, own)) : null
      options.push({
        channelId: channel.id,
        platform: channel.platform,
        target: channelDisplayName(channel),
        accountLabel: account.label,
        accountName: account.identity?.trim() || account.label,
        link: own.link,
        fits,
        reason: fit ?? unavailable ?? problems[0] ?? '',
        suggested: fits && !chosen.includes(channel.id)
      })
    }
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
    const group = this.requireGroup(id)
    if (opportunityIds && opportunityIds.some((one) => !this.liveVersions(id).some((v) => v.id === one))) {
      throw new ApiError('invalid_input', 'That is not a version of this post.')
    }
    this.claim(id)
    try {
      const results: PostGroupResult[] = []
      const tagged = this.taggedSiteLinks(group.productId)
      for (const opp of this.liveVersions(id)) {
        const picked = opportunityIds !== undefined
        if (picked && !opportunityIds.includes(opp.id)) continue
        const channel = this.store.requireChannel(opp.channelId)
        const label = labelOf(channel)
        const skip = (reason: string): void => {
          results.push({ opportunityId: opp.id, channelLabel: label, status: 'skipped', reason })
        }
        const draft = this.core.repos.latestDraft(opp.id)
        if (!draft) skip('It has no text yet.')
        else if (SEND_LOCKED_STATES.includes(opp.state)) skip('It was sent already.')
        else if (group.master.text.trim() === '') skip('The post has no words to adapt (only a picture or a link).')
        else if (editedByHand(draft, group.master, this.appSiteLinks(tagged, group.productId, channel)) && !force) skip('You changed it by hand, so it was left as it is. Start over to let the AI adapt it again.')
        else if (!picked && opp.state === 'deferred') skip('You put it off, so it was left as it is. Choose it to adapt it.')
        else if (!picked && this.core.repos.activeApproval(draft.id)) skip('You approved it, so it was left as it is. Choose it to adapt it again (that cancels its approval).')
        else {
          // The link the version keeps: the shared one, else its own channel's site address, unless the owner took the address out (it stays out, DEC-044);
          // "Start over" replaces the owner's changes, so the version has its own address again.
          const link = group.master.link ?? (draft.link === null && !force ? null : this.siteLinkOf(group.productId, channel))
          try {
            const written = await this.help.refine({
              field: 'text',
              opportunityId: opp.id,
              form: { title: group.master.title ?? '', text: group.master.text },
              instruction: adaptInstruction(channel.platform, link)
            })
            const text = (written.text ?? '').trim()
            if (!text) throw new ApiError('suggest_failed', 'The AI gave back no text.')
            // Only if the version is still the draft that was adapted: a hand edit made while the AI wrote is not replaced.
            // The version stands on the master, with the site's address its first draft was given (DEC-044), so the rewrite does not lose it.
            await this.review.saveDraft(opp.id, { ...group.master, text, link }, { author: 'ai', expectDraftId: draft.id })
            const saved = this.core.repos.latestDraft(opp.id)
            const problems = saved ? this.fitProblems(channel.platform, saved, sendWays(this.core, undefined, channel)) : []
            results.push({ opportunityId: opp.id, channelLabel: label, status: 'done', reason: problems.length > 0 ? `Adapted, but ${problems[0]}` : 'Adapted. Read it, then approve.' })
          } catch (error) {
            if (error instanceof ApiError && error.code === 'conflict') skip('You changed it while the AI was writing, so the AI\'s text was dropped.')
            else results.push({ opportunityId: opp.id, channelLabel: label, status: 'failed', reason: errorMessage(error) })
          }
        }
      }
      return { card: this.get(id), results }
    } finally {
      this.busy.delete(id)
    }
  }

  /**
   * The owner's one press, after reading every version. Each version is approved by the same call as a single post (its own checks, its own
   * hash), and only if its latest draft is the one the owner was shown: a version that changed since is left for the owner to read again.
   */
  async approve(id: Id, seen: Record<Id, Id>): Promise<PostGroupOutcome> {
    this.requireGroup(id)
    if (typeof seen !== 'object' || seen === null || Array.isArray(seen)) throw new ApiError('invalid_input', 'Say which text of each version you were shown.')
    this.claim(id)
    try {
      const results: PostGroupResult[] = []
      for (const opp of this.liveVersions(id)) {
        const label = labelOf(this.store.requireChannel(opp.channelId))
        const skip = (reason: string): void => {
          results.push({ opportunityId: opp.id, channelLabel: label, status: 'skipped', reason })
        }
        if (FINISHED.includes(opp.state)) {
          skip('It was sent already.')
          continue
        }
        const draft = this.core.repos.latestDraft(opp.id)
        if (!draft) skip('It has no text yet.')
        else if (seen[opp.id] === undefined) skip('It was not shown to you: read it, then approve.')
        else if (seen[opp.id] !== draft.id) skip('It changed after you looked at it: read it again, then approve.')
        else {
          // The approval is the single post's: its checks, its hash, its refusals (the platform's limits, a picture that is gone).
          try {
            await this.review.approve(opp.id)
            results.push({ opportunityId: opp.id, channelLabel: label, status: 'done', reason: 'Approved.' })
          } catch (error) {
            skip(errorMessage(error))
          }
        }
      }
      return { card: this.get(id), results }
    } finally {
      this.busy.delete(id)
    }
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
    this.requireGroup(id)
    if (typeof seen !== 'object' || seen === null || Array.isArray(seen)) throw new ApiError('invalid_input', 'Say which text of each version you were shown.')
    this.claim(id)
    try {
      const results: PostGroupResult[] = []
      for (const opp of this.liveVersions(id)) {
        const label = labelOf(this.store.requireChannel(opp.channelId))
        const skip = (reason: string): void => {
          results.push({ opportunityId: opp.id, channelLabel: label, status: 'skipped', reason })
        }
        if (FINISHED.includes(opp.state)) {
          skip('It was sent already.')
          continue
        }
        const draft = this.core.repos.latestDraft(opp.id)
        if (!draft) {
          skip('It has no text yet.')
          continue
        }
        const approval = this.core.repos.activeApproval(draft.id)
        if (opp.state !== 'ready' || !approval) {
          skip('It is not approved yet: approve it first.')
          continue
        }
        if (approval.approvedBy !== 'user') {
          skip('Only a version you approved yourself can be scheduled.')
          continue
        }
        if (seen[opp.id] === undefined) {
          skip('It was not shown to you: read it, then set a time.')
          continue
        }
        if (seen[opp.id] !== draft.id) {
          skip('It changed after you looked at it: read it again, then set a time.')
          continue
        }
        const current = this.review.currentHash(opp, draft)
        if (approval.contentHash !== current.hash || approval.accountId !== current.accountId || approval.destination !== current.destination) {
          skip('Its approval no longer applies: review and approve it again.')
          continue
        }
        try {
          const updated = apply(opp)
          results.push({
            opportunityId: opp.id,
            channelLabel: label,
            status: 'done',
            reason: `Scheduled for ${updated.scheduledAt}.`,
            ...(updated.scheduledAt ? { scheduledAt: updated.scheduledAt } : {})
          })
        } catch (error) {
          skip(errorMessage(error))
        }
      }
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
    this.requireGroup(id)
    this.claim(id)
    try {
      // version -> the approval it had at the press (an approval is of one exact draft, so this says both)
      const pressed = new Map<Id, Id>()
      for (const opp of this.liveVersions(id)) {
        if (opp.state !== 'ready') continue
        const draft = this.core.repos.latestDraft(opp.id)
        const approval = draft ? this.core.repos.activeApproval(draft.id) : null
        if (approval) pressed.set(opp.id, approval.id)
      }
      const results: PostGroupResult[] = []
      let first = true
      for (const opp of this.liveVersions(id)) {
        const label = labelOf(this.store.requireChannel(opp.channelId))
        const skip = (reason: string): void => {
          results.push({ opportunityId: opp.id, channelLabel: label, status: 'skipped', reason })
        }
        const mark = pressed.get(opp.id)
        if (FINISHED.includes(opp.state)) skip('It was sent already.')
        else if (opp.scheduledAt && opp.scheduledAt > this.store.now()) skip(`It is scheduled for ${opp.scheduledAt}: it goes out then, or press Send on it.`)
        else if (!mark) skip('It was not approved when you pressed Send all.')
        else {
          // An approval is of one exact draft and ends with any edit, deferral or withdrawal: the same approval still active is the same post.
          const draft = this.core.repos.latestDraft(opp.id)
          const approval = draft ? this.core.repos.activeApproval(draft.id) : null
          if (approval?.id !== mark) {
            skip('It changed after you pressed Send all, so it was not sent.')
            continue
          }
          if (!first) await (this.options.sleep ?? realSleep)(this.options.gapMs ?? GROUP_SEND_GAP_MS)
          first = false
          try {
            const action = await this.sending.send(opp.id)
            if (action.state === 'confirmed') results.push({ opportunityId: opp.id, channelLabel: label, status: 'done', reason: 'Published.' })
            else if (action.state === 'unknown') results.push({ opportunityId: opp.id, channelLabel: label, status: 'failed', reason: 'The result is unknown: check the page, then say whether it was published.' })
            else results.push({ opportunityId: opp.id, channelLabel: label, status: 'failed', reason: action.error ?? 'It was not published.' })
          } catch (error) {
            skip(error instanceof SendBlockedError ? error.message : errorMessage(error))
          }
        }
      }
      return { card: this.get(id), results }
    } finally {
      this.busy.delete(id)
    }
  }

  /** Deletes the versions that were not sent. A version that was sent stays, as an ordinary post. */
  remove(id: Id): PostGroupCard {
    this.requireGroup(id)
    for (const opp of this.liveVersions(id)) {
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

  private requireGroup(id: Id): StoredGroup {
    const row = this.core.db.prepare('SELECT id, product_id, master_json, created_at FROM post_groups WHERE id = ?').get(id) as
      | { id: string; product_id: string; master_json: string; created_at: string }
      | undefined
    if (!row) throw new ApiError('not_found', 'This post for several channels does not exist.')
    const { provenance, ...master } = JSON.parse(row.master_json) as PostMaster & { provenance?: Provenance }
    return { id: row.id, productId: row.product_id, master, createdAt: row.created_at, provenance: provenance ?? OWN_WORDS }
  }

  private insertGroup(productId: Id, master: PostMaster, provenance: Provenance): StoredGroup {
    const id = newId()
    const createdAt = this.store.now()
    this.core.db.prepare('INSERT INTO post_groups (id, product_id, master_json, created_at) VALUES (?, ?, ?, ?)').run(id, productId, toJson({ ...master, provenance }), createdAt)
    return { id, productId, master, createdAt, provenance }
  }

  /** The site's address that ends a new post on this channel (DEC-044), or null: what the first draft of a version was given besides the master. */
  private siteLinkOf(productId: Id, channel: Channel): string | null {
    return siteLinkFor(channel.platform, this.core.repos.product(productId), channel.target)
  }

  /**
   * The link every version shares. The site's address the application wrote for one channel is not shared: each version is given its own channel's
   * (`siteLinkOf`, when its first draft is written), or a visit from Threads would be counted as one from the channel the post was written for.
   * `from`: the channel of the post the group is made from; its own site address, tagged or not (Instagram's is not), is that channel's only.
   */
  private masterLink(productId: Id, link: string | null, from?: Channel): string | null {
    if (link === null) return null
    if (from && link === this.siteLinkOf(productId, from)) return null
    return this.taggedSiteLinks(productId).has(link) ? null : link
  }

  /**
   * Every site address with a channel's tags the application writes for this product: each channel's own (its target), and the one the post form wrote
   * before 0.129.1 (its display name). A link the owner wrote is never among them, even one to the site with tags of their own (`?utm_campaign=spring`).
   */
  private taggedSiteLinks(productId: Id): Set<string> {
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
  private appSiteLinks(tagged: ReadonlySet<string>, productId: Id, channel: Channel): ReadonlySet<string> {
    const own = this.siteLinkOf(productId, channel)
    return own === null || tagged.has(own) ? tagged : new Set([...tagged, own])
  }

  /** A version is an ordinary standalone post of one channel, written from the master and standing on the same facts. */
  private addVersion(group: StoredGroup, channel: Channel, topicTag: string | null = null): void {
    const opp = this.store.createStandalone(channel, 'draft', 'Written by you, for several channels', group.id)
    // A group's master holds no choice of a Reel: that is chosen on the version of a channel that takes one.
    this.store.insertDraft(opp.id, topicTag && hasTopicField(channel.platform) ? { ...group.master, topicTag } : group.master, group.provenance)
  }

  /** The versions in the order they were made (the order the owner chose the channels in). */
  private liveVersions(groupId: Id): Opportunity[] {
    const rows = this.core.db.prepare("SELECT id FROM opportunities WHERE group_id = ? AND state <> 'cancelled' ORDER BY rowid").all(groupId) as { id: string }[]
    return rows.map((r) => this.store.requireOpportunity(r.id))
  }

  /** The channels for a group: of this product, each once, each able to publish (what is only held for now is shown, not refused). */
  private channelsOf(productId: Id, channelIds: Id[], atLeast: number): Channel[] {
    const unique = [...new Set(channelIds)]
    if (unique.length < atLeast) throw new ApiError('invalid_input', atLeast > 1 ? 'Choose two or more channels for one post.' : 'Choose the channels the post should also go to.')
    return unique.map((channelId) => {
      const channel = this.store.requireChannel(channelId)
      if (channel.productId !== productId) throw new ApiError('invalid_input', 'A post for several channels stays within one product.')
      const publish = channel.capabilities.find((c) => c.key === 'publish_post')
      if (publish && NOT_PUBLISHABLE.includes(publish.status)) throw new ApiError('channel_cannot_publish', `${labelOf(channel)} cannot publish posts (${publish.status}).`)
      return channel
    })
  }

  /**
   * What the platform will refuse about this post as it is: for a post written in the editor, what the approval refuses (limits, pictures, the
   * ways to carry them); for an older one the approval checks nothing, but a text longer than the platform takes is still said.
   */
  private fitProblems(platform: string, content: PostContent, ways: SendWays): string[] {
    if (judgedForFit(content)) return sendFitProblems(this.core, content, platform, ways)
    const rendered = renderForPlatform(content, platform)
    const limit = formOf(platform).textLimit
    return limit !== null && rendered.text.length > limit ? [`the text is longer than ${platformLabel(platform)} takes (${rendered.text.length} of ${limit} characters).`] : []
  }

  private availabilityProblem(channel: Channel, accountStatus: string): string | null {
    if (channel.status === 'paused') return 'The channel is paused.'
    if (channel.status === 'setup') return 'The channel is not set up yet.'
    if (accountStatus !== 'ready') return 'The account is not signed in.'
    const publish = channel.capabilities.find((c) => c.key === 'publish_post')
    if (publish && BLOCKS_A_SEND.includes(publish.status)) return `Posting is ${publish.status} here${publish.detail ? `: ${publish.detail}` : ''}.`
    return null
  }

  private fitReason(platform: string, text: string, content: PostContent): string {
    const form = formOf(platform)
    const label = platformLabel(platform)
    const { pictures, videos } = kindsOf(content.attachments)
    if (form.videos === 'required') return `${label} needs a video, and this post has ${videos === 1 ? 'one' : videos === 0 ? 'none' : videos}.`
    // A carousel that fits is told as the platform shows it (a swipe, or photos laid out together): the same line the form and the preview say.
    if (content.postType === 'quick' && pictures > 1 && videos === 0) return carouselRule(platform, pictures).line
    if (form.pictures === 'required') return videos > 0 && form.videos !== 'none' ? `${label} takes it with its video.` : `${label} needs a picture, and this post has ${pictures === 1 ? 'one' : pictures}.`
    if (form.textLimit !== null && form.textLimit <= WISH_LIMIT_MAX) return `${text.length} of ${form.textLimit} characters.`
    return `${label} takes it as written.`
  }
}
