// The Posts screen's rules (list, filter, search, sort) live in src/renderer/src/pages/posts/*; the renderer has no test
// runner of its own, and these modules import only src/shared, so they are tested from here. The calendar: posts-calendar.test.ts.

import { describe, expect, it } from 'vitest'
import { plannedTimeNote } from '../renderer/src/pages/posts/planned-note'
import { selectionAfterDismiss } from '../renderer/src/pages/inbox/inbox-groups'
import { attentionOf, buildPostRows, matchesFilter, postStateOf, sortRows, stateCounts, titleOf, visibleRows, type PostFilter, type PostRow } from '../renderer/src/pages/posts/posts-filter'
import { calendarEntries, offsetOn, plannedTimeOn } from '../renderer/src/pages/posts/posts-calendar'
import { card, group, picture, type CardSeed } from './posts-fixture'

const all: PostFilter = { state: 'all', channelId: null, query: '' }

describe('postStateOf', () => {
  it('names the state a post is in for the filter', () => {
    expect(postStateOf('draft', null)).toBe('draft')
    expect(postStateOf('awaiting_approval', null)).toBe('draft')
    expect(postStateOf('ready', null)).toBe('approved')
    expect(postStateOf('ready', '2026-11-09T10:00:00.000Z')).toBe('scheduled')
    expect(postStateOf('sending', null)).toBe('approved')
    expect(postStateOf('unknown_result', null)).toBe('approved')
    expect(postStateOf('confirmed', null)).toBe('sent')
    expect(postStateOf('cancelled', null)).toBe('deleted')
  })
  it('keeps a post that needs the owner among the drafts, and says why', () => {
    for (const state of ['needs_user', 'error', 'no_reply', 'deferred', 'discovered', 'analyzing'] as const) expect(postStateOf(state, null)).toBe('draft')
    expect(attentionOf('needs_user')).toBe('Needs you')
    expect(attentionOf('error')).toBe('Failed')
    expect(attentionOf('unknown_result')).toBe('Result unknown')
    expect(attentionOf('draft')).toBeNull()
  })
})

describe('titleOf', () => {
  it('prefers the title, then the first line of the text, cut to a row', () => {
    expect(titleOf(card({ id: 'a', title: '  Launch day  ' }))).toBe('Launch day')
    expect(titleOf(card({ id: 'a', text: '\n\n  First line\nSecond' }))).toBe('First line')
    const long = titleOf(card({ id: 'a', text: 'x'.repeat(200) }))
    expect(long).toHaveLength(80)
    expect(long.endsWith('…')).toBe(true)
    // A line of exactly 80 characters is not cut; one of 81 is.
    expect(titleOf(card({ id: 'a', text: 'y'.repeat(80) }))).toBe('y'.repeat(80))
    expect(titleOf(card({ id: 'a', text: 'y'.repeat(81) }))).toBe(`${'y'.repeat(79)}…`)
  })
  it('names a picture post and an empty draft', () => {
    expect(titleOf(card({ id: 'a', text: '', attachments: [picture('p.png')] }))).toBe('Picture post')
    expect(titleOf(card({ id: 'a', text: '  ' }))).toBe('Empty draft')
  })
})

