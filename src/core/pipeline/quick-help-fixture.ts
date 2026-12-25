// Shared set-up for the tests of the AI in the quick-post composer (REQ-004). Not imported by production code.

import { ApiError } from '../../shared/api'
import type { QuickAssessArgs, QuickCaptionArgs, QuickPictureArgs } from '../../shared/quick-ai'
import type { Channel } from '../../shared/types'
import { makeWorld, type makeClaim, type World } from './test-fixture'

/** The world of the test that is running: made by the set-up below, closed by the afterEach of the test file. */
export let world: World

export const BORING = 'Your birth date, time and place are all it takes to read your chart. ✨ #astrology'
export const json = (o: Record<string, unknown>): string => JSON.stringify({ usedClaimIds: ['c1'], statesProductFacts: true, ...o })

/** A world with an Instagram channel the app does not read, the way the quick-post composer meets it. */
export function setup(over: { claims?: ReturnType<typeof makeClaim>[]; settings?: Partial<Channel['settings']>; platform?: string } = {}): Channel {
  world = makeWorld({ claims: over.claims })
  world.setRole(world.account.id, null)
  return world.addChannel({ platform: over.platform ?? 'instagram', reads: false, target: '@natalmystic', settings: { topics: ['astrology'], queries: ['natal chart'], languages: ['en'], style: 'warm and brief', ...over.settings } })
}

export const call = <T = unknown>(method: string, args: unknown): Promise<T> => world.core.router.call(method as never, args as never) as Promise<T>
export const refusal = async (method: string, args: unknown): Promise<string> => {
  try {
    await call(method, args)
  } catch (error) {
    return error instanceof ApiError ? error.code : `not an ApiError: ${String(error)}`
  }
  return 'accepted'
}
/** Every table a post, a card, a finding or a send could touch, whole: nothing may differ after the AI has helped. */
export const stored = (): string => JSON.stringify(['opportunities', 'drafts', 'approvals', 'comments', 'discussions', 'send_actions', 'findings', 'media'].map((table) => world.core.db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()))
/** The JSON inside a fenced block of the prompt. */
export const block = (prompt: string, tag: string): string => prompt.slice(prompt.indexOf(`<${tag}>\n`) + tag.length + 3, prompt.indexOf(`\n</${tag}>`))
export const last = (label: string) => world.engine.calls.filter((c) => c.label === label).at(-1)

export const captionArgs = (channel: Channel, over: Partial<QuickCaptionArgs> = {}): QuickCaptionArgs => ({ productId: world.product.id, channelId: channel.id, platform: channel.platform, caption: '', ...over })
export const pictureArgs = (channel: Channel, over: Partial<QuickPictureArgs> = {}): QuickPictureArgs => ({ productId: world.product.id, channelId: channel.id, platform: channel.platform, kind: 'card', caption: BORING, ...over })
export const assessArgs = (channel: Channel, over: Partial<QuickAssessArgs> = {}): QuickAssessArgs => ({
  productId: world.product.id,
  channelId: channel.id,
  platform: channel.platform,
  caption: BORING,
  picture: { kind: 'card', headline: 'Your chart in a minute', style: 'bold', colour: 'indigo' },
  ...over
})
