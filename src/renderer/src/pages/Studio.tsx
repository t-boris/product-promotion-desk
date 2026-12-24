import { useEffect, useState } from 'react'
import { IDEAS_COUNT_DEFAULT, sourceOfKind, type IdeaSourceItem, type IdeaStatus, type StudioIdea } from '../../../shared/studio'
import type { Product } from '../../../shared/types'
import { AiProgressPanel } from '../AiProgress'
import { useAssistBlock } from '../assist/useAssistBlock'
import { call, useAction, useQuery } from '../hooks'
import { postFromIdeaHref, postHref, studioHref, studioPlaceOf, studioVideoOf } from '../route'
import { useHash } from '../use-hash'
import { Button, EmptyState, ErrorNote, Loading, useOpenForm } from '../ui'
import { ProductScreen } from './ProductScreen'
import { IdeaAsk, OwnIdeaForm } from './studio/IdeaAsk'
import { IdeaCard } from './studio/IdeaCard'
import { IdeaCompact } from './studio/IdeaCompact'
import { IdeaControls } from './studio/IdeaControls'
import { IdeaSources } from './studio/IdeaSources'
import { MixBar } from './studio/MixBar'
import { ReelPage } from './studio/reel/ReelPage'
import { openReel } from './studio/reel/start-reel'
import { VideosList } from './studio/reel/VideosList'
import { StudioSessions } from './studio/StudioSessions'
import { Workbench } from './studio/Workbench'
import { SEARCH_DELAY_MS, START_FILTERS, canSelect, emptyListLine, moreIdeasLabel, nothingKept, repeatedNote, toggleSelected, type IdeaFilters } from './studio/studio-view'
import { useIdeaPages } from './studio/useIdeaPages'
import './studio.css'

/**
 * The Studio (DEC-103): where posts grow from ideas. Its Ideas board holds the ideas the current product keeps, from the AI, from the owner, from
 * mixes and from what the application already knows: the owner asks for ideas, stars, rejects, edits and mixes them, and makes a post from one
 * in the post form. Its workbench develops one idea (or a topic) in a conversation with the AI: angles to keep, drop, cross and choose.
 *
 * The address says what is open (`#/studio?idea=…` or `?session=…`), so a reload returns there. With a workbench open the board is a narrow list
 * beside it; at a narrow width only the workbench is shown, with the way back. The AI only proposes; nothing is written, approved or posted here.
 * With `?video=…` the page is an AI video, from its script to the finished file (`ReelPage`).
 */
export function StudioPage() {
  const video = studioVideoOf(useHash())
  return (
    <ProductScreen title="Studio" subtitle={video ? 'Making a video' : 'Ideas for posts and videos: ask, keep, mix, make a post or a video'} nextStage={false}>
      {(product) => (video ? <ReelPage key={video} id={video} /> : <IdeasBoard product={product} />)}
    </ProductScreen>
  )
}

