// The set-up the tests of the Feed screen's rules share: a card, its row and a channel, each with only what a test says of it.

import type { Capability, CapabilityKey, CapabilityStatus, Channel, OpportunityCard, OpportunitySource, OpportunityState } from '../shared/types'
import { feedRowOf, type FeedRow } from '../renderer/src/pages/feed/feed-filter'

interface Seed {
  id: string
  state?: OpportunityState
  source?: OpportunitySource
  channelId?: string
  target?: string
  createdAt?: string
  updatedAt?: string
  /** Undefined: a default comment; null: no comment (a reply to a new post). */
  comment?: { author?: string; body?: string } | null
  /** Undefined: a default post; null: the post is not stored. */
  post?: { author?: string; title?: string; body?: string } | null
  draft?: boolean
  completedAt?: string | null
}

export function card(seed: Seed): OpportunityCard {
  const comment = seed.comment === undefined ? { author: 'alice', body: 'A comment' } : seed.comment
  const post = seed.post === undefined ? { author: 'poster', title: 'A post', body: 'Post body' } : seed.post
  return {
    opportunity: {
      id: seed.id,
      channelId: seed.channelId ?? 'c1',
      productId: 'p1',
      kind: 'reply',
      source: seed.source ?? 'comment',
      state: seed.state ?? 'draft',
      createdAt: seed.createdAt ?? '2026-11-14T10:00:00.000Z',
      updatedAt: seed.updatedAt ?? '2026-11-14T10:00:00.000Z'
    },
    channelTarget: seed.target ?? 'r/alpha',
    comment: comment === null ? null : { author: comment.author ?? 'alice', body: comment.body ?? 'A comment' },
    discussion: post === null ? null : { author: post.author ?? 'poster', title: post.title ?? 'A post', body: post.body ?? 'Post body' },
    draft: seed.draft === false ? null : { text: 'A reply' },
    lastAction: seed.completedAt ? { completedAt: seed.completedAt } : null
  } as unknown as OpportunityCard
}

export const rowOf = (seed: Seed): FeedRow => feedRowOf(card(seed))

export function channel(id: string, options: { reads?: boolean; watchedInBrowser?: boolean; target?: string; capabilities?: Partial<Record<CapabilityKey, CapabilityStatus>>; detail?: string } = {}): Channel {
  const capabilities: Capability[] = Object.entries(options.capabilities ?? {}).map(([key, status]) => ({ key: key as CapabilityKey, status: status as CapabilityStatus, detail: options.detail ?? `why ${key}`, checkedAt: null }))
  return { id, target: options.target ?? `r/${id}`, reads: options.reads ?? true, watchedInBrowser: options.watchedInBrowser ?? false, capabilities } as unknown as Channel
}
