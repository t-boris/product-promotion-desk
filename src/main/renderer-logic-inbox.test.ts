// The rules of the Inbox: where a problem is fixed, the Decide list and the Fix list.
// The renderer has no test runner of its own (see renderer-logic.test.ts), so these rules are tested from here.

import { describe, expect, it } from 'vitest'
import type { AttentionItem, Channel, OpportunityCard, OpportunityState, Product } from '../shared/types'
import { fixLinkFor } from '../renderer/src/pages/attention-links'
import { INBOX_GROUPS, ROW_EXCERPT, displayOrder, effectiveSelection, fixItemsFor, groupOf, inboxSections, moveSelection, needsDecision, newestFirst, rememberSeen, relativeTime, rowExcerpt, rowSummary, selectionAfterAction, selectionAfterDismiss, waitingElsewhere } from '../renderer/src/pages/inbox/inbox-groups'

describe('inbox links to where a problem is fixed (DEC-009, DEC-037)', () => {
  const products = [{ id: 'p1', name: 'Natal Mystic' }, { id: 'p2', name: 'Other' }] as Product[]
  const channels = [
    { id: 'c1', productId: 'p1', accountId: 'a1' },
    { id: 'c2', productId: 'p2', accountId: 'a2' }
  ] as Channel[]
  const sources = { channels: [...channels, { id: 'c3', productId: 'p2', accountId: 'legacy' } as Channel], products }
  const item = (refType: AttentionItem['refType'], refId: string): AttentionItem => ({ id: `x:${refId}`, kind: 'login', title: '', detail: '', refType, refId, createdAt: '2026-11-08T00:00:00.000Z' })

  it('sends a channel problem to that product\'s Channels screen', () => {
    expect(fixLinkFor(item('channel', 'c2'), sources)).toEqual({ href: '#/channels?product=p2', label: 'Open Other channels', productName: 'Other' })
    // A trial that is over is answered where its numbers are: the channel's Results tab.
    expect(fixLinkFor({ ...item('channel', 'c2'), id: 'trial:c2', kind: 'question' }, sources)).toEqual({ href: '#/channels/c2/results?product=p2', label: 'Open the trial', productName: 'Other' })
  })

  it('sends a sign-in problem to the account it names in the Accounts section, and names the products that use it (DEC-015, BUG-043)', () => {
    expect(fixLinkFor(item('account', 'a1'), sources)).toEqual({ href: '#/accounts/a1', label: 'Open Accounts', productName: 'Natal Mystic' })
    expect(fixLinkFor(item('account', 'legacy'), sources)).toEqual({ href: '#/accounts/legacy', label: 'Open Accounts', productName: 'Other' })
  })

  it('names every product that uses a shared account, and none for an account nothing uses', () => {
    const shared = { ...sources, channels: [...sources.channels, { id: 'c4', productId: 'p1', accountId: 'legacy' } as Channel] }
    expect(fixLinkFor(item('account', 'legacy'), shared)).toMatchObject({ productName: 'Other, Natal Mystic' })
    expect(fixLinkFor(item('account', 'unused'), sources)).toEqual({ href: '#/accounts/unused', label: 'Open Accounts', productName: null })
  })

  it('falls back to Setup when the product cannot be resolved, and has no link for decisions', () => {
    expect(fixLinkFor(item('channel', 'gone'), sources)).toEqual({ href: '#/setup', label: 'Open Setup', productName: null })
    expect(fixLinkFor(item('opportunity', 'o1'), sources)).toBeNull()
    expect(fixLinkFor(item('action', 'x1'), sources)).toBeNull()
  })

  it('opens Setup of the product itself for product items', () => {
    expect(fixLinkFor(item('product', 'p1'), sources)).toEqual({ href: '#/setup?product=p1', label: 'Open Setup', productName: 'Natal Mystic' })
  })
})

