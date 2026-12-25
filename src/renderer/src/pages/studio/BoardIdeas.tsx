import { useState } from 'react'
import type { StudioIdea } from '../../../../shared/studio'
import type { PlatformInfo } from '../../../../shared/types'
import { postFromIdeaHref, postHref, studioHref } from '../../route'
import { Button, EmptyState, Loading } from '../../ui'
import type { useIdeaFilters } from './board-state'
import { IdeaCard } from './IdeaCard'
import { IdeaCompact } from './IdeaCompact'
import { IdeaControls } from './IdeaControls'
import { canSelect, emptyListLine, moreIdeasLabel, nothingKept } from './studio-view'
import type { IdeaChanges } from './useIdeaChanges'
import type { IdeaMaking } from './useIdeaMaking'
import type { IdeaPages } from './useIdeaPages'

/** What a card of the board works with, the same for every idea. */
interface CardTools {
  productId: string
  platforms: PlatformInfo[]
  making: IdeaMaking
  changes: IdeaChanges
}

/** The kept ideas: what narrows them, the cards (a narrow list beside an open workbench), and "Show more"; or why there are none. */
export function BoardIdeas({
  tools,
  pages,
  narrowing,
  working,
  openIdeaId
}: {
  tools: CardTools
  pages: IdeaPages
  narrowing: ReturnType<typeof useIdeaFilters>
  /** A workbench is open beside the board. */
  working: boolean
  /** The idea whose workbench is open. */
  openIdeaId: string | null
}) {
  /** The ideas of the narrow list shown whole, in place. */
  const [expanded, setExpanded] = useState<string[]>([])
  const { list } = pages
  const { filters, search, setSearch, setChosen } = narrowing
  if (pages.first) return pages.error ? null : <Loading what="Loading the ideas" />
  if (nothingKept(list.counts, filters)) {
    return (
      <EmptyState title="No ideas yet" art="draft">
        Ideas for posts are kept here: ask the AI, add your own, or take one from what the app already knows. Star the good ones, mix them, and make a post from any of them; nothing is posted from here.
      </EmptyState>
    )
  }
  return (
    <>
      <IdeaControls filters={filters} search={search} counts={list.counts} onSearch={setSearch} onChange={({ search: _typed, ...next }) => setChosen(next)} />
      {list.ideas.length === 0 ? (
        <p className="muted studio-none" role="status" data-testid="studio-none">
          {emptyListLine(filters)}
        </p>
      ) : (
        <IdeaList ideas={list.ideas} loading={pages.loading} tools={tools} narrow={working ? { openIdeaId, expanded, expand: (id) => setExpanded((ids) => [...ids, id]) } : null} />
      )}
      <MoreIdeas pages={pages} />
    </>
  )
}

/** The list beside an open workbench: whose workbench it is, and the ideas shown whole in it. */
interface NarrowList {
  openIdeaId: string | null
  expanded: string[]
  expand: (ideaId: string) => void
}

function IdeaList({ ideas, loading, tools, narrow }: { ideas: StudioIdea[]; loading: boolean; tools: CardTools; narrow: NarrowList | null }) {
  return (
    <div className={narrow ? 'studio-list' : 'studio-grid'} aria-busy={loading} data-testid="studio-grid">
      {ideas.map((idea) =>
        narrow && !narrow.expanded.includes(idea.id) ? (
          <IdeaCompact
            key={idea.id}
            idea={idea}
            open={idea.id === narrow.openIdeaId}
            href={studioHref({ ideaId: idea.id })}
            busy={tools.changes.busy}
            onStar={() => tools.changes.star(idea)}
            onExpand={() => narrow.expand(idea.id)}
          />
        ) : (
          <BoardCard key={idea.id} idea={idea} tools={tools} />
        )
      )}
    </div>
  )
}

function BoardCard({ idea, tools: { productId, platforms, making, changes } }: { idea: StudioIdea; tools: CardTools }) {
  return (
    <IdeaCard
      idea={idea}
      fresh={making.fresh.includes(idea.id)}
      selected={making.selected.includes(idea.id)}
      selectable={canSelect(making.selected, idea.id) && !making.busy}
      busy={changes.busy}
      knownPlatforms={platforms}
      makeHref={postFromIdeaHref(idea.id, productId)}
      onMakeVideo={() => void changes.makeVideo(idea)}
      developHref={studioHref({ ideaId: idea.id })}
      postHrefOf={postHref}
      onSelect={() => making.toggle(idea.id)}
      onStar={() => changes.star(idea)}
      onReject={() => void changes.change(idea.id, { status: 'rejected' })}
      onRestore={() => void changes.change(idea.id, { status: 'new' })}
      onRemove={() => void changes.remove(idea.id)}
      onSave={async (title, detail) => (await changes.change(idea.id, { title, detail })) === true}
    />
  )
}

function MoreIdeas({ pages }: { pages: IdeaPages }) {
  const { list } = pages
  const more = moreIdeasLabel(list.ideas.length, list.total)
  if (!more) return null
  return (
    <div className="show-more" data-testid="studio-show-more">
      <span className="muted small">{`Showing ${list.ideas.length} of ${list.total}`}</span>
      <Button variant="secondary" onClick={pages.more} disabled={pages.loadingMore} data-testid="studio-show-more-button">
        {more}
      </Button>
    </div>
  )
}
