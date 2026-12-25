import type { InboxEvent } from '../../../../shared/outreach'
import type { Account, AttentionItem, Channel, Product } from '../../../../shared/types'
import { useAutomation, useQuery, type Query } from '../../hooks'
import type { LaunchCounts } from '../products/launch-path'
import { useLaunchCounts } from '../products/LaunchPath'

const NO_ITEMS: AttentionItem[] = []
const NO_CHANNELS: Channel[] = []
const NO_ACCOUNTS: Account[] = []
const NO_COUNTS: LaunchCounts = { channels: 0, approvedPublications: 0, draftPublications: 0 }

export interface InboxData {
  /** What waits for the owner, in every product. */
  items: AttentionItem[]
  channels: Channel[]
  accounts: Account[]
  /** What came from companies, for the current product. */
  letters: Query<InboxEvent[]>
  /** The current product's channels and publications; none without a product. */
  counts: LaunchCounts
  paused: boolean | undefined
  resume: () => void
  /** What waits, or the counts, were not answered for yet. */
  loading: boolean
  error: string | null
}

/** What the Inbox asks the application for. */
export function useInboxData(product: Product | null): InboxData {
  const attention = useQuery('attention.list', undefined, ['attention', 'opportunities', 'channels', 'accounts'])
  const channels = useQuery('channels.list', undefined, ['channels'])
  const accounts = useQuery('accounts.list', undefined, ['accounts'])
  const letters = useQuery('outreach.inbox', { productId: product?.id ?? '' }, ['outreach'], { skip: !product })
  const { state: automation, setPaused } = useAutomation()
  const { countsOf, loaded: countsLoaded } = useLaunchCounts()
  return {
    items: attention.data ?? NO_ITEMS,
    channels: channels.data ?? NO_CHANNELS,
    accounts: accounts.data ?? NO_ACCOUNTS,
    letters,
    counts: product ? countsOf(product.id) : NO_COUNTS,
    paused: automation?.paused,
    resume: () => void setPaused(false),
    loading: (attention.loading && !attention.data) || !countsLoaded,
    error: attention.error
  }
}