describe('the Decide list of the Inbox (DEC-037)', () => {
  const card = (id: string, state: OpportunityState, kind: 'reply' | 'standalone' = 'reply', extra: Record<string, unknown> = {}) =>
    ({
      opportunity: { id, state, kind, productId: 'p1', updatedAt: '2026-11-15T10:00:00.000Z', reason: '', ...extra },
      channelTarget: 'r/test',
      comment: kind === 'reply' ? { author: 'u/anna', body: 'How  does it\nsync across devices?' } : null,
      discussion: null,
      draft: kind === 'standalone' ? { title: 'Release notes', text: 'What is new in version two of the app.' } : null
    }) as unknown as OpportunityCard

  it('groups an item by what it is: a reply, a post, a question the AI asked, a result to confirm', () => {
    expect(groupOf(card('a', 'awaiting_approval'))).toBe('replies')
    expect(groupOf(card('b', 'draft', 'standalone'))).toBe('posts')
    expect(groupOf(card('c', 'needs_user'))).toBe('questions')
    expect(groupOf(card('d', 'needs_user', 'standalone'))).toBe('questions')
    expect(groupOf(card('e', 'unknown_result', 'standalone'))).toBe('results')
    expect(groupOf(card('f', 'ready'))).toBe('replies')
    expect(INBOX_GROUPS.map((g) => g.label)).toEqual(['Replies', 'Posts', 'Questions from the AI', 'Results to confirm'])
  })

  it('an item needs a decision in the states the attention list is made of', () => {
    const waiting: OpportunityState[] = ['awaiting_approval', 'ready', 'draft', 'needs_user', 'unknown_result']
    for (const state of ['discovered', 'analyzing', 'awaiting_approval', 'ready', 'sending', 'confirmed', 'draft', 'needs_user', 'no_reply', 'deferred', 'cancelled', 'error', 'unknown_result'] as OpportunityState[]) {
      expect(needsDecision(state)).toBe(waiting.includes(state))
    }
  })

  it('lists the newest first, once each', () => {
    const items = [
      { refId: 'old', createdAt: '2026-11-15T08:00:00.000Z' },
      { refId: 'new', createdAt: '2026-11-15T12:00:00.000Z' },
      { refId: 'new', createdAt: '2026-11-15T11:00:00.000Z' },
      { refId: 'tie-b', createdAt: '2026-11-15T09:00:00.000Z' },
      { refId: 'tie-a', createdAt: '2026-11-15T09:00:00.000Z' }
    ]
    expect(newestFirst(items)).toEqual(['new', 'tie-a', 'tie-b', 'old'])
    expect(newestFirst([])).toEqual([])
  })

  it('freezes the order while the owner works: what appeared stays where it first appeared, new things come after', () => {
    const first = rememberSeen([], [{ id: 'b', group: 'replies' }, { id: 'a', group: 'posts' }])
    expect(first.map((row) => row.id)).toEqual(['b', 'a'])
    // Something newer arrives, and the ones seen change their group and their rank: nothing moves.
    const later = rememberSeen(first, [{ id: 'n', group: 'replies' }, { id: 'a', group: 'replies' }, { id: 'b', group: 'questions' }])
    expect(later).toEqual([{ id: 'b', group: 'replies' }, { id: 'a', group: 'posts' }, { id: 'n', group: 'replies' }])
    // Nothing new: the same rows, as a copy.
    expect(rememberSeen(later, [{ id: 'a', group: 'posts' }])).toEqual(later)
    // A dismissed row that waits again comes back after the others.
    expect(rememberSeen(later.filter((row) => row.id !== 'b'), [{ id: 'b', group: 'replies' }]).map((row) => row.id)).toEqual(['a', 'n', 'b'])
  })

  it('shows the groups in a fixed order with their rows in the frozen order, and leaves empty groups out', () => {
    const rows = [
      { id: 'r1', group: 'replies' as const },
      { id: 'q1', group: 'questions' as const },
      { id: 'p1', group: 'posts' as const },
      { id: 'r2', group: 'replies' as const }
    ]
    const sections = inboxSections(rows)
    expect(sections.map((s) => [s.id, s.ids])).toEqual([
      ['replies', ['r1', 'r2']],
      ['posts', ['p1']],
      ['questions', ['q1']]
    ])
    expect(displayOrder(sections)).toEqual(['r1', 'r2', 'p1', 'q1'])
    expect(inboxSections([])).toEqual([])
    expect(displayOrder([])).toEqual([])
  })

  it('the arrow keys move one row and stop at the ends; with nothing selected the first row is the start', () => {
    const order = ['a', 'b', 'c']
    expect(moveSelection(order, 'a', 1)).toBe('b')
    expect(moveSelection(order, 'b', -1)).toBe('a')
    expect(moveSelection(order, 'a', -1)).toBe('a')
    expect(moveSelection(order, 'c', 1)).toBe('c')
    expect(moveSelection(order, null, 1)).toBe('a')
    expect(moveSelection(order, 'gone', -1)).toBe('a')
    expect(moveSelection([], 'a', 1)).toBeNull()
  })

  it('after an action the next row that still waits is shown; failing that the one above; failing that the acted one stays', () => {
    const order = ['a', 'b', 'c', 'd']
    expect(selectionAfterAction(order, 'b', new Set(['a', 'c', 'd']))).toBe('c')
    // The next row is already settled: the one after it that waits.
    expect(selectionAfterAction(order, 'b', new Set(['a', 'd']))).toBe('d')
    // Nothing waits below: the nearest one above.
    expect(selectionAfterAction(order, 'd', new Set(['a', 'b', 'c']))).toBe('c')
    expect(selectionAfterAction(order, 'c', new Set(['a', 'b']))).toBe('b')
    // Nothing else waits: its own result stays on screen until it is dismissed.
    expect(selectionAfterAction(order, 'b', new Set())).toBe('b')
    expect(selectionAfterAction(order, 'b', new Set(['b']))).toBe('b')
    // An acted row that is not listed stays as it is.
    expect(selectionAfterAction(order, 'zzz', new Set(['a']))).toBe('zzz')
  })

  it('after a dismiss the row that took its place is shown, else the one above, else none', () => {
    const order = ['a', 'b', 'c']
    expect(selectionAfterDismiss(order, 'a')).toBe('b')
    expect(selectionAfterDismiss(order, 'b')).toBe('c')
    expect(selectionAfterDismiss(order, 'c')).toBe('b')
    expect(selectionAfterDismiss(['a'], 'a')).toBeNull()
    expect(selectionAfterDismiss([], 'a')).toBeNull()
    expect(selectionAfterDismiss(order, 'gone')).toBe('a')
  })

  it('the selection is the chosen row while it is listed, else the first row', () => {
    expect(effectiveSelection(['a', 'b'], 'b')).toBe('b')
    expect(effectiveSelection(['a', 'b'], 'gone')).toBe('a')
    expect(effectiveSelection(['a', 'b'], null)).toBe('a')
    expect(effectiveSelection([], 'a')).toBeNull()
  })

  it('a row is the channel, who it is about, 60 characters of the words, how long ago, and a dot', () => {
    expect(rowSummary(card('a', 'awaiting_approval'))).toEqual({ channel: 'r/test', who: 'u/anna', excerpt: 'How does it sync across devices?', at: '2026-11-15T10:00:00.000Z', tone: 'warn' })
    // A post is named by its title and shows its text; with no title it is "New post".
    expect(rowSummary(card('b', 'draft', 'standalone'))).toMatchObject({ who: 'Release notes', excerpt: 'What is new in version two of the app.', tone: '' })
    expect(rowSummary({ ...card('c', 'draft', 'standalone'), draft: { title: null, text: 'x' } } as unknown as OpportunityCard).who).toBe('New post')
    // A question of the AI shows what it asks.
    expect(rowSummary(card('d', 'needs_user', 'reply', { reason: 'Which plan should I name?' }))).toMatchObject({ excerpt: 'Which plan should I name?', tone: 'warn' })
    expect(rowSummary(card('e', 'unknown_result', 'standalone')).tone).toBe('bad')
    expect(rowSummary(card('f', 'ready')).tone).toBe('good')
  })

  it('cuts an excerpt at 60 characters on one line, with an ellipsis, and leaves a short one alone', () => {
    expect(ROW_EXCERPT).toBe(60)
    expect(rowExcerpt('short')).toBe('short')
    expect(rowExcerpt('a'.repeat(60))).toBe('a'.repeat(60))
    const cut = rowExcerpt(`${'word '.repeat(30)}`)
    expect(cut.length).toBeLessThanOrEqual(60)
    expect(cut.endsWith('…')).toBe(true)
    expect(rowExcerpt('  two\n\nlines   here  ')).toBe('two lines here')
    expect(rowExcerpt('')).toBe('')
  })

  it('says how long ago in the fewest words', () => {
    const now = new Date('2026-11-15T12:00:00.000Z')
    const ago = (ms: number) => new Date(now.getTime() - ms).toISOString()
    expect(relativeTime(ago(20_000), now)).toBe('just now')
    expect(relativeTime(ago(5 * 60_000), now)).toBe('5 min ago')
    expect(relativeTime(ago(3 * 3_600_000), now)).toBe('3 h ago')
    expect(relativeTime(ago(2 * 86_400_000), now)).toBe('2 d ago')
    expect(relativeTime(ago(40 * 86_400_000), now)).toBe('2026-10-06')
    expect(relativeTime(ago(-60_000), now)).toBe('just now')
    expect(relativeTime('not a time', now)).toBe('just now')
  })

  it('says which other products have items waiting', () => {
    const waiting = [card('a', 'draft'), { opportunity: { productId: 'p2' } }, { opportunity: { productId: 'p2' } }, { opportunity: { productId: 'p3' } }] as OpportunityCard[]
    expect(waitingElsewhere(waiting, 'p1')).toEqual([{ productId: 'p2', count: 2 }, { productId: 'p3', count: 1 }])
    expect(waitingElsewhere(waiting, 'p2')).toEqual([{ productId: 'p1', count: 1 }, { productId: 'p3', count: 1 }])
    expect(waitingElsewhere([], 'p1')).toEqual([])
  })
})

