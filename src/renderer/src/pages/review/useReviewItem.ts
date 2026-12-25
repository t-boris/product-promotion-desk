import { useState, type Dispatch, type SetStateAction } from 'react'
import type { DraftInput } from '../../../../shared/api'
import { flairApproveReason } from '../../../../shared/flair'
import type { Id, OpportunityCard, OpportunityState } from '../../../../shared/types'
import { useQuery } from '../../hooks'
import { useDraftForm, type DraftForm } from './DraftEditor'
import { useQuickDraft, type QuickEdit } from './quick/use-quick-draft'
import { useSendWays } from './send-ways'
import { LOCKED_STATES, LOGIN_CONFLICT_HINT, isLoginConflict, stateHintFor } from './labels'
import { alsoPostAllowed } from './post-group'
import { useReviewActions, type ReviewActions } from './useReviewActions'

export interface ReviewItem {
  card: OpportunityCard
  standalone: boolean
  form: DraftForm
  setForm: Dispatch<SetStateAction<DraftForm>>
  /**
   * The composer's form when the draft is a quick post (a caption and one picture, REQ-002), else null. Its type decides the layout, never the title:
   * a quick post is edited in the composer, an article in the editor. `dirty` and `input` below are the quick post's then.
   */
  quick: QuickEdit | null
  /** The editor holds changes that are not saved. */
  dirty: boolean
  /** The form as it stands; approving saves it first so the approval covers exactly what is on screen. */
  input: DraftInput
  /** Why the item cannot be saved or approved as it stands, when the form itself says so (a quick post); null otherwise. */
  blocked: string | null
  /** Why the post cannot be approved yet (the community requires a flair and the post has none); saving is not stopped. Null otherwise. */
  approveBlocked: string | null
  /** The owner's actions, for the buttons: busy while the group (`frozen`) works on the item too. */
  actions: ReviewActions
  /** The owner's actions as they are, for what the item itself says about a failure. */
  error: string | null
  /** The item, or its group, is working: the editor and the buttons are off. */
  working: boolean
  /** The content is out, in flight, being prepared or cancelled: it can no longer be edited. */
  locked: boolean
  alsoPost: boolean
  alsoOpen: boolean
  setAlsoOpen: (open: boolean) => void
  conflict: boolean
  /** What the state means and what to do next, or the reason a held item is held. */
  hint: string | undefined
}

/** The content is out, in flight, being prepared or cancelled. */
const isLocked = (state: OpportunityState): boolean => LOCKED_STATES.includes(state) || state === 'analyzing' || state === 'cancelled'

/** The two forms a draft can be edited in: the editor's (`classic`), and the composer's when the draft is a quick post (`quick`, else null). */
function useDraftForms(card: OpportunityCard, standalone: boolean) {
  const { channelId, productId } = card.opportunity
  const classic = useDraftForm(card.draft, standalone)
  // A quick post is edited in the composer: its form replaces the editor's, and saving it draws a new card first when the card changed.
  const quickPost = standalone && card.draft?.postType === 'quick'
  // Whether the post's channel publishes a Reel (a Facebook Page through its API): the composer offers the choice for its video only then.
  const ways = useSendWays(quickPost ? channelId : null)
  const quick = useQuickDraft(card.draft, productId, quickPost, ways === undefined ? null : ways.reels === true)
  // What the buttons work on: the composer's form of a quick post, else the editor's, which has nothing to draw first and nothing that stops it.
  const shown = quick ?? { dirty: classic.dirty, input: classic.input, settle: undefined, reason: null }
  return { classic, quick, shown }
}

/** Why the community of a post stops its approval: it requires a flair and the post has none. Asked only for an article of the owner's own (the platform answers at once when it has no such form). */
function useFlairReason(channelId: Id, flair: string | null, asked: boolean): string | null {
  const community = useQuery('channels.postForm', { channelId }, [], { skip: !asked })
  return asked ? flairApproveReason(community.data, flair) : null
}

/**
 * Everything a review item holds besides its looks: the draft form, the owner's actions, the "Also post to…" panel and what the state
 * says. A review card (Feed, Posts) and the Inbox's detail both read it, so the two cannot decide differently what the buttons offer or
 * when the editor is off. `onDone` is called after any successful action with the card that came back.
 */
export function useReviewItem(card: OpportunityCard, options: { frozen?: boolean; alsoPostTo?: boolean; onDone?: (card: OpportunityCard) => void } = {}): ReviewItem {
  const { frozen = false, alsoPostTo = false, onDone } = options
  const opp = card.opportunity
  const standalone = opp.kind === 'standalone'
  const { classic, quick, shown } = useDraftForms(card, standalone)
  const { form, setForm } = classic
  const actions = useReviewActions(onDone, shown.settle)
  // While the group works on this item nothing here is offered; the card shows the work as busy.
  const working = frozen || actions.busy
  const buttons = working === actions.busy ? actions : { ...actions, busy: true }
  const [alsoOpen, setAlsoOpen] = useState(false)
  const conflict = isLoginConflict(opp.reason)
  const approveBlocked = useFlairReason(opp.channelId, form.flair, standalone && quick === null)
  return {
    card,
    standalone,
    form,
    setForm,
    quick,
    dirty: shown.dirty,
    input: shown.input,
    blocked: shown.reason,
    approveBlocked,
    actions: buttons,
    error: actions.error,
    working,
    locked: isLocked(opp.state),
    alsoPost: alsoPostTo && alsoPostAllowed(card),
    alsoOpen,
    setAlsoOpen,
    conflict,
    // A held item must not be told to "prepare a draft" when that is exactly what is refused.
    hint: conflict ? LOGIN_CONFLICT_HINT : stateHintFor(opp)
  }
}
