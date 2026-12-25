import type { ReactNode } from 'react'
import { isTakenDown } from '../../../../shared/standing'
import type { OpportunityCard } from '../../../../shared/types'
import { channelHref } from '../../route'
import { Badge, Button, ErrorNote } from '../../ui'
import { ActionSummary } from './ActionSummary'
import { AlsoPostPanel } from './AlsoPostPanel'
import { DraftEditor } from './DraftEditor'
import { ReviewButtons } from './ReviewButtons'
import { ScheduleControl } from './ScheduleControl'
import { ThreadView } from './ThreadView'
import { CATEGORY_LABEL, DECISION_LABEL, KIND_LABEL, STATE_LABEL, STATE_TONE } from './labels'
import { QuickComposer } from './quick/QuickComposer'
import { QUICK_SLOTS } from './quick/quick-slots'
import { removalWords } from './removal-words'
import { PostSuggestion } from '../studio/SuggestionLine'
import type { ReviewItem } from './useReviewItem'
import './review.css'

/** Where the item is and what it is: its state and kind, the product (where products are mixed), the channel and the account it speaks as. */
export function ReviewIdentity({ card, productName, tags }: { card: OpportunityCard; productName?: string; /** Tags after the kind of the item (a version of a group says "Edited by you"). */ tags?: ReactNode }) {
  const opp = card.opportunity
  return (
    <div className="review-id">
      {isTakenDown(opp.state, card.lastAction) ? (
        <Badge tone="bad">Removed</Badge>
      ) : (
        <Badge tone={STATE_TONE[opp.state]}>{opp.state === 'cancelled' && opp.kind === 'standalone' ? removalWords('standalone').list : STATE_LABEL[opp.state]}</Badge>
      )}
      <Badge>{KIND_LABEL[opp.kind]}</Badge>
      {opp.category && <Badge>{CATEGORY_LABEL[opp.category]}</Badge>}
      {opp.decision && opp.decision !== 'reply' && <Badge tone="warn">{DECISION_LABEL[opp.decision]}</Badge>}
      {tags}
      {productName && (
        <span className="review-product" data-testid="card-product">
          {productName}
        </span>
      )}
      <strong data-testid="card-channel">{card.channelTarget}</strong>
      <span className="review-account">as {card.accountLabel}</span>
    </div>
  )
}

/** Why the item is in its state, and what the owner can do about it. */
function ItemState({ item }: { item: ReviewItem }) {
  const { reason } = item.card.opportunity
  if (!reason && !item.hint) return null
  return (
    <div className="review-state">
      {reason && (
        <div data-testid="state-reason">
          <strong>{reason}</strong>
        </div>
      )}
      {item.hint && (
        <div className="muted small" data-testid={item.conflict ? 'login-conflict-hint' : 'state-hint'}>
          {item.hint}
        </div>
      )}
    </div>
  )
}

/** The draft in its editor. The layout follows the type of the draft, never an empty title: a quick post is edited in the composer, everything else in the editor. */
function ItemDraft({ item }: { item: ReviewItem }) {
  const { card, standalone, locked } = item
  const opp = card.opportunity
  const author = { name: card.accountLabel, target: card.channelTarget }
  const disabled = locked || item.working
  if (item.quick) {
    return (
      <QuickComposer {...QUICK_SLOTS} productId={opp.productId} channelId={opp.channelId} form={item.quick.form} onChange={item.quick.setForm} platforms={[card.channelPlatform]} author={author} disabled={disabled} draft={card.draft} />
    )
  }
  return (
    <DraftEditor
      form={item.form}
      onChange={item.setForm}
      withTitle={standalone}
      disabled={disabled}
      draft={card.draft}
      ai={locked ? undefined : { opportunityId: opp.id }}
      replyOn={standalone ? undefined : opp.channelId}
      post={standalone ? { productId: opp.productId, platform: card.channelPlatform, waysOf: opp.channelId, channelId: opp.channelId, author } : undefined}
    />
  )
}

/** When the post goes out, and the way to change it. */
function ItemSchedule({ item }: { item: ReviewItem }) {
  const { card, actions, working } = item
  const opp = card.opportunity
  return <ScheduleControl opportunity={opp} slots={card.channelPostingSlots} channelHref={channelHref(opp.channelId, 'settings')} busy={working} onSchedule={(at) => void actions.schedule(opp.id, at)} onEnqueue={() => void actions.enqueue(opp.id)} />
}

/**
 * The content of an item that needs a decision: why it is in its state, the conversation, the draft in its editor, a schedule for a
 * post, what was approved or sent, and the "Also post to…" panel. Everything the owner needs to decide, without the buttons: they
 * are `ReviewActionRow`, which a card puts right below and the Inbox pins to the bottom of its detail.
 */
export function ReviewBody({ item, notes }: { item: ReviewItem; /** What the owner should read with the draft before deciding, under it (how a version goes out, what the platform will refuse). */ notes?: ReactNode }) {
  const { card } = item
  const opp = card.opportunity
  const { standalone } = item
  return (
    <>
      <ItemState item={item} />
      {!standalone && <ThreadView card={card} />}
      {standalone && opp.destination && (
        <div className="muted small">
          Will be posted to <code>{opp.destination}</code>
        </div>
      )}

      <ItemDraft item={item} />
      {/* A post the AI wrote from an idea of the Studio says which picture or video it suggested with it. */}
      {standalone && <PostSuggestion opportunityId={opp.id} />}
      {!item.locked && (opp.findingId === null || opp.scheduledAt !== null) && <ItemSchedule item={item} />}

      {notes}
      <ActionSummary card={card} />
      <ErrorNote error={item.error} />
      {item.alsoPost && item.alsoOpen && <AlsoPostPanel card={card} onClose={() => item.setAlsoOpen(false)} />}
    </>
  )
}

/** The buttons of an item, by its state (`ReviewButtons`), with "Also post to…" first in the row where the item allows it. */
export function ReviewActionRow({ item, primaryAction = false, primaryTestId }: { item: ReviewItem; /** This item owns the screen's one filled button. */ primaryAction?: boolean; /** Replaces the test id of the main button (the Inbox names its one filled button). */ primaryTestId?: string }) {
  const { card, actions, dirty, input, working } = item
  return (
    <ReviewButtons
      card={card}
      actions={actions}
      dirty={dirty}
      input={input}
      blocked={item.blocked}
      approveBlocked={item.approveBlocked}
      primaryAction={primaryAction}
      primaryTestId={primaryTestId}
      extra={
        item.alsoPost ? (
          <>
            {dirty && (
              <span className="muted small" data-testid="also-post-reason">
                Save your changes first.
              </span>
            )}
            <Button onClick={() => item.setAlsoOpen(true)} disabled={working || dirty || item.alsoOpen} data-testid="also-post-to">
              Also post to…
            </Button>
          </>
        ) : undefined
      }
    />
  )
}
