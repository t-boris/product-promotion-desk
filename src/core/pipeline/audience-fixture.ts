// Shared set-up of the audience tests: the world's channel as the account's own Instagram profile, and an AI service whose reading is a script.

import type { PeopleBatch } from '../browser-agent/audience'
import type { WatchMissionRequest, WatchMissionService, WatchOutcome } from '../browser-agent/watch'
import type { Channel } from '../../shared/types'
import type { SendingService } from '../services'
import type { AudienceReads } from './audience'
import type { World } from './test-fixture'

export const HOUR = 3_600_000
export const PROFILE = 'https://www.instagram.com/brand_account/'
export const TEXT = 'The moon in the eighth house is not a curse. Here is what it asks of you.'

export class ScriptedWatch implements WatchMissionService {
  readonly requests: WatchMissionRequest[] = []
  script: (request: WatchMissionRequest) => WatchOutcome | Promise<WatchOutcome> = () => done()
  async watchReady(): Promise<{ ready: boolean; reason: string | null }> {
    return { ready: true, reason: null }
  }
  async watch(request: WatchMissionRequest): Promise<WatchOutcome> {
    this.requests.push(request)
    return this.script(request)
  }
}
export const done = (over: Partial<WatchOutcome> = {}): WatchOutcome => ({ ended: 'finished', reported: { status: 'done', reason: 'Read them.' }, humanCheck: null, error: null, said: '', outOfCalls: false, ...over })
export const person = (handle: string) => ({ handle, profileUrl: `https://www.instagram.com/${handle}/` })
export const batch = (handles: string[], over: Partial<PeopleBatch> = {}): PeopleBatch => ({ people: handles.map(person), post: null, end: false, pages: [], ...over })

/** The channel of this world turned into the account's own Instagram profile, worked in the browser, with the AI service scripted. */
export function onInstagram(world: World): { ai: ScriptedWatch; audience: AudienceReads } {
  world.core.db.prepare("UPDATE channels SET platform = 'instagram', url = ?, target = '@brand_account' WHERE id = ?").run(PROFILE, world.channel.id)
  world.core.db.prepare("UPDATE accounts SET platform = 'instagram' WHERE id = ?").run(world.account.id)
  const ai = new ScriptedWatch()
  world.core.services.watchMissions = ai
  return { ai, audience: world.core.services.audience as AudienceReads }
}
export const settled = (audience: AudienceReads): Promise<void> => (audience as unknown as { queue: Promise<void> }).queue

/** What the tests ask of the world they are in; the world is made anew by every test, so it is looked up at each call. */
export function audienceTools(world: () => World) {
  const channel = (): Channel => world().core.repos.channel(world().channel.id)
  const state = async () => (await world().core.router.call('people.audienceState', { productId: world().product.id })).find((s) => s.channelId === world().channel.id)!
  const people = () => world().core.db.prepare('SELECT handle, follows, times FROM people ORDER BY handle').all() as { handle: string; follows: number; times: number }[]

  /** A post sent from the world's channel, with its own address on Instagram. */
  async function sentPost(code: string, text = TEXT): Promise<string> {
    const { opportunity } = await world().core.router.call('publications.create', { channelId: world().channel.id, draft: { title: null, text } })
    await world().core.router.call('opportunities.approve', { id: opportunity.id })
    const action = await (world().core.services.sending as SendingService).send(opportunity.id)
    world().core.db.prepare("UPDATE send_actions SET state = 'confirmed', result_url = ? WHERE id = ?").run(`https://www.instagram.com/p/${code}/`, action.id)
    return action.id
  }

  return { channel, state, people, sentPost }
}