describe('buildPostRows', () => {
  it('makes a row of each post and of each group, and lists a group once', () => {
    const v1 = card({ id: 'g1-a', groupId: 'g1', channelId: 'c1', target: 'r/alpha' })
    const v2 = card({ id: 'g1-b', groupId: 'g1', channelId: 'c2', target: '@beta', platform: 'instagram', state: 'ready' })
    const single = card({ id: 's1' })
    const rows = buildPostRows([v1, v2, single], [group('g1', [v1, v2])])
    expect(rows.map((r) => [r.id, r.kind])).toEqual([['g1', 'group'], ['s1', 'post']])
    const g = rows[0]
    expect(g.channelIds).toEqual(['c1', 'c2'])
    expect(g.platforms).toEqual(['reddit', 'instagram'])
    expect(g.targets).toEqual(['r/alpha', '@beta'])
    expect(g.states).toEqual(['draft', 'approved'])
    expect(g.state).toBe('draft')
  })
  it('lists a version of a group that is not in the group any more (deleted) by itself, so that the record is kept', () => {
    const live = card({ id: 'a', groupId: 'g1' })
    const gone = card({ id: 'b', groupId: 'g1', state: 'cancelled' })
    const rows = buildPostRows([live, gone], [group('g1', [live])])
    expect(rows.map((r) => r.id)).toEqual(['g1', 'b'])
    expect(rows[1].state).toBe('deleted')
  })
  it('leaves out replies and empty groups', () => {
    const reply = card({ id: 'r' })
    ;(reply.opportunity as { kind: string }).kind = 'reply'
    expect(buildPostRows([reply], [group('g', [])])).toEqual([])
  })
  it('shows a group in its least finished state, with the states of every version kept for the filter', () => {
    const rows = buildPostRows([], [group('g', [card({ id: 'a', state: 'confirmed' }), card({ id: 'b', state: 'ready', scheduledAt: '2026-11-20T10:00:00.000Z' })])])
    expect(rows[0].state).toBe('scheduled')
    expect(rows[0].states).toEqual(['sent', 'scheduled'])
    expect(rows[0].scheduledAt).toBe('2026-11-20T10:00:00.000Z')
  })
  it('takes the thumbnail from the first picture, the attention from the first version that needs the owner and the newest update', () => {
    const rows = buildPostRows([], [group('g', [card({ id: 'a', attachments: [picture('one.png')], updatedAt: '2026-11-01T00:00:00.000Z' }), card({ id: 'b', state: 'error', attachments: [picture('two.png')], updatedAt: '2026-11-05T00:00:00.000Z' })])])
    expect(rows[0].thumbnail?.name).toBe('one.png')
    expect(rows[0].attention).toBe('Failed')
    expect(rows[0].updatedAt).toBe('2026-11-05T00:00:00.000Z')
  })
  it('flags a sent post that the site removed afterwards, and no other', () => {
    const removed = buildPostRows([card({ id: 'r', state: 'confirmed', standing: 'removed' })], [])
    expect(removed[0].attention).toBe('Removed')
    expect(removed[0].state).toBe('sent')
    expect(buildPostRows([card({ id: 'l', state: 'confirmed', standing: 'live' })], [])[0].attention).toBeNull()
    expect(buildPostRows([card({ id: 'n', state: 'confirmed' })], [])[0].attention).toBeNull()
    // A send that is not confirmed carries no such flag whatever an earlier look said.
    expect(buildPostRows([card({ id: 'd', state: 'draft', standing: 'removed' })], [])[0].attention).toBeNull()
  })
  it('lets what needs the owner now come before the removed flag in a group', () => {
    const rows = buildPostRows([], [group('g', [card({ id: 'a', state: 'confirmed', standing: 'removed' }), card({ id: 'b', state: 'error' })])])
    expect(rows[0].attention).toBe('Failed')
    const onlyRemoved = buildPostRows([], [group('h', [card({ id: 'c', state: 'confirmed', standing: 'removed' }), card({ id: 'd', state: 'confirmed' })])])
    expect(onlyRemoved[0].attention).toBe('Removed')
  })
  it('reports the time a post was sent, from the send and not from the last edit', () => {
    const rows = buildPostRows([card({ id: 's', state: 'confirmed', completedAt: '2026-11-07T09:00:00.000Z', updatedAt: '2026-11-08T09:00:00.000Z' })], [])
    expect(rows[0].sentAt).toBe('2026-11-07T09:00:00.000Z')
    expect(buildPostRows([card({ id: 'd' })], [])[0].sentAt).toBeNull()
  })
})

