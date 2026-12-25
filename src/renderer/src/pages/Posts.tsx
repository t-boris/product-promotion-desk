import { Fragment } from 'react'
import { channelDisplayName } from '../../../shared/channel-name'
import type { Channel, Id, IsoTime, Product } from '../../../shared/types'
import { useCurrentProduct } from '../product-context'
import { Button, ErrorNote, Hint, Loading, OpenFormsScope, Page, SegmentedControl } from '../ui'
import { NoProduct } from './ProductScreen'
import { channelToWriteTo, isPersonalChannel, postRefusalOf } from './posts/post-channels'
import { PostsControls } from './posts/PostsControls'
import { CalendarView, ListView, NoChannels, NoPosts } from './posts/PostsViews'
import { shortTime } from './posts/short-time'
import { SuggestPost, useSuggestPost, type Suggesting } from './posts/SuggestPost'
import { useAskedPosts } from './posts/useAskedPosts'
import { usePostsCalendar, type PostsCalendarState } from './posts/usePostsCalendar'
import { usePostsData, type PostsData } from './posts/usePostsData'
import { usePostsList, type PostsListState, type PostsView } from './posts/usePostsList'
import { useWriting, type Writing, type WritingState } from './posts/useWriting'
import { PublicationForm } from './review/PublicationForm'
import './review/review.css'
import './posts/posts.css'

export function PostsPage() {
  const { current, loading, error } = useCurrentProduct()
  return (
    // One scope for the page: the new-post form, opened on demand, owns the screen's filled button while it is open.
    <OpenFormsScope>
      {current ? (
        <Fragment key={current.id}>
          <PostsScreen product={current} />
        </Fragment>
      ) : (
        <Page title="Posts" subtitle="Drafts, scheduled and sent material">
          <NoProduct loading={loading} error={error} />
        </Page>
      )}
    </OpenFormsScope>
  )
}

/**
 * Everything the current product has written for its channels (DEC-037, phase B): one row for each post and each group, filtered by
 * state, channel and a search, sorted, as a list with the selected post in full beside it, or as a month of planned and sent posts.
 * "Suggest with AI" and "Write one myself" stay in the header; the screen's one filled button is the selected post's main action, or
 * "Save" while the new-post form is open.
 */
function PostsScreen({ product }: { product: Product }) {
  const data = usePostsData(product.id)
  const { channels, rows } = data
  const writer = useWriting()
  const { writing } = writer
  const list = usePostsList(rows, data.groups, writing !== null)
  const calendar = usePostsCalendar(product.id, channels, list.view === 'calendar')
  const target = channelToWriteTo(channels, list.channelId)
  const suggesting = useSuggestPost()
  const askedError = useAskedPosts({ productId: product.id, data, target, writer, show: list.show })

  const startWriting = (plannedAt: IsoTime | null): void => {
    if (target) writer.open({ channelId: target.id, plannedAt })
  }
  return (
    <Page
      title="Posts"
      subtitle={`${product.name} · Drafts, scheduled and sent material`}
      fill
      actions={<HeaderActions data={data} list={list} target={target} suggesting={suggesting} writing={writing !== null} onWrite={() => startWriting(null)} />}
    >
      <ErrorNote error={data.error ?? askedError ?? suggesting.error} />
      <Notices note={writer.note} target={target} />
      {writing === null && rows.length > 0 && <PostsControls list={list} channels={channels} />}
      {data.loading ? <Loading what="Loading" /> : data.noChannels && <NoChannels productId={product.id} />}
      {writing !== null && target && <NewPost productId={product.id} data={data} target={target} writing={writing} writer={writer} onSaved={list.clearFilters} />}
      {writing === null && <WrittenPosts product={product} data={data} list={list} calendar={calendar} canWrite={target !== undefined} onWrite={startWriting} />}
    </Page>
  )
}

