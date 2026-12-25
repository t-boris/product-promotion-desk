import { makeTestCore } from '../../core/testing/fakes'
import type { Capability, CapabilityKey } from '../../shared/types'
import { seedChannel } from '../test-helpers'
import { UniversalConnector } from './connector'
import { armForum, SiteFakePage, validProfileDefinition } from './test-helpers'

// Test-only set-up shared by the tests of the universal connector.

export const CHANNEL = 'https://forum.example.com/c/news'

export function setup(opts: { profile?: Record<string, unknown> | null } = {}) {
  const connector = new UniversalConnector({ sleep: async () => undefined, pacingMs: 0, pollMs: 1, verifyTimeoutMs: 5 })
  const t = makeTestCore({ connectors: [connector] })
  connector.bindStorage({ db: t.core.db, clock: t.core.clock })
  const seeded = seedChannel(t, { target: 'forum.example.com/c/news', url: CHANNEL, connectorId: 'universal', platform: 'web', identity: 'natal', page: new SiteFakePage() })
  armForum(seeded.page)
  if (opts.profile !== null) connector.saveProfile(opts.profile ?? validProfileDefinition())
  const ticketFor = (destination: string) => t.core.tickets.issue({ actionId: 'a1', contentHash: 'h', accountId: seeded.accountId, destination })
  return { connector, ...t, ...seeded, ticketFor }
}

export const byKey = (caps: Capability[]): Record<CapabilityKey, Capability> => Object.fromEntries(caps.map((c) => [c.key, c])) as Record<CapabilityKey, Capability>