describe('matchesFilter', () => {
  const rows = buildPostRows(
    [
      card({ id: 'a', state: 'draft', title: 'Launch day', text: 'We shipped it', target: 'r/alpha', channelId: 'c1' }),
      card({ id: 'b', state: 'confirmed', title: 'Weekly note', text: 'Charts and cards', target: '@beta', channelId: 'c2', platform: 'instagram' }),
      card({ id: 'c', state: 'ready', scheduledAt: '2026-11-20T10:00:00.000Z', text: 'Coming soon', channelId: 'c1' })
    ],
    []
  )
  const idsOf = (filter: PostFilter): string[] => rows.filter((r) => matchesFilter(r, filter)).map((r) => r.id)

  it('filters by state', () => {
    expect(idsOf({ ...all, state: 'all' })).toEqual(['a', 'b', 'c'])
    expect(idsOf({ ...all, state: 'draft' })).toEqual(['a'])
    expect(idsOf({ ...all, state: 'sent' })).toEqual(['b'])
    expect(idsOf({ ...all, state: 'scheduled' })).toEqual(['c'])
    expect(idsOf({ ...all, state: 'approved' })).toEqual([])
    expect(idsOf({ ...all, state: 'deleted' })).toEqual([])
  })
  it('filters by channel', () => {
    expect(idsOf({ ...all, channelId: 'c1' })).toEqual(['a', 'c'])
    expect(idsOf({ ...all, channelId: 'c2' })).toEqual(['b'])
    expect(idsOf({ ...all, channelId: 'nope' })).toEqual([])
  })
  it('finds a post by a word of its title, text or channel, ignoring case, and needs every word', () => {
    expect(idsOf({ ...all, query: 'LAUNCH' })).toEqual(['a'])
    expect(idsOf({ ...all, query: 'charts' })).toEqual(['b'])
    expect(idsOf({ ...all, query: '@beta' })).toEqual(['b'])
    expect(idsOf({ ...all, query: 'weekly cards' })).toEqual(['b'])
    expect(idsOf({ ...all, query: 'weekly shipped' })).toEqual([])
    expect(idsOf({ ...all, query: '   ' })).toEqual(['a', 'b', 'c'])
  })
  it('combines state, channel and search', () => {
    expect(idsOf({ state: 'draft', channelId: 'c1', query: 'shipped' })).toEqual(['a'])
    expect(idsOf({ state: 'sent', channelId: 'c1', query: '' })).toEqual([])
  })
  it('finds a group by its master text and by any of its channels, and under every state one of its versions is in', () => {
    const g = buildPostRows([], [group('g', [card({ id: 'x', state: 'confirmed', channelId: 'c1', target: 'r/alpha', text: 'v1' }), card({ id: 'y', state: 'draft', channelId: 'c2', target: '@beta', text: 'v2' })], { title: null, text: 'Big announcement' })])[0]
    expect(matchesFilter(g, { ...all, query: 'announcement' })).toBe(true)
    expect(matchesFilter(g, { ...all, channelId: 'c2' })).toBe(true)
    expect(matchesFilter(g, { ...all, state: 'sent' })).toBe(true)
    expect(matchesFilter(g, { ...all, state: 'draft' })).toBe(true)
    expect(matchesFilter(g, { ...all, state: 'deleted' })).toBe(false)
  })
})

describe('stateCounts', () => {
  it('counts what each segment would show, with the channel and the search applied but not the state', () => {
    const rows = buildPostRows(
      [card({ id: 'a', channelId: 'c1' }), card({ id: 'b', state: 'confirmed', channelId: 'c1' }), card({ id: 'c', state: 'confirmed', channelId: 'c2' }), card({ id: 'd', state: 'cancelled', channelId: 'c1' })],
      []
    )
    expect(stateCounts(rows, { channelId: null, query: '' })).toEqual({ all: 4, draft: 1, approved: 0, scheduled: 0, sent: 2, deleted: 1 })
    expect(stateCounts(rows, { channelId: 'c1', query: '' })).toEqual({ all: 3, draft: 1, approved: 0, scheduled: 0, sent: 1, deleted: 1 })
  })
})

