import { useState } from 'react'
import type { Channel, Discussion, Id } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Badge, Button, Card, EmptyState, ErrorNote, Field, Loading, formatTime } from '../../ui'
import { isHttpUrl } from './labels'
import { AddressLink } from '../AddressLink'

const MAX_SHOWN = 100

/** The discussions whose title or author holds what was typed; all of them while nothing is. */
function matchingDiscussions(discussions: readonly Discussion[], search: string): Discussion[] {
  const needle = search.trim().toLowerCase()
  return discussions.filter((d) => !needle || d.title.toLowerCase().includes(needle) || d.author.toLowerCase().includes(needle))
}

/** What the list is for, and how many are chosen; before the first look at the channel has ended, that there is nothing yet. */
function olderNote(channel: Channel, chosen: number): string {
  if (!channel.baselineDoneAt) return 'The first look at this channel has not finished yet. Older discussions appear here once it has.'
  return `Discussions that existed before this channel was activated are only recorded, never answered automatically. Choose the ones you want to work on and their existing comments become items to review.${chosen ? ` ${chosen} chosen.` : ''}`
}

/** What the button that opens and closes the list says; the count, once it is known. */
function toggleLabel(open: boolean, discussions: readonly Discussion[] | undefined): string {
  if (open) return 'Hide'
  return `Show${discussions ? ` (${discussions.length})` : ''}`
}

interface SelectProps {
  disabled: boolean
  onSelect: (id: Id, selected: boolean) => void
}

function DiscussionRow({ discussion: d, disabled, onSelect }: SelectProps & { discussion: Discussion }) {
  return (
    <label className="older-row" data-testid={`older-${d.id}`}>
      <span className="older-main">
        <input type="checkbox" checked={d.selectedForProcessing} disabled={disabled} onChange={(e) => onSelect(d.id, e.target.checked)} data-testid={`older-check-${d.id}`} />
        <span>
          <strong>{d.title || 'Untitled post'}</strong>
          <span className="muted small"> by {d.author} · last seen {formatTime(d.lastSeenAt)}</span>
        </span>
      </span>
      <span className="older-side">
        {d.selectedForProcessing && <Badge tone="info">Chosen</Badge>}
        {isHttpUrl(d.url) && (
          <AddressLink url={d.url}>Open</AddressLink>
        )}
      </span>
    </label>
  )
}

/** The discussions that match the search, up to the most the list shows at once. */
function DiscussionRows({ matching, disabled, onSelect }: SelectProps & { matching: readonly Discussion[] }) {
  return (
    <>
      <div className="rows older-list">
        {matching.slice(0, MAX_SHOWN).map((d) => (
          <DiscussionRow key={d.id} discussion={d} disabled={disabled} onSelect={onSelect} />
        ))}
      </div>
      {matching.length > MAX_SHOWN && <div className="muted small">Showing the first {MAX_SHOWN} of {matching.length}. Narrow the search to see others.</div>}
    </>
  )
}

/**
 * Discussions that already existed when the channel was first observed. They are only recorded, never answered
 * on their own; the owner can pick the ones worth working on, which turns their existing comments into items to
 * review (SRC-001 section 3). Nothing is posted without the usual approval.
 */
export function OlderDiscussions({ channel, defaultOpen = false }: { channel: Channel; /** The list is open when the card appears (the Feed shows it on a page of its own). */ defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const [search, setSearch] = useState('')
  const list = useQuery('channels.discussions', { channelId: channel.id }, ['opportunities', 'channels'])
  const [select, selecting] = useAction((id: Id, selected: boolean) => call('channels.selectOlder', { channelId: channel.id, discussionIds: [id], selected }))

  const discussions = list.data ?? []
  const matching = matchingDiscussions(discussions, search)
  const chosen = discussions.filter((d) => d.selectedForProcessing).length

  return (
    <Card
      title="Older discussions"
      className="older"
      actions={
        <Button onClick={() => setOpen(!open)} data-testid="toggle-older">
          {toggleLabel(open, list.data)}
        </Button>
      }
    >
      <p className="muted small older-note">{olderNote(channel, chosen)}</p>
      {open && (
        <div className="older-body">
          <Field label="Find">
            <input className="input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Title or author" data-testid="older-search" />
          </Field>
          <ErrorNote error={list.error ?? selecting.error} />
          {list.loading && !list.data && <Loading what="Loading discussions" />}
          {list.data?.length === 0 && <EmptyState art="inbox" title="No discussions recorded yet" />}
          <DiscussionRows matching={matching} disabled={selecting.busy || !channel.baselineDoneAt} onSelect={(id, selected) => void select(id, selected)} />
        </div>
      )}
    </Card>
  )
}
