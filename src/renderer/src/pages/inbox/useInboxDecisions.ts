import { useEffect, useRef, useState, type RefObject } from 'react'
import type { AttentionItem, Id, OpportunityCard, Product } from '../../../../shared/types'
import { displayOrder, effectiveSelection, groupOf, inboxSections, needsDecision, newestFirst, rememberSeen, selectionAfterAction, selectionAfterDismiss, waitingElsewhere, type InboxSection, type Seen } from './inbox-groups'
import { useInboxCards } from './useInboxCards'

/** The list as a render has it. */
export interface InboxListing {
  order: Id[]
  selectedId: Id | null
  waiting: ReadonlySet<Id>
}

export interface InboxDecisions extends InboxListing {
  sections: InboxSection[]
  cards: ReadonlyMap<Id, OpportunityCard>
  /** The card of the selected row. */
  selected: OpportunityCard | undefined
  /** What waits in the other products, counted for each. */
  elsewhere: { productId: Id; count: number }[]
  error: string | null
  /** The cards of the items were answered for once. */
  cardsLoaded: boolean
  /** Something waits and its cards were not answered for yet. */
  loading: boolean
  /** The list as the latest render has it, for the handlers that outlive a render: the keys, and the end of an action that takes a while. */
  latest: RefObject<InboxListing>
  select: (id: Id) => void
  onDone: (card: OpportunityCard) => void
  dismiss: (id: Id) => void
}

/** What waits now, in the group it belongs to by the card as it is now; a card that has not loaded is not listed yet. */
function waitingRows(ids: readonly Id[], cards: ReadonlyMap<Id, OpportunityCard>): Seen[] {
  return ids.flatMap((id) => {
    const card = cards.get(id)
    return card && needsDecision(card.opportunity.state) ? [{ id, group: groupOf(card) }] : []
  })
}

/** The items of the Decide segment for the current product: which are listed, which one is selected, and what happens to the list when one is dealt with or dismissed. */
export function useInboxDecisions(items: readonly AttentionItem[], product: Product | null): InboxDecisions {
  const [chosenRow, setChosenRow] = useState<Id | null>(null)
  // Everything that appeared stays until dismissed, in the order and the group it first appeared in.
  const [seen, setSeen] = useState<Seen[]>([])

  const waitingIds = newestFirst(items.filter((item) => item.refType === 'opportunity'))
  const { cards, error, loaded: cardsLoaded } = useInboxCards([...new Set([...seen.map((row) => row.id), ...waitingIds])])

  const remembered = rememberSeen(seen, waitingRows(waitingIds, cards))
  useEffect(() => {
    if (remembered.length !== seen.length) setSeen(remembered)
  }, [remembered.length, seen.length])

  // This product's rows. An item of another product is not this screen's; the line below the list says it waits.
  const rows = product ? remembered.filter((row) => cards.get(row.id)?.opportunity.productId === product.id) : []
  const sections = inboxSections(rows)
  const order = displayOrder(sections)
  const selectedId = effectiveSelection(order, chosenRow)
  const selected = selectedId ? cards.get(selectedId) : undefined
  const waiting = new Set(order.filter((id) => needsDecision(cards.get(id)?.opportunity.state ?? 'cancelled')))
  const elsewhere = product ? waitingElsewhere([...cards.values()].filter((card) => needsDecision(card.opportunity.state)), product.id) : []

  const latest = useRef<InboxListing>({ order, selectedId, waiting })
  latest.current = { order, selectedId, waiting }

  const onDone = (card: OpportunityCard): void => {
    // The item is dealt with: the next one that waits is shown. An approved item that is still to be sent stays.
    if (!needsDecision(card.opportunity.state)) setChosenRow(selectionAfterAction(latest.current.order, card.opportunity.id, latest.current.waiting))
  }
  const dismiss = (id: Id): void => {
    setChosenRow(selectionAfterDismiss(latest.current.order, id))
    setSeen((previous) => previous.filter((row) => row.id !== id))
  }

  return { sections, order, selectedId, waiting, cards, selected, elsewhere, error, cardsLoaded, loading: waitingIds.length > 0 && !cardsLoaded, latest, select: setChosenRow, onDone, dismiss }
}
