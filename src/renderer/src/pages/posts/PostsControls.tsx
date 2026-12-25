import { channelDisplayName } from '../../../../shared/channel-name'
import type { Channel } from '../../../../shared/types'
import { Field, SegmentedControl } from '../../ui'
import { POST_SORTS, POST_STATE_FILTERS, type PostSort, type PostStateFilter } from './posts-filter'
import type { PostsListState } from './usePostsList'

/** What narrows and sorts the posts: the state with how many posts are in each, the channel, a search and the order. */
export function PostsControls({ list, channels }: { list: PostsListState; channels: Channel[] }) {
  return (
    <div className="posts-controls" data-testid="posts-controls">
      <SegmentedControl<PostStateFilter>
        label="State"
        name="posts-state"
        testIdPrefix="posts-state-"
        value={list.state}
        onChange={list.setState}
        options={POST_STATE_FILTERS.map((f) => ({ value: f.id, label: `${f.label} ${list.counts[f.id]}` }))}
      />
      <div className="toolbar posts-toolbar">
        <Field label="Channel">
          <select className="input" value={list.channelId ?? ''} onChange={(e) => list.setChannelId(e.target.value || null)} data-testid="posts-channel">
            <option value="">All channels</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {channelDisplayName(c)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Search">
          <input className="input" type="search" value={list.query} placeholder="Title or text" onChange={(e) => list.setQuery(e.target.value)} data-testid="posts-search" />
        </Field>
        <Field label="Sort by">
          <select className="input" value={list.sort} onChange={(e) => list.setSort(e.target.value as PostSort)} data-testid="posts-sort">
            {POST_SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </div>
  )
}
