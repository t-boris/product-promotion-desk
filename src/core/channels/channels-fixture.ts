// Shared set-up of the tests of a channel: connecting one, and a send made through it. Not imported by production code.
import type { Channel } from '../../shared/types'
import { newId } from '../db/database'
import type { World } from './test-helpers'

export async function connect(w: World, target = 'r/astrology', productId = w.productId, reuseAccount = false): Promise<Channel> {
  return w.call('channels.connect', { productId, accountId: w.account.id, target, ...(reuseAccount ? { reuseAccount } : {}) })
}

/** A send of the channel with its opportunity, draft and approval, attempted now, in the given state. */
export function seedSend(w: World, channelId: string, state: 'confirmed' | 'unknown' | 'failed'): void {
  const now = w.core.clock.now().toISOString()
  const [opp, draft, approval, action] = [newId(), newId(), newId(), newId()]
  const db = w.core.db
  db.prepare("INSERT INTO opportunities (id, channel_id, product_id, kind, state, destination, created_at, updated_at) VALUES (?, ?, ?, 'reply', 'sent', 'https://fake.test/x', ?, ?)").run(opp, channelId, w.productId, now, now)
  db.prepare("INSERT INTO drafts (id, opportunity_id, text, author, created_at) VALUES (?, ?, 'hello', 'ai', ?)").run(draft, opp, now)
  db.prepare("INSERT INTO approvals (id, draft_id, content_hash, account_id, destination, approved_by, approved_at) VALUES (?, ?, 'h', ?, 'https://fake.test/x', 'user', ?)").run(approval, draft, w.account.id, now)
  db.prepare(
    "INSERT INTO send_actions (id, opportunity_id, draft_id, approval_id, content_hash, account_id, destination, state, attempted_at, authorization_basis) VALUES (?, ?, ?, ?, 'h', ?, 'https://fake.test/x', ?, ?, 'user approval')"
  ).run(action, opp, draft, approval, w.account.id, state, now)
}
