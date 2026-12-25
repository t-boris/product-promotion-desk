// The set-up the tests of the Studio's workbench share: an angle and an answer as the AI gives them, and what is asked of the core.

import type { ApiMethods } from '../../shared/api'
import type { IdeaScores, StudioSessionDetail } from '../../shared/studio'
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
export const angle = (title: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  title,
  hook: `The hook of ${title}`,
  sketch: `How ${title} would go, beat by beat.`,
  audience: 'People who know their birth time',
  format: 'picture',
  platforms: ['fake', 'tiktok'],
  scores: SCORES,
  fit: [
    { platform: 'fake', value: 8, reason: 'Short and visual.' },
    { platform: 'tiktok', value: 9, reason: 'Not a channel of the product.' }
  ],
  risks: 'A reader may expect a forecast.',
  needs: 'One screenshot of a chart.',
  ...over
})
export const answer = (reply: string, angles: Record<string, unknown>[], summary = `Summary after: ${reply}`): string => JSON.stringify({ reply, angles, summary })
export const titlesOf = (session: StudioSessionDetail, status?: string): string[] => session.angles.filter((a) => status === undefined || a.status === status).map((a) => a.title)
export const block = (prompt: string, tag: string): string => prompt.slice(prompt.indexOf(`<${tag}>\n`) + tag.length + 3, prompt.indexOf(`\n</${tag}>`))

/** What the tests ask of the core of a test's own world; the world is read at each call, because every test makes a new one. */
export function sessionDesk(world: () => World) {
  const pid = (): string => world().product.id
  const call = <M extends keyof ApiMethods>(method: M, args: ApiMethods[M][0]): Promise<ApiMethods[M][1]> => world().core.router.call(method, args)
  const summaryOf = (id: string): string => (world().core.db.prepare('SELECT summary FROM studio_sessions WHERE id = ?').get(id) as { summary: string }).summary
  /** A session on an idea of the owner's, opened. */
  async function opened(title = 'A proposal on a yacht'): Promise<StudioSessionDetail> {
    const idea = await call('studio.ideas.add', {
      productId: pid(),
      title,
      detail: 'Show the route and the sunset.'
    })
    return call('studio.sessions.open', { productId: pid(), ideaId: idea.id })
  }
  return { pid, call, summaryOf, opened }
}
