import { useMemo } from 'react'
import type { Account, Channel, Id, PostGroupCard, Profile } from '../../../../shared/types'
import { useQuery } from '../../hooks'
import { buildPostRows, type PostRow } from './posts-filter'

export interface PostsData {
  channels: Channel[]
  accounts: Account[] | undefined
  profiles: Profile[] | undefined
  groups: PostGroupCard[]
  /** One row for each post and each group. */
  rows: PostRow[]
  /** The posts and the groups were both read: a post that is not among the rows is not there. */
  complete: boolean
  loading: boolean
  /** The channels were read and there are none. */
  noChannels: boolean
  /** There are channels, and nothing is written for them. */
  nothingYet: boolean
  error: string | null
}

/** What is written for the channels of a product: the posts, the replies with a time, and the groups. */
function useWritten(productId: Id): Pick<PostsData, 'groups' | 'rows' | 'complete' | 'loading' | 'error'> {
  const cards = useQuery('opportunities.list', { productId, kind: 'standalone' }, ['opportunities'])
  // Scheduled replies/comments (including scheduled Feed answers) are also listed in Posts and placed on the calendar (DEC-098).
  const replies = useQuery('opportunities.list', { productId, kind: 'reply' }, ['opportunities'])
  // The groups are the product's: one post for several channels is one row, whichever channel the filter is on (DEC-032).
  const groups = useQuery('postGroups.list', { productId }, ['opportunities'])
  const rows = useMemo(() => buildPostRows([...(cards.data ?? []), ...(replies.data ?? [])], groups.data ?? []), [cards.data, replies.data, groups.data])
  return {
    groups: groups.data ?? [],
    rows,
    complete: cards.data !== undefined && groups.data !== undefined,
    loading: cards.loading && !cards.data,
    error: cards.error ?? replies.error ?? groups.error
  }
}

/** Everything the Posts screen lists for a product: its channels and what is written for them. */
export function usePostsData(productId: Id): PostsData {
  const channels = useQuery('channels.list', { productId }, ['channels', 'products'])
  const accounts = useQuery('accounts.list', undefined, ['accounts'])
  const profiles = useQuery('profiles.list', undefined, ['accounts'])
  const written = useWritten(productId)
  const loading = (channels.loading && !channels.data) || written.loading
  const noChannels = channels.data?.length === 0
  return {
    ...written,
    channels: channels.data ?? [],
    accounts: accounts.data,
    profiles: profiles.data,
    loading,
    noChannels,
    nothingYet: !loading && written.rows.length === 0 && !noChannels,
    error: channels.error ?? written.error
  }
}
