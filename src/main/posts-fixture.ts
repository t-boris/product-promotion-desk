// Posts and groups of posts as the core gives them, with only what the rules of the Posts screen read.

import type { Attachment, OpportunityCard, OpportunityState, PostGroupCard } from '../shared/types'

export interface CardSeed {
  id: string
  state?: OpportunityState
  scheduledAt?: string | null
  channelId?: string
  target?: string
  platform?: string
  title?: string | null
  text?: string
  updatedAt?: string
  groupId?: string | null
  attachments?: Attachment[]
  completedAt?: string | null
  /** What the platform said when the sent post was looked at again. */
  standing?: 'live' | 'removed' | null
}

export function card(seed: CardSeed): OpportunityCard {
  return {
    opportunity: {
      id: seed.id,
      channelId: seed.channelId ?? 'c1',
      productId: 'p1',
      kind: 'standalone',
      source: 'comment',
      state: seed.state ?? 'draft',
      scheduledAt: seed.scheduledAt ?? null,
      groupId: seed.groupId ?? null,
      updatedAt: seed.updatedAt ?? '2026-11-08T10:00:00.000Z'
    },
    channelTarget: seed.target ?? 'r/alpha',
    channelPlatform: seed.platform ?? 'reddit',
    draft: { title: seed.title === undefined ? null : seed.title, text: seed.text ?? 'Some text', attachments: seed.attachments ?? [] },
    lastAction: seed.completedAt || seed.standing ? { completedAt: seed.completedAt ?? null, standing: seed.standing ?? null } : null
  } as unknown as OpportunityCard
}

export function group(id: string, cards: OpportunityCard[], master = { title: null as string | null, text: 'Master text' }): PostGroupCard {
  return { group: { id, productId: 'p1', master: { ...master, link: null, attachments: [], markup: 'markdown' }, createdAt: '2026-11-01T00:00:00.000Z' }, versions: cards.map((c) => ({ card: c, problems: [], edited: false, way: 'connector' })) } as unknown as PostGroupCard
}

export const picture = (name: string): Attachment => ({ name, path: `/media/${name}`, mime: 'image/png', sha256: 'x' }) as Attachment
