// The AI rewrites the master of a group for each version's platform (DEC-032): which versions it may touch, what it is asked, and what is stored.

import { ApiError } from '../../shared/api'
import { characterCount, formOf, platformLabel } from '../../shared/post-format'
import type { Channel, Draft, Id, Opportunity, PostGroupResult } from '../../shared/types'
import type { Core } from '../core'
import type { DraftHelp } from './draft-help'
import { fitProblems, WISH_LIMIT_MAX } from './post-group-fit'
import { editedByHand, type GroupLinks } from './post-group-links'
import type { StoredGroup } from './post-group-records'
import { done, failed, labelOf, resultOf, skipped, type VersionResult } from './post-group-results'
import type { ReviewFlow } from './review'
import { sendWays } from './send-ways'
import { SEND_LOCKED_STATES, type FlowStore } from './store'
import { errorMessage } from './util'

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

/** What the owner asked for: `picked`, they named the versions; `force`, the AI may replace what they changed by hand. */
export interface AdaptWish {
  picked: boolean
  force: boolean
}

export class GroupAdapter {
  constructor(
    private readonly core: Core,
    private readonly store: FlowStore,
    private readonly links: GroupLinks,
    private readonly review: Pick<ReviewFlow, 'saveDraft'>,
    private readonly help: Pick<DraftHelp, 'refine'>
  ) {}

  async adapt(group: StoredGroup, versions: Opportunity[], wish: AdaptWish): Promise<PostGroupResult[]> {
    const results: PostGroupResult[] = []
    const tagged = this.links.tagged(group.productId)
    for (const opp of versions) {
      const channel = this.store.requireChannel(opp.channelId)
      const label = labelOf(channel)
      const draft = this.core.repos.latestDraft(opp.id)
      if (!draft) {
        results.push(resultOf(opp, label, skipped('It has no text yet.')))
        continue
      }
      const edited = editedByHand(draft, group.master, this.links.writtenByApp(tagged, group.productId, channel))
      const left = this.whyLeftAlone(group, opp, draft, { ...wish, edited })
      results.push(resultOf(opp, label, left === null ? await this.rewrite(group, opp, channel, draft, wish.force) : skipped(left)))
    }
    return results
  }

  /** What the owner has a claim on is left alone unless they named the version; null when the AI may rewrite it. */
  private whyLeftAlone(group: StoredGroup, opp: Opportunity, draft: Draft, { picked, force, edited }: AdaptWish & { edited: boolean }): string | null {
    if (SEND_LOCKED_STATES.includes(opp.state)) return 'It was sent already.'
    if (group.master.text.trim() === '') return 'The post has no words to adapt (only a picture or a link).'
    if (edited && !force) return 'You changed it by hand, so it was left as it is. Start over to let the AI adapt it again.'
    if (picked) return null
    if (opp.state === 'deferred') return 'You put it off, so it was left as it is. Choose it to adapt it.'
    if (this.core.repos.activeApproval(draft.id)) return 'You approved it, so it was left as it is. Choose it to adapt it again (that cancels its approval).'
    return null
  }

  private async rewrite(group: StoredGroup, opp: Opportunity, channel: Channel, draft: Draft, force: boolean): Promise<VersionResult> {
    // The link the version keeps: the shared one, else its own channel's site address, unless the owner took the address out (it stays out, DEC-044);
    // "Start over" replaces the owner's changes, so the version has its own address again.
    const link = group.master.link ?? (draft.link === null && !force ? null : this.links.ofChannel(group.productId, channel))
    try {
      const text = await this.askForText(group, opp.id, adaptInstruction(channel.platform, link))
      // Only if the version is still the draft that was adapted: a hand edit made while the AI wrote is not replaced.
      // The version stands on the master, with the site's address its first draft was given (DEC-044), so the rewrite does not lose it.
      await this.review.saveDraft(opp.id, { ...group.master, text, link }, { author: 'ai', expectDraftId: draft.id })
      const saved = this.core.repos.latestDraft(opp.id)
      const problems = saved ? fitProblems(this.core, channel.platform, saved, sendWays(this.core, undefined, channel)) : []
      return done(problems.length > 0 ? `Adapted, but ${problems[0]}` : 'Adapted. Read it, then approve.')
    } catch (error) {
      if (error instanceof ApiError && error.code === 'conflict') return skipped('You changed it while the AI was writing, so the AI\'s text was dropped.')
      return failed(errorMessage(error))
    }
  }

  private async askForText(group: StoredGroup, opportunityId: Id, instruction: string): Promise<string> {
    const written = await this.help.refine({
      field: 'text',
      opportunityId,
      form: { title: group.master.title ?? '', text: group.master.text },
      instruction
    })
    const text = (written.text ?? '').trim()
    if (!text) throw new ApiError('suggest_failed', 'The AI gave back no text.')
    return text
  }
}