/** A value that follows another a moment late: the search box asks the core once the typing pauses. */
function useLate<T>(value: T, delay: number): T {
  const [late, setLate] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setLate(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return late
}

/** The progress of the AI's runs about this product's ideas (the label the core gives them, idea-prompt.ts). */
const studioSubject = (productId: string): string => `studio:${productId}`

function IdeasBoard({ product }: { product: Product }) {
  const place = studioPlaceOf(useHash())
  const working = place.ideaId !== null || place.sessionId !== null
  /** The ideas of the narrow list shown whole, in place. */
  const [expanded, setExpanded] = useState<string[]>([])

  // The workbench without an idea: a topic, and the recent sessions.
  const sessions = useQuery('studio.sessions.list', { productId: product.id }, ['studio'])
  const [sessionsOpen, setSessionsOpen] = useState(false)
  const [topic, setTopic] = useState('')
  const [startTopic, startingTopic] = useAction(async () => {
    const session = await call('studio.sessions.open', {
      productId: product.id,
      topic
    })
    setTopic('')
    window.location.hash = studioHref({ sessionId: session.id })
  })
  const [search, setSearch] = useState('')
  const [chosen, setChosen] = useState<Omit<IdeaFilters, 'search'>>({
    status: START_FILTERS.status,
    sort: START_FILTERS.sort
  })
  const filters: IdeaFilters = {
    ...chosen,
    search: useLate(search, SEARCH_DELAY_MS)
  }
  const pages = useIdeaPages(product.id, filters)
  const { list } = pages
  const platforms = useQuery('platforms.list', undefined, [])
  const { blocked } = useAssistBlock({
    productId: product.id,
    needsPassport: true
  })

  // Asking the AI: a wish, how many, and after the answer the ideas it gave are marked until the next answer.
  const [wish, setWish] = useState('')
  const [count, setCount] = useState(IDEAS_COUNT_DEFAULT)
  const [fresh, setFresh] = useState<readonly string[]>([])
  const [note, setNote] = useState<string | null>(null)
  /** The new ideas are shown at the top: whatever narrowed the board is cleared, so they are not hidden by a chip or a search. */
  const showMade = (made: { ideas: StudioIdea[]; repeated: number }): void => {
    setFresh(made.ideas.map((idea) => idea.id))
    setNote(repeatedNote(made))
    setSearch('')
    setChosen({ status: START_FILTERS.status, sort: START_FILTERS.sort })
  }
  const [ask, asking] = useAction(async () => {
    setNote(null)
    showMade(
      await call('studio.ideas.suggest', {
        productId: product.id,
        wish: wish.trim() || undefined,
        count
      })
    )
    setWish('')
  })

  // Mixing: the ticked ideas, kept while the owner moves between the chips.
  const [selected, setSelected] = useState<string[]>([])
  const [mixWish, setMixWish] = useState('')
  const [mix, mixing] = useAction(async () => {
    setNote(null)
    showMade(
      await call('studio.ideas.mix', {
        productId: product.id,
        ideaIds: selected,
        wish: mixWish.trim() || undefined
      })
    )
    setSelected([])
    setMixWish('')
  })
  const aiBusy = asking.busy || mixing.busy

  // The owner's own idea.
  const [adding, setAdding] = useState(false)
  const [ownTitle, setOwnTitle] = useState('')
  const [ownDetail, setOwnDetail] = useState('')
  const saveVariant = useOpenForm(adding)
  const [addOwn, addingOwn] = useAction(async () => {
    await call('studio.ideas.add', {
      productId: product.id,
      title: ownTitle,
      detail: ownDetail
    })
    setOwnTitle('')
    setOwnDetail('')
    setAdding(false)
  })

  // What the application already knows, offered as ideas.
  const sources = useQuery('studio.ideas.sources', { productId: product.id }, ['studio', 'channels', 'products', 'opportunities'])
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const [addItem, addingItem] = useAction(async (item: IdeaSourceItem) => {
    await call('studio.ideas.add', {
      productId: product.id,
      title: item.title,
      detail: item.detail,
      source: sourceOfKind(item.kind),
      sourceNote: item.sourceNote
    })
  })

  // What the owner does with one idea.
  const [change, changing] = useAction(async (id: string, patch: { title?: string; detail?: string; status?: IdeaStatus }) => {
    await call('studio.ideas.update', { id, ...patch })
    // A rejected idea is no part of a mix.
    if (patch.status === 'rejected') setSelected((ids) => ids.filter((other) => other !== id))
    return true
  })
  const [remove, removing] = useAction(async (id: string) => {
    await call('studio.ideas.remove', { id })
    setSelected((ids) => ids.filter((other) => other !== id))
  })
  const [makeVideo, makingVideo] = useAction((idea: StudioIdea) => openReel(product.id, { kind: 'idea', originId: idea.id, title: idea.title }))
  const cardBusy = changing.busy || removing.busy || makingVideo.busy

  const empty = nothingKept(list.counts, filters)
  const more = moreIdeasLabel(list.ideas.length, list.total)
  const card = (idea: StudioIdea) => (
    <IdeaCard
      key={idea.id}
      idea={idea}
      fresh={fresh.includes(idea.id)}
      selected={selected.includes(idea.id)}
      selectable={canSelect(selected, idea.id) && !aiBusy}
      busy={cardBusy}
      knownPlatforms={platforms.data ?? []}
      makeHref={postFromIdeaHref(idea.id, product.id)}
      onMakeVideo={() => void makeVideo(idea)}
      developHref={studioHref({ ideaId: idea.id })}
      postHrefOf={postHref}
      onSelect={() => setSelected((ids) => toggleSelected(ids, idea.id))}
      onStar={() =>
        void change(idea.id, {
          status: idea.status === 'starred' ? 'new' : 'starred'
        })
      }
      onReject={() => void change(idea.id, { status: 'rejected' })}
      onRestore={() => void change(idea.id, { status: 'new' })}
      onRemove={() => void remove(idea.id)}
      onSave={async (title, detail) => (await change(idea.id, { title, detail })) === true}
    />
  )
  const board = (
    <div className="studio-board" data-testid="studio-board">
      {!working && (
        <>
          <IdeaAsk
            wish={wish}
            count={count}
            busy={aiBusy}
            blocked={blocked}
            error={asking.error ?? mixing.error}
            note={note}
            progress={aiBusy ? <AiProgressPanel subject={studioSubject(product.id)} /> : null}
            adding={adding}
            onWish={setWish}
            onCount={setCount}
            onAsk={() => void ask()}
            onAddOwn={() => setAdding(true)}
          />
          {adding && (
            <OwnIdeaForm
              title={ownTitle}
              detail={ownDetail}
              busy={addingOwn.busy}
              error={addingOwn.error}
              saveVariant={saveVariant}
              onTitle={setOwnTitle}
              onDetail={setOwnDetail}
              onSave={() => void addOwn()}
              onCancel={() => setAdding(false)}
            />
          )}
          <IdeaSources view={sources.data} open={sourcesOpen} busy={addingItem.busy} error={addingItem.error} onToggle={() => setSourcesOpen((was) => !was)} onAdd={(item) => void addItem(item)} />
          <StudioSessions
            sessions={sessions.data ?? []}
            open={sessionsOpen}
            topic={topic}
            busy={startingTopic.busy}
            error={startingTopic.error}
            hrefOf={(session) => studioHref(session.ideaId ? { ideaId: session.ideaId } : { sessionId: session.id })}
            onToggle={() => setSessionsOpen((was) => !was)}
            onTopic={setTopic}
            onStart={() => void startTopic()}
          />
          <VideosList productId={product.id} />
        </>
      )}
      {working && <ErrorNote error={asking.error ?? mixing.error} />}

      <ErrorNote error={pages.error ?? changing.error ?? removing.error ?? makingVideo.error} />
      {pages.first && !pages.error && <Loading what="Loading the ideas" />}

      {!pages.first && empty && (
        <EmptyState title="No ideas yet" art="draft">
          Ideas for posts are kept here: ask the AI, add your own, or take one from what the app already knows. Star the good ones, mix them, and make a post from any of them; nothing is posted from here.
        </EmptyState>
      )}

      {!pages.first && !empty && (
        <>
          <IdeaControls filters={filters} search={search} counts={list.counts} onSearch={setSearch} onChange={({ search: _typed, ...next }) => setChosen(next)} />
          {list.ideas.length === 0 ? (
            <p className="muted studio-none" role="status" data-testid="studio-none">
              {emptyListLine(filters)}
            </p>
          ) : (
            <div className={working ? 'studio-list' : 'studio-grid'} aria-busy={pages.loading} data-testid="studio-grid">
              {list.ideas.map((idea) =>
                working && !expanded.includes(idea.id) ? (
                  <IdeaCompact
                    key={idea.id}
                    idea={idea}
                    open={idea.id === place.ideaId}
                    href={studioHref({ ideaId: idea.id })}
                    busy={cardBusy}
                    onStar={() =>
                      void change(idea.id, {
                        status: idea.status === 'starred' ? 'new' : 'starred'
                      })
                    }
                    onExpand={() => setExpanded((ids) => [...ids, idea.id])}
                  />
                ) : (
                  card(idea)
                )
              )}
            </div>
          )}
          {more && (
            <div className="show-more" data-testid="studio-show-more">
              <span className="muted small">{`Showing ${list.ideas.length} of ${list.total}`}</span>
              <Button variant="secondary" onClick={pages.more} disabled={pages.loadingMore} data-testid="studio-show-more-button">
                {more}
              </Button>
            </div>
          )}
        </>
      )}
      <MixBar selected={selected.length} wish={mixWish} busy={mixing.busy} blocked={blocked !== null || asking.busy} onWish={setMixWish} onMix={() => void mix()} onClear={() => setSelected([])} />
    </div>
  )
  return (
    <div className={`studio${working ? ' studio-split' : ''}`} data-testid="studio" data-working={working ? 'true' : undefined}>
      {board}
      {working && <Workbench key={`${place.ideaId}:${place.sessionId}`} productId={product.id} ideaId={place.ideaId} sessionId={place.sessionId} backHref={studioHref()} />}
    </div>
  )
}