describe('the Fix list of the Inbox is the current product\'s (DEC-037, DEC-015)', () => {
  const channels = [
    { id: 'c1', productId: 'p1', accountId: 'a1' },
    { id: 'c2', productId: 'p2', accountId: 'a2' },
    { id: 'c3', productId: 'p2', accountId: 'a1' }
  ]
  const accounts = [
    { id: 'a1', productId: 'p1' },
    { id: 'a2', productId: 'p2' },
    { id: 'shared', productId: null }
  ]
  const item = (refType: AttentionItem['refType'], refId: string): AttentionItem => ({ id: `x:${refType}:${refId}`, kind: 'connection', title: '', detail: '', refType, refId, createdAt: '2026-11-15T00:00:00.000Z' })
  const ids = (items: AttentionItem[], productId: string) => fixItemsFor(items, productId, { channels, accounts }).map((i) => i.id)

  it('keeps the channels of the product and drops the other products\'', () => {
    const items = [item('channel', 'c1'), item('channel', 'c2')]
    expect(ids(items, 'p1')).toEqual(['x:channel:c1'])
    expect(ids(items, 'p2')).toEqual(['x:channel:c2'])
  })

  it('keeps a problem about a channel that is gone: hiding it would hide a real item', () => {
    expect(ids([item('channel', 'gone')], 'p1')).toEqual(['x:channel:gone'])
  })

  it('keeps the product item of the product only', () => {
    expect(ids([item('product', 'p1'), item('product', 'p2')], 'p1')).toEqual(['x:product:p1'])
  })

  it('keeps accounts that belong to no product, and accounts made for the product', () => {
    expect(ids([item('account', 'shared'), item('account', 'a1'), item('account', 'unknown')], 'p1')).toEqual(['x:account:shared', 'x:account:a1', 'x:account:unknown'])
  })

  it('keeps an account made for another product while a channel of this product uses it, and drops it otherwise', () => {
    // a1 was made for p1, but p2's channel c3 uses it.
    expect(ids([item('account', 'a1')], 'p2')).toEqual(['x:account:a1'])
    // a2 was made for p2 and no channel of p1 uses it.
    expect(ids([item('account', 'a2')], 'p1')).toEqual([])
  })

  it('never lists a decision, and keeps what has no product to be scoped by', () => {
    expect(ids([item('opportunity', 'o1'), item('action', 'x1')], 'p1')).toEqual(['x:action:x1'])
  })
})
