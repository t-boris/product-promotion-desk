import { AiProgressPanel } from '../../AiProgress'
import type { Blocked } from '../../assist/block'
import { studioHref } from '../../route'
import type { KnownIdeas, OwnIdea, TopicStart } from './board-state'
import { IdeaAsk, OwnIdeaForm } from './IdeaAsk'
import { IdeaSources } from './IdeaSources'
import { VideosList } from './reel/VideosList'
import { StudioSessions } from './StudioSessions'
import type { IdeaMaking } from './useIdeaMaking'

/** The progress of the AI's runs about this product's ideas (the label the core gives them, idea-prompt.ts). */
const studioSubject = (productId: string): string => `studio:${productId}`

/** Everything above the ideas while no workbench is open: the ways to get an idea, the way into the workbench by a topic, and the videos. */
export function BoardStart({
  productId,
  blocked,
  making,
  own,
  known,
  topics
}: {
  productId: string
  blocked: Blocked | null
  making: IdeaMaking
  own: OwnIdea
  known: KnownIdeas
  topics: TopicStart
}) {
  return (
    <>
      <IdeaAsk
        wish={making.wish}
        count={making.count}
        busy={making.busy}
        blocked={blocked}
        error={making.error}
        note={making.note}
        progress={making.busy ? <AiProgressPanel subject={studioSubject(productId)} /> : null}
        adding={own.adding}
        onWish={making.setWish}
        onCount={making.setCount}
        onAsk={() => void making.ask()}
        onAddOwn={() => own.setAdding(true)}
      />
      {own.adding && <OwnIdeaEntry own={own} />}
      <IdeaSources view={known.view} open={known.open} busy={known.addingItem.busy} error={known.addingItem.error} onToggle={known.toggle} onAdd={(item) => void known.addItem(item)} />
      <StudioSessions
        sessions={topics.sessions}
        open={topics.open}
        topic={topics.topic}
        busy={topics.startingTopic.busy}
        error={topics.startingTopic.error}
        hrefOf={(session) => studioHref(session.ideaId ? { ideaId: session.ideaId } : { sessionId: session.id })}
        onToggle={topics.toggle}
        onTopic={topics.setTopic}
        onStart={() => void topics.startTopic()}
      />
      <VideosList productId={productId} />
    </>
  )
}

function OwnIdeaEntry({ own }: { own: OwnIdea }) {
  return (
    <OwnIdeaForm
      title={own.title}
      detail={own.detail}
      busy={own.saving.busy}
      error={own.saving.error}
      saveVariant={own.saveVariant}
      onTitle={own.setTitle}
      onDetail={own.setDetail}
      onSave={() => void own.save()}
      onCancel={() => own.setAdding(false)}
    />
  )
}
