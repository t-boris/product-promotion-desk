// Shared set-up for the tests of one post for several channels (DEC-032). Not imported by production code.

import type { Channel, Draft, MediaItem, PostGroupCard } from '../../shared/types'
import type { DraftHelp } from './draft-help'
import { PostGroupsFlow } from './post-groups'
import { PublicationsFlow } from './publications'
import type { ReviewFlow } from './review'
import type { SendingFlow } from './sending'
import { makeWorld, type World } from './test-fixture'

/** The world of the test that is running: made by the set-up below, closed by the afterEach of the test file. */
export let world: World

export const call = (method: string, args: unknown) => (world.core.router.call as (m: string, a: unknown) => Promise<never>)(method, args)

export interface Helper {
  asked: { opportunityId?: string; instruction?: string; text: string }[]
  fail: Set<string>
  /** Runs while the AI is "writing" (after it was asked, before it answers): the owner doing something in the meantime. */
  during: ((opportunityId: string) => Promise<void>) | null
}

/** A world with a Reddit channel (the world's own), then one channel per further platform, each on a login of its own. */
export function setup(platforms: string[] = ['reddit', 'x', 'pinterest']) {
  world = makeWorld()
  const channels: Channel[] = [world.channel]
  for (let i = 1; i < platforms.length; i += 1) {
    const account = world.addAccount({ label: `Login ${i}`, identity: `login_${i}` })
    channels.push(world.addChannel({ accountId: account.id, target: `target-${i}` }))
  }
  channels.forEach((c, i) => world.core.db.prepare('UPDATE channels SET platform = ? WHERE id = ?').run(platforms[i], c.id))
  const helper: Helper = { asked: [], fail: new Set(), during: null }
  const help = {
    refine: async (args: { opportunityId?: string; instruction?: string; form: { text: string } }) => {
      helper.asked.push({ opportunityId: args.opportunityId, instruction: args.instruction, text: args.form.text })
      if (args.opportunityId && helper.fail.has(args.opportunityId)) throw new Error('The AI is not available.')
      if (args.opportunityId && helper.during) await helper.during(args.opportunityId)
      return { text: `${args.form.text} (adapted)` }
    }
  } as unknown as DraftHelp
  const sleeps: number[] = []
  const flow = new PostGroupsFlow(world.core, world.store, { review: world.core.services.pipeline as unknown as ReviewFlow, sending: world.core.services.sending as unknown as SendingFlow, help, publications: new PublicationsFlow(world.core, world.store) }, {
    sleep: async (ms) => {
      sleeps.push(ms)
    }
  })
  return { channels, flow, helper, sleeps }
}

export const MASTER = { title: 'Notes on the transit', text: 'A short post about **transits**.', markup: 'markdown' as const }
export const seenOf = (card: PostGroupCard): Record<string, string> => Object.fromEntries(card.versions.map((v) => [v.card.opportunity.id, (v.card.draft as Draft).id]))
export async function picture(tag = 'a'): Promise<MediaItem> {
  const header = Buffer.alloc(24)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header)
  return (await call('media.add', { productId: world.product.id, name: `${tag}.png`, base64: Buffer.concat([header, Buffer.from(tag)]).toString('base64'), origin: 'picked' })) as MediaItem
}
export const attach = (m: MediaItem) => ({ name: m.name, path: m.path, mime: '', sha256: '', mediaId: m.id })
export const published = (): number => world.connector.published.length
