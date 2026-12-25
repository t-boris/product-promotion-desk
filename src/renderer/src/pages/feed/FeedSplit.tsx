import { ShowMore } from '../ShowMore'
import { FeedDetail } from './FeedDetail'
import { FeedList } from './FeedList'
import { FindingDetail } from './FindingDetail'
import { isFindingRow } from './finding-rows'
import type { FeedPane } from './useFeedPane'

/** The selected row in full: a finding is read, an opportunity is decided. */
function SelectedRow({ pane: { selected, main } }: { pane: FeedPane }) {
  if (!selected) return null
  if (isFindingRow(selected)) return <FindingDetail key={selected.id} row={selected} />
  return <FeedDetail key={selected.id} card={selected.card} primaryAction={main.isOwner(selected.id)} onMainAction={main.offer} />
}

/** A list with the selected item in full beside it: the opportunities, or (`auditing`) the posts judged not relevant, which are listed whole. */
export function FeedSplit({ pane, auditing }: { pane: FeedPane; auditing: boolean }) {
  const { paged } = pane
  return (
    <div className="feed-split">
      <FeedList
        days={pane.days}
        rows={pane.listedById}
        selectedId={pane.selectedId}
        onSelect={pane.select}
        label={auditing ? 'Posts judged not relevant' : undefined}
        footer={auditing ? undefined : <ShowMore hidden={paged.hidden} total={paged.total} onMore={paged.more} testId="feed-show-more" />}
      />
      <div className="inbox-detail-pane">
        <SelectedRow pane={pane} />
      </div>
    </div>
  )
}
