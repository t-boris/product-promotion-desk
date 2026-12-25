// Shared by the tests of the channels the app cannot read (DEC-034).

import { makeWorld, type World } from './test-fixture'

/** A world whose only channel is one the app does not read, still in setup, as a freshly connected Instagram channel is. */
export function ownPostsWorld(options: { status?: 'setup' | 'active' | 'paused' } = {}): World {
  const w = makeWorld({ mode: 'observe', baselineDone: false })
  w.connector.canRead = false
  const channel = w.addChannel({ reads: false, baselineDone: false, mode: 'observe', status: options.status ?? 'setup', target: '@brand' })
  w.channel = channel
  return w
}