/** The list or the calendar, "Suggest with AI" and "Write one myself". */
function HeaderActions({ data, list, target, suggesting, writing, onWrite }: { data: PostsData; list: PostsListState; target: Channel | undefined; suggesting: Suggesting; /** The new-post form is open. */ writing: boolean; onWrite: () => void }) {
  // With nothing written yet the empty state's "Write one myself" is the screen's filled button; the header then does not offer a second one with the same name.
  const emptyOffersWrite = data.nothingYet && list.view === 'list' && !writing
  return (
    <>
      <SegmentedControl<PostsView>
        label="View"
        name="posts-view"
        testIdPrefix="posts-view-"
        value={list.view}
        onChange={list.setView}
        options={[
          { value: 'list', label: 'List' },
          { value: 'calendar', label: 'Calendar' }
        ]}
      />
      <SuggestPost channels={data.channels} anyChannel={list.channelId === null} target={target} isPersonal={(channel) => isPersonalChannel(channel, data.accounts, data.profiles)} suggesting={suggesting} />
      {!emptyOffersWrite && (
        <Button onClick={onWrite} disabled={!target || writing} data-testid="write-publication">
          Write one myself
        </Button>
      )}
    </>
  )
}

/** What could not be done when the last post was saved, and that the channel of the next one cannot publish posts. */
function Notices({ note, target }: { note: string | null; target: Channel | undefined }) {
  const refusal = target && postRefusalOf(target)
  return (
    <>
      {note && (
        <div className="note warn" data-testid="posts-note">
          <div>{note}</div>
        </div>
      )}
      {refusal && (
        <div className="note warn" data-testid="post-warning">
          <div>
            <strong>Posting not available</strong>
          </div>
          <div>
            Publishing posts is {refusal.status} in {channelDisplayName(target)}
            {refusal.detail ? `: ${refusal.detail}` : ''}. You can still prepare drafts.
          </div>
        </div>
      )}
    </>
  )
}

/** The new-post form, and what it was opened with: a finished video, a time. */
function NewPost({ productId, data, target, writing, writer, onSaved }: { productId: Id; data: PostsData; /** The channel posts are written to now; the form keeps the one it was opened on. */ target: Channel; writing: Writing; writer: WritingState; onSaved: () => void }) {
  const account = data.accounts?.find((a) => a.id === target.accountId)
  const channel = data.channels.find((c) => c.id === writing.channelId) ?? target
  return (
    <div className="posts-scroll">
      {writer.videoPut && (
        <div className="note good" role="status" data-testid="posts-video-put">
          <div>The video was put into the post. The caption and the channels stay as they were.</div>
        </div>
      )}
      {writing.plannedAt && (
        <Hint data-testid="posts-planned-for">
          Planned for {shortTime(writing.plannedAt)}. It is saved as a draft with this time; nothing is sent until you approve it.
        </Hint>
      )}
      <PublicationForm
        productId={productId}
        channelId={writing.channelId}
        platform={channel.platform}
        author={{ name: account?.identity ?? account?.label ?? '', target: channelDisplayName(channel) }}
        plannedAt={writing.plannedAt}
        origin={writing.origin}
        kept={writing.kept}
        video={writing.video}
        onCreated={(_created, saveNote) => {
          // The post just made is shown among all of them, wherever the filters were.
          writer.setNote(saveNote ?? null)
          onSaved()
          writer.close()
        }}
        onCancel={writer.close}
      />
    </div>
  )
}

/** The posts as the chosen view shows them; nothing while they are read. Without channels there is no calendar, but posts written before are still listed. */
function WrittenPosts({ product, data, list, calendar, canWrite, onWrite }: { product: Product; data: PostsData; list: PostsListState; calendar: PostsCalendarState; /** There is a channel to write for. */ canWrite: boolean; onWrite: (plannedAt: IsoTime | null) => void }) {
  if (data.loading) return null
  if (list.view === 'calendar') return data.noChannels ? null : <CalendarView product={product} rows={data.rows} list={list} calendar={calendar} onWrite={onWrite} />
  if (data.nothingYet) return <NoPosts canWrite={canWrite} onWrite={() => onWrite(null)} />
  return data.rows.length > 0 ? <ListView list={list} /> : null
}
