// Shared by the tests of the findings: a finding written straight into the database, and the list as the Feed asks for it. The tests own their world,
// so the tools are given a way to reach the current one.

import type { FindingLabel, FindingStage } from '../../shared/types'
import { newId } from '../db/database'
import type { World } from './test-fixture'

export const DAY = 24 * 3_600_000

interface Seed {
  externalId: string
  label: FindingLabel | null
  stage?: FindingStage
  postedAt?: string | null
  createdAt?: string
  seen?: boolean
  productId?: string
  channelId?: string
  title?: string
  firstLook?: boolean
  relation?: string
}

function insertFinding(world: World, s: Seed): string {
  const id = newId()
  const created = s.createdAt ?? world.clock.now().toISOString()
  world.core.db
    .prepare(
      `INSERT INTO findings (id, product_id, channel_id, external_id, title, url, author, posted_at, stage, label, relation, first_look, opportunity_id, seen_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'someone', ?, ?, ?, ?, ?, NULL, ?, ?, ?)`
    )
    .run(
      id,
      s.productId ?? world.product.id,
      s.channelId ?? world.channel.id,
      s.externalId,
      s.title ?? `Title of ${s.externalId}`,
      `https://fake.test/${s.externalId}`,
      s.postedAt === undefined ? created : s.postedAt,
      s.stage ?? (s.label === null ? 'pending' : 'read'),
      s.label,
      s.relation ?? `Relation of ${s.externalId}`,
      s.firstLook ? 1 : 0,
      s.seen ? created : null,
      created,
      created
    )
  return id
}

export function findingTools(current: () => World) {
  const seed = (s: Seed): string => insertFinding(current(), s)
  const list = (args: { productId?: string; channelId?: string; labels?: FindingLabel[]; limit?: number } = {}) =>
    current().core.router.call('findings.list', { productId: current().product.id, ...args })
  const ids = async (args: Parameters<typeof list>[0] = {}): Promise<string[]> => (await list(args)).map((card) => card.finding.externalId)
  return { seed, list, ids }
}
