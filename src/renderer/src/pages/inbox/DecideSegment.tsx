import type { ReactNode } from 'react'
import type { Id, Product } from '../../../../shared/types'
import { FEED_HREF } from '../../route'
import { EmptyState } from '../../ui'
import { productLabels } from '../products/product-labels'
import { InboxDetail } from './InboxDetail'
import { InboxList } from './InboxList'
import type { InboxDecisions } from './useInboxDecisions'

const NOTHING = 'New comments, drafts to approve and connection problems appear here.'

/** What waits in the other products, each a way to go there. */
function WaitingElsewhere({ elsewhere, products, onOpenProduct }: { elsewhere: InboxDecisions['elsewhere']; products: Product[]; onOpenProduct: (id: Id) => void }) {
  const names = productLabels(products)
  return (
    <p className="inbox-elsewhere" data-testid="inbox-elsewhere">
      Waiting in other products:{' '}
      {elsewhere.map((entry, at) => (
        <span key={entry.productId}>
          {at > 0 && ', '}
          <button type="button" className="link-btn" onClick={() => onOpenProduct(entry.productId)} data-testid={`inbox-elsewhere-${entry.productId}`}>
            {names.get(entry.productId) ?? 'Another product'} ({entry.count})
          </button>
        </span>
      ))}
    </p>
  )
}

/** The Inbox of a product that is launched and has nothing to decide. */
export function NothingToDecide() {
  return (
    <div className="gs" data-testid="attention-empty">
      <EmptyState
        fill
        art="inbox"
        title="Nothing needs you right now"
        action={
          <a className="btn" href={FEED_HREF} data-testid="attention-next-opportunities">
            Open Feed
          </a>
        }
      >
        {NOTHING}
      </EmptyState>
    </div>
  )
}

/** The Decide segment: the list with the selected item in full beside it, or `empty` when nothing is listed. */
export function DecideSegment({ decisions, products, onOpenProduct, empty }: { decisions: InboxDecisions; products: Product[]; onOpenProduct: (id: Id) => void; empty: ReactNode }) {
  const { sections, order, cards, waiting, selectedId, selected, elsewhere, select, onDone, dismiss } = decisions
  return (
    <>
      {elsewhere.length > 0 && <WaitingElsewhere elsewhere={elsewhere} products={products} onOpenProduct={onOpenProduct} />}
      {order.length > 0 ? (
        <div className="inbox-split">
          <InboxList sections={sections} cards={cards} waiting={waiting} selectedId={selectedId} onSelect={select} />
          <div className="inbox-detail-pane">
            {selected && <InboxDetail key={selected.opportunity.id} card={selected} onDone={onDone} onDismiss={() => dismiss(selected.opportunity.id)} />}
          </div>
        </div>
      ) : (
        empty
      )}
    </>
  )
}