describe('sortRows', () => {
  const rows = buildPostRows(
    [
      card({ id: 'old', updatedAt: '2026-11-01T00:00:00.000Z', target: 'r/zeta' }),
      card({ id: 'new', updatedAt: '2026-11-08T00:00:00.000Z', target: 'r/alpha' }),
      card({ id: 'soon', state: 'ready', scheduledAt: '2026-11-10T00:00:00.000Z', updatedAt: '2026-11-02T00:00:00.000Z', target: 'r/mid' }),
      card({ id: 'later', state: 'ready', scheduledAt: '2026-11-20T00:00:00.000Z', updatedAt: '2026-11-03T00:00:00.000Z', target: 'r/Beta' })
    ],
    []
  )
  const ids = (list: PostRow[]): string[] => list.map((r) => r.id)
  it('puts the newest first by update', () => {
    expect(ids(sortRows(rows, 'updated'))).toEqual(['new', 'later', 'soon', 'old'])
  })
  it('puts what goes out soonest first, then the rest newest first', () => {
    expect(ids(sortRows(rows, 'planned'))).toEqual(['soon', 'later', 'new', 'old'])
  })
  it('orders by channel name ignoring case, newest first within one channel', () => {
    expect(ids(sortRows(rows, 'channel'))).toEqual(['new', 'later', 'soon', 'old'])
    const two = buildPostRows([card({ id: 'a', updatedAt: '2026-11-01T00:00:00.000Z' }), card({ id: 'b', updatedAt: '2026-11-05T00:00:00.000Z' })], [])
    expect(ids(sortRows(two, 'channel'))).toEqual(['b', 'a'])
  })
  it('orders channels by name without regard to case, and by update when the names are the same', () => {
    const named = buildPostRows([card({ id: 'lower', target: 'r/beta', updatedAt: '2026-11-01T00:00:00.000Z' }), card({ id: 'upper', target: 'r/Beta', updatedAt: '2026-11-05T00:00:00.000Z' })], [])
    expect(ids(sortRows(named, 'channel'))).toEqual(['upper', 'lower'])
  })
  it('does not change the list it is given, and gives equal rows a fixed order', () => {
    const own = buildPostRows([card({ id: 'a', updatedAt: '2026-11-01T00:00:00.000Z' }), card({ id: 'b', updatedAt: '2026-11-09T00:00:00.000Z' }), card({ id: 'c', updatedAt: '2026-11-05T00:00:00.000Z' })], [])
    const before = ids(own)
    expect(ids(sortRows(own, 'updated'))).toEqual(['b', 'c', 'a'])
    expect(ids(own)).toEqual(before)
    const tie = buildPostRows([card({ id: 'b' }), card({ id: 'a' })], [])
    expect(ids(sortRows(tie, 'updated'))).toEqual(['a', 'b'])
    expect(ids(sortRows([...tie].reverse(), 'updated'))).toEqual(['a', 'b'])
  })
  it('puts posts planned for the same time in update order', () => {
    const same = buildPostRows([card({ id: 'x', state: 'ready', scheduledAt: '2026-11-10T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' }), card({ id: 'y', state: 'ready', scheduledAt: '2026-11-10T00:00:00.000Z', updatedAt: '2026-11-05T00:00:00.000Z' })], [])
    expect(ids(sortRows(same, 'planned'))).toEqual(['y', 'x'])
  })
})

describe('visibleRows and the row that takes the place of one that left', () => {
  const rows = buildPostRows([card({ id: 'a', updatedAt: '2026-11-03T00:00:00.000Z' }), card({ id: 'b', state: 'confirmed', updatedAt: '2026-11-02T00:00:00.000Z' }), card({ id: 'c', updatedAt: '2026-11-01T00:00:00.000Z' })], [])
  it('filters, then sorts', () => {
    expect(visibleRows(rows, { ...all, state: 'draft' }, 'updated').map((r) => r.id)).toEqual(['a', 'c'])
  })
  it('moves the selection to the next row when one leaves, else the one before, else nothing', () => {
    const ids = visibleRows(rows, all, 'updated').map((r) => r.id)
    expect(selectionAfterDismiss(ids, 'a')).toBe('b')
    expect(selectionAfterDismiss(ids, 'b')).toBe('c')
    expect(selectionAfterDismiss(ids, 'c')).toBe('b')
    expect(selectionAfterDismiss([ids[0]], 'a')).toBeNull()
    expect(selectionAfterDismiss(ids, 'unknown')).toBe('a')
    expect(selectionAfterDismiss([], 'a')).toBeNull()
  })
})

