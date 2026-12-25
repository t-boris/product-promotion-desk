// Whose a message is, and what is gone: the product's own replies, deleted messages and removed threads.

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { commentThing, listing, moreStub, postThing, seedChannel, threadJson, type Seeded } from '../../connectors/test-helpers'
import type { StudyRef } from '../../shared/research'
import type { FakeEngine, TestCore } from '../testing/fakes'
import { ResearchRead } from './intake'
import { listingPath, openReplies, repliesCalls, threadPath, threadUrl } from './replies-fixture'

describe('Research linked thread reply collection & clarifications (I-5, REQ-021)', () => {
  let app: TestCore
  let seeded: Seeded
  let engine: FakeEngine
  let ref: StudyRef
  const { repliesView, evidenceView, table, linkThread } = repliesCalls(() => ({ app, seeded, ref }))

  beforeEach(async () => { ({ app, seeded, engine, ref } = await openReplies()) })
  afterEach(async () => { await app.core.shutdown() })

  it('distinguishes a deleted account from a deleted message, even with a contradictory comment count', async () => {
    const one = commentThing({ id: 'c1', postId: 'abc', author: 'buyer_a', body: 'We hired a team in Miami.' })
    const two = commentThing({ id: 'c2', postId: 'abc', author: 'buyer_b', body: 'We made our own decorations.' })
    await linkThread('maria_vivaa', [one, two])
    await app.core.router.call('research.replies.refresh', ref)
    seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'maria_vivaa', numComments: 3 }, [
      commentThing({ id: 'c1', postId: 'abc', author: '[deleted]', body: 'We hired a team in Miami.' }),
      commentThing({ id: 'c2', postId: 'abc', author: '[deleted]', body: '[deleted]' })
    ]))
    await app.core.router.call('research.replies.refresh', ref)
    const messages = table('research_thread_messages')
    expect(messages.find((message) => message.message_external_id === 't1_c1')?.state).toBe('active')
    expect(messages.find((message) => message.message_external_id === 't1_c2')?.state).toBe('deleted')
    expect((await repliesView()).threads[0]).toMatchObject({ incompleteLastRead: true, activeMessages: 1, storyCount: 2 })
    expect((await evidenceView()).items.filter((item) => item.counts)).toHaveLength(1)
  })

  it('keeps durable own reply identity after unlinking a shared login and avoids unrelated platform identity collisions', async () => {
    const other = seedChannel(app, { target: 'r/other', identity: 'visitor' })
    const channelId = other.channel.id
    app.core.db.prepare('UPDATE channels SET product_id = ? WHERE id = ?').run(ref.productId, channelId)
    app.core.db.prepare("UPDATE accounts SET platform = 'instagram' WHERE id = ?").run(other.accountId)
    app.core.db.prepare("UPDATE channels SET platform = 'instagram' WHERE id = ?").run(channelId)
    await linkThread('maria_vivaa', [commentThing({ id: 'c1', postId: 'abc', author: 'visitor', body: 'We paid $250 for decorations.' })])
    await app.core.router.call('research.replies.refresh', ref)
    expect((await evidenceView()).items.filter((item) => item.counts)).toHaveLength(1)
    app.core.db.prepare("UPDATE accounts SET platform = 'reddit' WHERE id = ?").run(other.accountId)
    app.core.db.prepare("UPDATE channels SET platform = 'reddit' WHERE id = ?").run(channelId)
    await app.core.router.call('research.replies.refresh', ref)
    expect((await evidenceView()).items.filter((item) => item.counts)).toHaveLength(0)
    app.core.db.prepare('UPDATE channels SET product_id = ? WHERE id = ?').run(other.productId, channelId)
    await app.core.router.call('research.replies.refresh', ref)
    expect((await evidenceView()).items.filter((item) => item.counts)).toHaveLength(0)
    expect(table('research_thread_messages')[0]?.is_own).toBe(1)
  })

  // R122: a message that turns out to be the product's own is not a new reply.
  it('takes a message recognised as the product\'s own out of the new-reply numbers of the thread and of the study', async () => {
    await linkThread('maria_vivaa', [
      commentThing({ id: 'c1', postId: 'abc', author: 'buyer_a', body: 'We paid $250 for a setup crew.' }),
      commentThing({ id: 'c2', postId: 'abc', author: 'later_login', body: 'Happy to answer questions about our service.' })
    ])
    const first = await app.core.router.call('research.replies.refresh', ref)
    expect(first.threads[0]).toMatchObject({ newReplies: 2, uniqueMessages: 2, ownMessages: 0 })
    expect((await app.core.router.call('research.get', ref)).newReplies).toBe(2)
    const other = seedChannel(app, { target: 'r/other', identity: 'later_login' })
    app.core.db.prepare('UPDATE channels SET product_id = ? WHERE id = ?').run(ref.productId, other.channel.id)
    const second = await app.core.router.call('research.replies.refresh', ref)
    expect(second.threads[0]).toMatchObject({ newReplies: 1, uniqueMessages: 1, ownMessages: 1 })
    expect((await app.core.router.call('research.get', ref)).newReplies).toBe(1)
    expect((await app.core.router.call('research.list', { productId: ref.productId })).find((study) => study.id === ref.studyId)?.newReplies).toBe(1)
    // Once, not again on every read; and never below zero.
    expect((await app.core.router.call('research.replies.refresh', ref)).threads[0]).toMatchObject({ newReplies: 1 })
    app.core.db.prepare('UPDATE research_linked_threads SET new_replies = 0').run()
    app.core.db.prepare('UPDATE research_studies SET new_replies = 0').run()
    app.core.services.researchEvidence!.observeOwn(ref, 'https://reddit.com/comments/abc/_/c1')
    expect((await repliesView()).threads[0]).toMatchObject({ newReplies: 0, ownMessages: 2 })
    expect((await app.core.router.call('research.get', ref)).newReplies).toBe(0)
  })

  it('takes a message that another reader recognised as the product\'s own out of the new-reply numbers', async () => {
    await linkThread('maria_vivaa', [
      commentThing({ id: 'c1', postId: 'abc', author: 'buyer_a', body: 'We paid $250 for a setup crew.' }),
      commentThing({ id: 'c2', postId: 'abc', author: 'buyer_b', body: 'We made our own decorations.' })
    ])
    await app.core.router.call('research.replies.refresh', ref)
    app.core.services.researchEvidence!.observeOwn(ref, 'https://reddit.com/comments/abc/_/c2')
    expect((await repliesView()).threads[0]).toMatchObject({ newReplies: 1, uniqueMessages: 1, ownMessages: 1 })
    expect((await app.core.router.call('research.get', ref)).newReplies).toBe(1)
  })

  it('rejects an older pending extraction after a connected search observes thread removal', async () => {
    const comments = [commentThing({ id: 'c1', author: 'buyer', body: 'We paid $250 for setup in Miami.' })]
    await linkThread('another_parent', comments)
    let started!: () => void
    let release!: (answer: string) => void
    const ready = new Promise<void>((resolve) => { started = resolve })
    engine.on('research.replies.extract', () => {
      started()
      return new Promise<string>((resolve) => { release = resolve })
    })
    const pending = app.core.router.call('research.replies.refresh', ref)
    await ready
    seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'another_parent', removedByCategory: 'moderator' }, []))
    const { plan } = await app.core.router.call('research.search', ref)
    const result = await app.core.router.call('research.search.run', { ...ref, version: 1, plan: { ...plan, web: false, links: [{ url: threadUrl, channelId: seeded.channel.id }] } })
    expect(result.results[0]?.status).toBe('removed')
    release(JSON.stringify({ stories: [{
      index: 0, summary: 'A parent purchased assistance.', relevance: 'Past experience', region: 'Miami', quote: '',
      situation: 'Celebration', difficulty: '', action: 'Hired assistance', outcome: 'Finished', spending: '$250',
      payment: 'paid', price: '$250', scenario: 'purchase', theme: '', stances: []
    }] }))
    await pending
    expect((await repliesView()).threads[0]).toMatchObject({ threadState: 'removed', lastErrorKind: 'removed', activeMessages: 0 })
    expect((await app.core.router.call('research.analysis', ref)).current.sample.payment.paid.evidenceIds).toEqual([])
  })

  it('retains an explicit search-only root deletion reported by standard monitoring', async () => {
    const evidence = app.core.services.researchEvidence!
    const id = evidence.intake(ref, [{ url: threadUrl, origin: 'web_search', summary: 'A family chose an outdoor celebration.',
      source: ResearchRead.seal('We eventually held the party in the park.') }]).added[0]!
    expect((await evidenceView()).items.find((item) => item.id === id)?.counts).toBe(true)
    seeded.page.route(listingPath, listing([postThing({ id: 'abc', selftext: '[deleted]', numComments: 0 })]))
    await app.core.services.monitor!.runChannel(seeded.channel.id, { scheduled: true })
    expect((await evidenceView()).items.find((item) => item.id === id)?.counts).toBe(false)
    expect((await app.core.router.call('research.analysis.recalculate', { ...ref, version: 1 })).current.sample.stories.evidenceIds).toEqual([])
  })

  it('recognizes deleted original threads in scheduled monitoring and retires matching source evidence', async () => {
    const evidence = app.core.services.researchEvidence!
    evidence.intake(ref, [{
      url: threadUrl, origin: 'web_search', summary: 'A family tradeoff from an earlier discussion.',
      source: ResearchRead.seal('We went with a simpler package because it fit our budget.')
    }])
    await linkThread('another_parent', [commentThing({ id: 'c1', author: 'buyer', body: 'We hosted a park picnic.' })])
    await app.core.router.call('research.replies.refresh', ref)
    expect((await evidenceView()).items.filter((item) => item.counts)).toHaveLength(2)
    seeded.page.route(listingPath, listing([postThing({ id: 'abc', author: 'another_parent', selftext: '[deleted]', numComments: 1 })]))
    seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'another_parent', selftext: '[deleted]', numComments: 1 },
      [commentThing({ id: 'c1', author: 'buyer', body: 'We hosted a park picnic.' })]))
    await app.core.services.monitor!.runChannel(seeded.channel.id, { scheduled: true })
    expect((await repliesView()).threads[0]).toMatchObject({ threadState: 'removed', lastErrorKind: 'removed', activeMessages: 0 })
    expect((await evidenceView()).items.every((item) => item.source === 'unverifiable')).toBe(true)
  })

  it('reconciles explicit removal markers discovered during search with linked reply evidence and prior conclusions', async () => {
    const former = app.core.services.researchEvidence!.intake(ref, [{ url: threadUrl, origin: 'web_search', summary: 'Earlier event planning.',
      source: ResearchRead.seal('We arranged a small celebration for our family.') }]).added[0]!
    const comments = [commentThing({ id: 'c1', postId: 'abc', author: 'buyer', body: 'We paid $250 for setup in Miami.' }),
      commentThing({ id: 'c2', postId: 'abc', author: 'buyer', body: 'Thanks for those tips.' })]
    await linkThread('another_parent', comments)
    await app.core.router.call('research.replies.refresh', ref)
    const snapshot = (await app.core.router.call('research.analysis.recalculate', { ...ref, version: 1 })).snapshots[0]
    const replyId = (await repliesView()).threads[0]!.stories[0]!.evidenceId
    const { plan } = await app.core.router.call('research.search', ref)
    const attach = () => app.core.router.call('research.search.run', { ...ref, version: 1, plan: { ...plan, web: false, links: [{ url: threadUrl, channelId: seeded.channel.id }] } })
    engine.on('research.search.extract', JSON.stringify({ finds: [] }))
    seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'another_parent', numComments: 2 }, [
      commentThing({ id: 'c1', postId: 'abc', author: '[deleted]', body: '[deleted]' }), comments[1]
    ]))
    await attach()
    const records = (await evidenceView()).items
    expect(records.find((item) => item.id === replyId)?.counts).toBe(false)
    expect(records.find((item) => item.id === former)?.counts).toBe(true)
    await app.core.router.call('research.replies.refresh', ref)
    expect((await evidenceView()).items.find((item) => item.id === replyId)).toMatchObject({ region: '', counts: true })
    seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'another_parent', removedByCategory: 'moderator' }, []))
    expect((await attach()).results[0]?.status).toBe('removed')
    expect((await repliesView()).threads[0]).toMatchObject({ threadState: 'removed', activeMessages: 0 })
    expect((await evidenceView()).items.every((item) => !item.counts)).toBe(true)
    expect((await app.core.router.call('research.analysis', ref)).snapshots[0]).toEqual(snapshot)
  })

  it('retires a story reclassified as own even when the incomplete read omits a message', async () => {
    const comments = [
      commentThing({ id: 'c1', postId: 'abc', author: 'later_login', body: 'A paid service in Miami.' }),
      commentThing({ id: 'c2', postId: 'abc', author: 'later_login', body: 'A follow-up note.' })
    ]
    await linkThread('maria_vivaa', comments)
    await app.core.router.call('research.replies.refresh', ref)
    expect((await evidenceView()).items.filter((item) => item.counts)).toHaveLength(1)
    const account = seedChannel(app, { target: 'r/other', identity: 'later_login' })
    app.core.db.prepare('UPDATE channels SET product_id = ? WHERE id = ?').run(ref.productId, account.channel.id)
    seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'maria_vivaa', numComments: 2 }, [comments[0], moreStub(['_'])]))
    const view = await app.core.router.call('research.replies.refresh', ref)
    expect(view.threads[0]).toMatchObject({ activeMessages: 0, uniqueMessages: 0, ownMessages: 2, storyCount: 0 })
    expect((await evidenceView()).items.every((item) => !item.counts)).toBe(true)
    const rediscovered = app.core.services.researchEvidence!.intake(ref, [
      { url: threadUrl, origin: 'web_search', summary: 'From an original post.', source: ResearchRead.seal('How did you plan the birthday?') },
      { url: 'https://reddit.com/comments/abc/_/c1', origin: 'web_search', summary: 'From a comment.', source: ResearchRead.seal('A paid service in Miami.') }
    ])
    expect(rediscovered.added).toEqual([])
    expect((await evidenceView()).items.every((item) => !item.counts)).toBe(true)
  })
})
