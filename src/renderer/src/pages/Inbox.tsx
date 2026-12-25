import { useState } from 'react'
import type { InboxEvent } from '../../../shared/outreach'
import type { AttentionItem, Id, Product } from '../../../shared/types'
import { useCurrentProduct } from '../product-context'
import { ErrorNote, Loading, OpenFormsScope, Page, SegmentedControl } from '../ui'
import { CompaniesList } from './inbox/CompaniesList'
import { DecideSegment, NothingToDecide } from './inbox/DecideSegment'
import { FixList } from './inbox/FixList'
import { GettingStarted } from './inbox/GettingStarted'
import { fixItemsFor } from './inbox/inbox-groups'
import { useInboxData, type InboxData } from './inbox/useInboxData'
import { useInboxDecisions, type InboxDecisions } from './inbox/useInboxDecisions'
import { useInboxKeys } from './inbox/useInboxKeys'
import './inbox/inbox.css'

type Segment = 'decide' | 'fix' | 'companies'

/**
 * Everything that waits for the owner, for the current product (DEC-037), in two segments. Decide: the replies, posts, questions of the
 * AI and results to confirm, as a list with the selected item in full beside it and its buttons pinned under it. Fix: the connection and
 * account problems, each with the link that fixes it. The screen's one filled button is the action bar's.
 */
export function InboxPage() {
  return (
    // One scope for the page: "Also post to…" opened on an item owns the filled button while it is open.
    <OpenFormsScope>
      <InboxScreen />
    </OpenFormsScope>
  )
}

/** The segment the Inbox opens on. With nothing to decide and something to fix, the problem is not left behind a tab that looks empty. */
function openingSegment(decisions: InboxDecisions, problems: readonly AttentionItem[]): Segment {
  return decisions.order.length === 0 && decisions.cardsLoaded && problems.length > 0 ? 'fix' : 'decide'
}

const subtitleFor = (product: Product | null): string =>
  product ? `${product.name} · Comments, drafts, questions and connection problems that need you` : 'Comments, drafts, questions and connection problems that need you'

function InboxScreen() {
  const { current, products, loading: productsLoading, error: productsError, setCurrent } = useCurrentProduct()
  const data = useInboxData(current)
  const [chosenSegment, setSegment] = useState<Segment | null>(null)
  const decisions = useInboxDecisions(data.items, current)
  const problems = fixItemsFor(data.items, current?.id ?? '', data)
  const segment = chosenSegment ?? openingSegment(decisions, problems)
  useInboxKeys(segment === 'decide', decisions)

  const loading = productsLoading || data.loading || decisions.loading
  return (
    <Page
      title="Inbox"
      subtitle={subtitleFor(current)}
      fill
      actions={<SegmentChoice value={segment} onChange={setSegment} decisions={decisions} problems={problems.length} letters={data.letters.data} />}
    >
      <ErrorNote error={productsError ?? data.error ?? decisions.error} />
      {loading ? <Loading what="Loading" /> : <SegmentBody segment={segment} product={current} products={products} onOpenProduct={setCurrent} data={data} decisions={decisions} problems={problems} />}
    </Page>
  )
}

/** The segment that is shown. */
function SegmentBody({ segment, product, products, onOpenProduct, data, decisions, problems }: {
  segment: Segment; product: Product | null; products: Product[]; onOpenProduct: (id: Id) => void; data: InboxData; decisions: InboxDecisions; problems: AttentionItem[]
}) {
  switch (segment) {
    case 'decide':
      return <DecideSegment decisions={decisions} products={products} onOpenProduct={onOpenProduct} empty={<EmptyInbox product={product} products={products} data={data} />} />
    case 'companies':
      return product && <CompaniesSegment productId={product.id} letters={data.letters} />
    case 'fix':
      return (
        <div className="inbox-scroll">
          <FixList items={problems} channels={data.channels} products={products} />
        </div>
      )
  }
}

/** The segments, each with how much is in it. */
function SegmentChoice({ value, onChange, decisions, problems, letters }: { value: Segment; onChange: (segment: Segment) => void; decisions: InboxDecisions; problems: number; letters: InboxEvent[] | undefined }) {
  const came = letters?.length ?? 0
  return (
    <SegmentedControl
      label="Inbox"
      name="inbox-segment"
      testIdPrefix="inbox-segment-"
      value={value}
      onChange={onChange}
      options={[
        { value: 'decide', label: decisions.order.length > 0 ? `Decide (${decisions.waiting.size})` : 'Decide' },
        { value: 'fix', label: problems > 0 ? `Fix (${problems})` : 'Fix' },
        // Shown when something came, so the Inbox of a product without letters to companies stays as it was.
        ...(came > 0 || value === 'companies' ? [{ value: 'companies' as const, label: came > 0 ? `Companies (${came})` : 'Companies' }] : [])
      ]}
    />
  )
}

function CompaniesSegment({ productId, letters }: { productId: string; letters: InboxData['letters'] }) {
  return (
    <div className="inbox-scroll">
      <ErrorNote error={letters.error} />
      <CompaniesList productId={productId} items={letters.data ?? []} />
    </div>
  )
}

/** The Decide segment with nothing listed: how to start while the product has no channel (or there is no product), else that nothing needs the owner. */
function EmptyInbox({ product, products, data }: { product: Product | null; products: Product[]; data: InboxData }) {
  if (data.counts.channels > 0) return <NothingToDecide />
  return (
    <div className="inbox-scroll">
      <GettingStarted product={product} products={products} accounts={data.accounts.length} paused={data.paused} counts={data.counts} onResume={data.resume} />
    </div>
  )
}