describe('what the review of Posts found', () => {
  it('gives every version of a group its own calendar entry id, though they share the row', () => {
    const v1 = card({ id: 'g-a', groupId: 'g', channelId: 'c1', target: 'r/alpha', state: 'ready', scheduledAt: '2026-11-20T10:00:00.000Z' })
    const v2 = card({ id: 'g-b', groupId: 'g', channelId: 'c2', target: '@beta', platform: 'instagram', state: 'ready', scheduledAt: '2026-11-20T10:00:00.000Z' })
    const entries = calendarEntries(buildPostRows([v1, v2], [group('g', [v1, v2])]))
    expect(entries.map((e) => e.rowId)).toEqual(['g', 'g'])
    expect(entries.map((e) => e.id).sort()).toEqual(['g-a', 'g-b'])
    expect(new Set(entries.map((e) => e.id)).size).toBe(2)
    // Entries of one moment keep one order whichever way they came, by their own id.
    const reversed = calendarEntries(buildPostRows([v2, v1], [group('g', [v2, v1])]))
    expect(reversed.map((e) => e.id)).toEqual(['g-a', 'g-b'])
  })

  it('treats a draft with a planned time as planned in the list too: its row has the time, so the Planned time sort and the row say so', () => {
    const planned = card({ id: 'p', state: 'draft', scheduledAt: '2026-11-20T10:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' })
    const plain = card({ id: 'q', state: 'draft', updatedAt: '2026-11-05T00:00:00.000Z' })
    const rows = buildPostRows([planned, plain], [])
    expect(rows.find((r) => r.id === 'p')?.scheduledAt).toBe('2026-11-20T10:00:00.000Z')
    expect(rows.find((r) => r.id === 'q')?.scheduledAt).toBeNull()
    expect(sortRows(rows, 'planned').map((r) => r.id)).toEqual(['p', 'q'])
  })

  it('has no planned time on a row that is sent or deleted', () => {
    const sent = card({ id: 's', state: 'confirmed', scheduledAt: '2026-11-20T10:00:00.000Z' })
    const gone = card({ id: 'd', state: 'cancelled', scheduledAt: '2026-11-21T10:00:00.000Z' })
    const rows = buildPostRows([sent, gone], [])
    expect(rows.map((r) => r.scheduledAt)).toEqual([null, null])
  })

  it('takes the planned time of a group from its earliest unsent version', () => {
    const early = card({ id: 'a', groupId: 'g', state: 'draft', scheduledAt: '2026-11-18T10:00:00.000Z' })
    const late = card({ id: 'b', groupId: 'g', state: 'ready', scheduledAt: '2026-11-25T10:00:00.000Z' })
    const done = card({ id: 'c', groupId: 'g', state: 'confirmed', scheduledAt: '2026-11-10T10:00:00.000Z' })
    expect(buildPostRows([], [group('g', [late, early, done])])[0].scheduledAt).toBe('2026-11-18T10:00:00.000Z')
  })

  it('finds the offset of the day itself, so a planned time keeps its hour across a clock change', () => {
    const noon = (y: number, m: number, d: number) => -new Date(y, m - 1, d, 12).getTimezoneOffset()
    expect(offsetOn('2026-03-01')).toBe(noon(2026, 3, 1))
    expect(offsetOn('2026-07-01')).toBe(noon(2026, 7, 1))
    expect(offsetOn('2026-12-31')).toBe(noon(2026, 12, 31))
    // Days after a clock change of the year (in a zone that has one) are not given the offset of the first of their month.
    for (const [date, y, m, d] of [['2026-03-31', 2026, 3, 31], ['2026-04-20', 2026, 4, 20], ['2026-10-31', 2026, 10, 31], ['2026-11-20', 2026, 11, 20]] as const) expect(offsetOn(date)).toBe(noon(y, m, d))
    // Ten in the morning of that day, whichever offset the day has.
    for (const date of ['2026-01-15', '2026-07-15']) {
      const at = new Date(plannedTimeOn(date, offsetOn(date)))
      expect(at.getFullYear()).toBe(Number(date.slice(0, 4)))
      expect(at.getHours()).toBe(10)
      expect(at.getMinutes()).toBe(0)
    }
  })
})

