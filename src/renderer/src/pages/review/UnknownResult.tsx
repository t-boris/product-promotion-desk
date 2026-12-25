import type { ReactNode } from 'react'
import type { OpportunityCard } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Button } from '../../ui'
import { isHttpUrl } from './labels'
import { ResolveUnknown } from './ResolveUnknown'
import type { ReviewActions } from './useReviewActions'

/** The page an item was, or would be, sent to: opened so the owner can look at it themselves. */
export interface SentPage {
  canOpen: boolean
  open: () => void
  busy: boolean
  error: string | null
}

const destinationOf = (card: OpportunityCard): string | null => card.lastAction?.destination ?? card.approval?.destination ?? card.discussion?.url ?? null

export function useSentPage(card: OpportunityCard): SentPage {
  const destination = destinationOf(card)
  const [open, opening] = useAction(async () => {
    if (destination) await call('accounts.openAddress', { url: destination, channelId: card.opportunity.channelId })
  })
  return { canOpen: isHttpUrl(destination), open: () => void open(), busy: opening.busy, error: opening.error }
}

interface Props {
  card: OpportunityCard
  actions: ReviewActions
  page: SentPage
}

const itemWord = (card: OpportunityCard): string => (card.opportunity.kind === 'standalone' ? 'post' : 'reply')

function OpenPage({ page, busy }: { page: SentPage; busy: boolean }) {
  if (!page.canOpen) return null
  return (
    <Button variant="secondary" onClick={page.open} disabled={busy || page.busy} data-testid="reconcile-open-page">
      Open page
    </Button>
  )
}

/** The result of a send is not known: nothing is offered but finding it out. `check` is the main button, which the screen may name and fill. */
export function UnknownResult({ card, actions, page, check }: Props & { check: ReactNode }) {
  return (
    <div className="review-unknown">
      <div className="review-actions">
        <span className="muted small review-actions-note">
          Looks for the {itemWord(card)} on the platform. It is never sent a second time before the result is known.
          {page.error ? ` ${page.error}` : ''}
        </span>
        <div className="review-actions-main">
          <OpenPage page={page} busy={actions.busy} />
          {check}
        </div>
      </div>
      <ResolveUnknown id={card.opportunity.id} actions={actions} />
    </div>
  )
}

/** Whether the item came back to draft because a check did not find it on the platform: it may be there all the same. */
export function wasNotFound(card: OpportunityCard): boolean {
  if (card.opportunity.state === 'confirmed' || card.lastAction?.state !== 'failed') return false
  return Boolean(card.lastAction.error?.startsWith('not found on the platform after 10 minutes'))
}

/** Above the usual buttons of an item an earlier check did not find: a way to look again, or to say it is published, instead of sending it twice. */
export function NotFoundEarlier({ card, actions, page }: Props) {
  const id = card.opportunity.id
  return (
    <div className="review-unknown" data-testid="recover-not-found">
      <div className="review-actions">
        <span className="muted small review-actions-note">
          An earlier check did not spot this {itemWord(card)} and returned it to draft. If it is already live on the platform, check it again or mark it published instead of sending a duplicate.
          {page.error ? ` ${page.error}` : ''}
        </span>
        <div className="review-actions-main">
          <OpenPage page={page} busy={actions.busy} />
          <Button variant="secondary" onClick={() => void actions.reconcile(id)} disabled={actions.busy} data-testid="reconcile">
            Check the platform
          </Button>
        </div>
      </div>
      <ResolveUnknown id={id} actions={actions} onlyPublished />
    </div>
  )
}
