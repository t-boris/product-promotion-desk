import type { IdeaStatus, StudioIdea } from '../../../../shared/studio'
import { call, useAction } from '../../hooks'
import { openReel } from './reel/start-reel'

/** What the owner does with one idea. `untick` takes an idea out of the mix being put together. */
export function useIdeaChanges(productId: string, untick: (id: string) => void) {
  const [change, changing] = useAction(async (id: string, patch: { title?: string; detail?: string; status?: IdeaStatus }) => {
    await call('studio.ideas.update', { id, ...patch })
    // A rejected idea is no part of a mix.
    if (patch.status === 'rejected') untick(id)
    return true
  })
  const [remove, removing] = useAction(async (id: string) => {
    await call('studio.ideas.remove', { id })
    untick(id)
  })
  const [makeVideo, makingVideo] = useAction((idea: StudioIdea) => openReel(productId, { kind: 'idea', originId: idea.id, title: idea.title }))
  const star = (idea: StudioIdea): void => void change(idea.id, { status: idea.status === 'starred' ? 'new' : 'starred' })
  return {
    change, star, remove, makeVideo,
    busy: changing.busy || removing.busy || makingVideo.busy,
    error: changing.error ?? removing.error ?? makingVideo.error
  }
}
export type IdeaChanges = ReturnType<typeof useIdeaChanges>
