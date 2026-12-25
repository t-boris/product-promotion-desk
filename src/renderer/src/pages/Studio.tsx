import type { Product } from '../../../shared/types'
import { useAssistBlock } from '../assist/useAssistBlock'
import { useQuery } from '../hooks'
import { studioHref, studioPlaceOf, studioVideoOf } from '../route'
import { useHash } from '../use-hash'
import { ErrorNote } from '../ui'
import { ProductScreen } from './ProductScreen'
import { useIdeaFilters, useKnownIdeas, useOwnIdea, useTopicStart } from './studio/board-state'
import { BoardIdeas } from './studio/BoardIdeas'
import { BoardStart } from './studio/BoardStart'
import { MixBar } from './studio/MixBar'
import { ReelPage } from './studio/reel/ReelPage'
import { useIdeaChanges } from './studio/useIdeaChanges'
import { useIdeaMaking } from './studio/useIdeaMaking'
import { useIdeaPages } from './studio/useIdeaPages'
import { Workbench } from './studio/Workbench'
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

function IdeasBoard({ product }: { product: Product }) {
  const place = studioPlaceOf(useHash())
  const working = place.ideaId !== null || place.sessionId !== null

  // Everything typed or opened above the ideas is kept here, so it is still there when the owner comes back from the workbench.
  const topics = useTopicStart(product.id)
  const narrowing = useIdeaFilters()
  const pages = useIdeaPages(product.id, narrowing.filters)
  const platforms = useQuery('platforms.list', undefined, [])
  const { blocked } = useAssistBlock({ productId: product.id, needsPassport: true })
  const making = useIdeaMaking(product.id, narrowing.reset)
  const own = useOwnIdea(product.id)
  const known = useKnownIdeas(product.id)
  const changes = useIdeaChanges(product.id, making.untick)

  return (
    <div className={`studio${working ? ' studio-split' : ''}`} data-testid="studio" data-working={working ? 'true' : undefined}>
      <div className="studio-board" data-testid="studio-board">
        {working ? <ErrorNote error={making.error} /> : <BoardStart productId={product.id} blocked={blocked} making={making} own={own} known={known} topics={topics} />}

        <ErrorNote error={pages.error ?? changes.error} />
        <BoardIdeas tools={{ productId: product.id, platforms: platforms.data ?? [], making, changes }} pages={pages} narrowing={narrowing} working={working} openIdeaId={place.ideaId} />
        <MixBar selected={making.selected.length} wish={making.mixWish} busy={making.mixing.busy} blocked={blocked !== null || making.asking.busy} onWish={making.setMixWish} onMix={() => void making.mix()} onClear={making.clearSelected} />
      </div>
      {working && <Workbench key={`${place.ideaId}:${place.sessionId}`} productId={product.id} ideaId={place.ideaId} sessionId={place.sessionId} backHref={studioHref()} />}
    </div>
  )
}
