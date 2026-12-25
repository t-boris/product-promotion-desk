// The set-up the tests of the ideas of the Studio share: an idea as the AI answers it, and the calls on the list of ideas.

import type { ApiArgs, ApiMethod } from '../../shared/api'
import type { IdeaScores } from '../../shared/studio'
import type { World } from '../pipeline/test-fixture'

export const SCORES: IdeaScores = {
  appeal: { value: 8, reason: 'Couples stop for a real story.' },
  clickbait: {
    value: 2,
    reason: 'The hook promises only what the post shows.'
  },
  honesty: { value: 9, reason: 'Rests on the approved statements.' },
  effort: { value: 4, reason: 'One photo and a few lines.' }
}
export const idea = (title: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  title,
  detail: `What ${title} would say and why it would work.`,
  sourceNote: 'the approved statements',
  platforms: ['fake', 'tiktok'],
  scores: SCORES,
  ...over
})
export const answer = (...ideas: Record<string, unknown>[]): string => JSON.stringify({ ideas })

/** The calls the tests make; `world` gives the world of the test that runs. */
export function ideaCalls(world: () => World) {
  const pid = (): string => world().product.id
  const call = <M extends ApiMethod>(method: M, args: ApiArgs<M>) => world().core.router.call(method, args)
  const titles = async (status?: 'new' | 'starred' | 'used' | 'rejected' | 'all', sort?: 'newest' | 'appeal' | 'honesty'): Promise<string[]> => (await call('studio.ideas.page', { productId: pid(), status, sort })).ideas.map((i) => i.title)
  return { pid, call, titles }
}