describe('plannedTimeNote', () => {
  it('says nothing when every version took the planned time', () => {
    expect(plannedTimeNote(2, [])).toBeUndefined()
    expect(plannedTimeNote(0, [])).toBeUndefined()
  })

  it('says the post is a draft without the time when no version took it, with each reason once', () => {
    expect(plannedTimeNote(1, ['Not for this channel.'])).toBe('Saved as a draft without the planned time. Not for this channel.')
    expect(plannedTimeNote(2, ['Same.', 'Same.'])).toBe('Saved as a draft without the planned time. Same.')
  })

  it('says how many versions took the time when only some did', () => {
    expect(plannedTimeNote(3, ['Only on my press.'])).toBe('Saved. The planned time is set on 2 of 3 versions; the others stay drafts without it. Only on my press.')
    expect(plannedTimeNote(2, ['A.', 'B.'])).toBe('Saved as a draft without the planned time. A. B.')
  })
})

describe('scheduled comments in Posts (DEC-098)', () => {
  const replyCard = (over: Partial<CardSeed> & { commentAuthor?: string; discussionTitle?: string; findingId?: string | null }) => {
    const base = card(over as CardSeed)
    ;(base.opportunity as { kind: string; findingId?: string | null }).kind = 'reply'
    ;(base.opportunity as { findingId?: string | null }).findingId = over.findingId ?? null
    if (over.commentAuthor) (base as unknown as { comment: { author: string; body: string } }).comment = { author: over.commentAuthor, body: 'Question about charts' }
    if (over.discussionTitle) (base as unknown as { discussion: { title: string } }).discussion = { title: over.discussionTitle }
    return base
  }

  it('includes active scheduled replies (including Feed answers) with kind comment, and leaves out unscheduled, sent or rejected replies', () => {
    const unscheduled = replyCard({ id: 'r-unscheduled', state: 'ready', scheduledAt: null, text: 'Not scheduled' })
    const sent = replyCard({ id: 'r-sent', state: 'confirmed', scheduledAt: '2026-11-20T10:00:00.000Z', text: 'Already out' })
    const rejected = replyCard({ id: 'r-gone', state: 'cancelled', scheduledAt: '2026-11-20T10:00:00.000Z', text: 'Rejected' })
    const scheduled = replyCard({
      id: 'r-sched',
      state: 'ready',
      scheduledAt: '2026-11-21T15:00:00.000Z',
      text: 'Try checking the rising sign first.',
      target: 'r/astrology',
      commentAuthor: 'u/stargazer'
    })
    const feedAnswer = replyCard({
      id: 'r-feed',
      state: 'draft',
      scheduledAt: '2026-11-22T09:00:00.000Z',
      text: 'Great breakdown of house systems.',
      target: 'threads.net/@natal',
      discussionTitle: 'Placidus vs Whole Sign',
      findingId: 'f-1'
    })

    const rows = buildPostRows([unscheduled, sent, rejected, scheduled, feedAnswer], [])
    expect(rows.map((r) => [r.id, r.kind, r.state, r.replyContext])).toEqual([
      ['r-sched', 'comment', 'scheduled', 'Reply to u/stargazer'],
      ['r-feed', 'comment', 'draft', 'Comment on “Placidus vs Whole Sign”']
    ])

    // Searchable by comment text or what it answers, and counted in state filters.
    expect(matchesFilter(rows[0], { state: 'scheduled', channelId: null, query: 'stargazer' })).toBe(true)
    expect(matchesFilter(rows[1], { state: 'draft', channelId: null, query: 'placidus' })).toBe(true)
    expect(stateCounts(rows, { channelId: null, query: '' })).toEqual({ all: 2, draft: 1, approved: 0, scheduled: 1, sent: 0, deleted: 0 })

    // Placed on the calendar with isComment: true on their planned dates.
    const entries = calendarEntries(rows)
    expect(entries).toEqual([
      { id: 'r-sched', rowId: 'r-sched', title: 'Try checking the rising sign first.', target: 'r/astrology', state: 'scheduled', kind: 'planned', isComment: true, at: '2026-11-21T15:00:00.000Z' },
      { id: 'r-feed', rowId: 'r-feed', title: 'Great breakdown of house systems.', target: 'threads.net/@natal', state: 'draft', kind: 'planned', isComment: true, at: '2026-11-22T09:00:00.000Z' }
    ])
  })
})
