// What the AI extracts from the replies: one story for each respondent, kept, extracted again or retired as the replies change.

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { commentThing, listing, moreStub, postThing, threadJson, type Seeded } from '../../connectors/test-helpers'
import type { StudyRef } from '../../shared/research'
import { sha256 } from '../pipeline/util'
import type { FakeEngine, TestCore } from '../testing/fakes'
import { ResearchRead } from './intake'
import { openReplies, repliesCalls, threadPath, threadUrl } from './replies-fixture'

describe('Research linked thread reply collection & clarifications (I-5, REQ-021)', () => {
  let app: TestCore
  let seeded: Seeded
  let engine: FakeEngine
  let ref: StudyRef
  const { questionsView, repliesView, evidenceView, table, linkThread } = repliesCalls(() => ({ app, seeded, ref }))

  beforeEach(async () => { ({ app, seeded, engine, ref } = await openReplies()) })
  afterEach(async () => { await app.core.shutdown() })

  it('keeps metadata-only reply extraction pending instead of guessing a purchase during recalculation', async () => {
    await linkThread('maria_vivaa', [commentThing({ id: 'c1', postId: 'abc', author: 'buyer', body: 'Okay.' })])
    engine.on('research.replies.extract', JSON.stringify({ stories: [] }))
    await app.core.router.call('research.replies.refresh', ref)
    expect(table('research_thread_messages')[0]?.extraction_pending).toBe(1)
    engine.on('research.analysis.label', JSON.stringify({ payment: 'paid', price: '$200', scenario: 'purchase' }))
    const view = await app.core.router.call('research.analysis.recalculate', { ...ref, version: 1 })
    expect(engine.calls.filter((task) => task.label === 'research.analysis.label')).toHaveLength(0)
    expect(view.current.stories[0]).toMatchObject({ labelled: false, awaitingSourceRefresh: true, price: null })
    expect(view.current.sample.payment.paid.evidenceIds).toHaveLength(0)
    expect(view.labelIssue).toBeTruthy()
  })

  it('rejects a manual attachment of an existing grouped reply and keeps the original story unchanged', async () => {
    await linkThread('maria_vivaa', [
      commentThing({ id: 'c1', postId: 'abc', author: 'buyer', body: 'We paid $250 for decorations.' }),
      commentThing({ id: 'c2', postId: 'abc', author: 'buyer', body: 'Everything went well afterward.' })
    ])
    await app.core.router.call('research.replies.refresh', ref)
    const before = (await evidenceView()).items
    await expect(app.core.router.call('research.replies.attachManualLink', {
      ...ref, input: { url: 'https://reddit.com/comments/abc/_/c2', summary: 'New summary', channelId: seeded.channel.id }
    })).rejects.toMatchObject({ code: 'invalid_state' })
    expect((await evidenceView()).items).toEqual(before)
  })

  it('does not revive invalidated grouped facts until a surviving reply is actually read, then removes an edited-away region', async () => {
    const first = commentThing({ id: 'c1', postId: 'abc', author: 'buyer', body: 'We paid $250 in Miami for cleanup and decorations.' })
    const second = commentThing({ id: 'c2', postId: 'abc', author: 'buyer', body: 'We hired a team in Miami to put everything away afterward.' })
    await linkThread('maria_vivaa', [first, second])
    await app.core.router.call('research.replies.refresh', ref)
    const view = (await evidenceView()).items[0]!
    expect(view).toMatchObject({ region: 'Miami', counts: true })
    app.core.services.researchEvidence!.observeRemoval(ref, threadUrl, 't1_c1')
    seeded.page.route(threadPath, [listing([postThing({ id: 'abc', author: 'maria_vivaa', numComments: 1 })]), null])
    await app.core.router.call('research.replies.refresh', ref)
    expect((await evidenceView()).items[0]).toMatchObject({ counts: false })
    seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'maria_vivaa', numComments: 1 }, [second]))
    await app.core.router.call('research.replies.refresh', ref)
    expect((await evidenceView()).items[0]).toMatchObject({ region: 'Miami', counts: true })
    expect((await app.core.router.call('research.analysis', ref)).current.sample.payment.paid.evidenceIds).toEqual([])
    seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'maria_vivaa', numComments: 1 }, [
      commentThing({ id: 'c2', postId: 'abc', author: 'buyer', body: 'We hired a team to take down a large canopy.' })
    ]))
    await app.core.router.call('research.replies.refresh', ref)
    expect((await evidenceView()).items[0]).toMatchObject({ id: view.id, region: '', counts: true })
  })

  // R56: the author's edit of a message that WAS read is applied while the thread stays partial.
  it('applies an edit of a read message while the thread read stays incomplete, carries over what the unread message said, and tries nothing when nothing read changed', async () => {
    const first = commentThing({ id: 'c1', postId: 'abc', author: 'buyer', body: 'We paid $250 in Miami for a setup crew.' })
    const second = commentThing({ id: 'c2', postId: 'abc', author: 'buyer', body: 'We were celebrating a birthday and wanted more time together.' })
    await linkThread('maria_vivaa', [first, second])
    await app.core.router.call('research.replies.refresh', ref)
    const original = (await evidenceView()).items[0]!
    expect(original).toMatchObject({ spending: 'Paid $250', counts: true })
    expect((await app.core.router.call('research.analysis', ref)).current.sample.payment.paid.evidenceIds).toEqual([original.id])
    const extractions = () => engine.calls.filter((task) => task.label === 'research.replies.extract')

    // The same partial read with nothing changed: no extraction is tried, and no extraction failure is shown.
    seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'maria_vivaa', numComments: 2 }, [first, moreStub(['_'])]))
    const calls = extractions().length
    const unchanged = await app.core.router.call('research.replies.refresh', ref)
    expect(unchanged.threads[0]).toMatchObject({ activeMessages: 2, incompleteLastRead: true, lastError: null, lastErrorKind: null })
    expect(extractions()).toHaveLength(calls)

    // c1 is edited; c2 stays behind a stub that cannot be expanded and cannot be read directly either (no answer for it).
    const edited = commentThing({ id: 'c1', postId: 'abc', author: 'buyer', body: 'Actually we held a free park picnic and brought our own supplies.' })
    seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'maria_vivaa', numComments: 2 }, [edited, moreStub(['_'])]))
    const partial = await app.core.router.call('research.replies.refresh', ref)
    expect(partial.threads[0]).toMatchObject({ activeMessages: 2, storyCount: 1, incompleteLastRead: true, lastError: null, lastErrorKind: null })
    expect(extractions()).toHaveLength(calls + 1)
    // The extractor saw the edited message and what the story held before, not the unread message.
    const data = JSON.parse(/<data>\n([\s\S]*?)\n<\/data>/.exec(extractions().at(-1)!.prompt)![1]!) as { stories: { text: string; known?: Record<string, string> }[] }
    expect(data.stories).toHaveLength(1)
    expect(data.stories[0]!.text).toContain('free park picnic')
    expect(data.stories[0]!.text).not.toMatch(/\$250|celebrating a birthday/)
    expect(data.stories[0]!.known).toMatchObject({ summary: original.summary, spending: 'Paid $250' })
    const applied = (await evidenceView()).items[0]!
    expect(applied).toMatchObject({ id: original.id, spending: 'Free', counts: true })
    expect(applied.quote).not.toContain('$250')
    const analysis = (await app.core.router.call('research.analysis', ref)).current
    expect(analysis.sample.payment.paid.evidenceIds).toEqual([])
    expect(analysis.sample.payment.free.evidenceIds).toEqual([original.id])
    expect(app.core.db.prepare('SELECT COUNT(*) AS n FROM research_thread_messages WHERE extraction_pending = 1').get()).toEqual({ n: 0 })

    // A second identical partial read changes nothing and asks the AI nothing.
    const before = JSON.stringify([table('research_evidence'), table('research_story_analysis')])
    const again = await app.core.router.call('research.replies.refresh', ref)
    expect(again.threads[0]).toMatchObject({ activeMessages: 2, incompleteLastRead: true, lastError: null })
    expect(extractions()).toHaveLength(calls + 1)
    expect(JSON.stringify([table('research_evidence'), table('research_story_analysis')])).toBe(before)
  })

  // R121: one respondent is one customer in a study, in however many linked threads they answered.
  describe('one respondent across the linked threads of a study', () => {
    const defUrl = 'https://www.reddit.com/r/test/comments/def/second/'
    const defPath = '/r/test/comments/def.json'
    const inAbc = (author: string, body = 'We paid $250 for a setup crew.') => commentThing({ id: 'c1', postId: 'abc', author, created: 1_760_000_000, body })
    const inDef = (author: string, body = 'Paid $250 again this year for the same crew.') => commentThing({ id: 'd1', postId: 'def', author, created: 1_760_000_500, body })
    const messages = () => table('research_thread_messages') as { message_external_id: string; story_key: string; author_key: string; evidence_id: string; state: string }[]

    async function linkBoth(abc: unknown[], def: unknown[]) {
      await linkThread('maria_vivaa', abc)
      seeded.page.route(defPath, threadJson({ id: 'def', author: 'maria_vivaa', title: 'One more question about birthdays', numComments: def.length }, def))
      const q = await questionsView()
      const target = q.targets[0]!
      await app.core.router.call('research.questions.link', { ...ref, questionVersion: q.questionVersion, channelId: target.channelId, targetKey: target.key, url: defUrl })
    }

    it('counts one story for a respondent who answered in two linked threads, with two messages and two threads', async () => {
      await linkBoth([inAbc('buyer_a')], [inDef('Buyer_A')])
      const view = await app.core.router.call('research.replies.refresh', ref)
      expect(view.threads).toHaveLength(2)
      for (const thread of view.threads) expect(thread).toMatchObject({ uniqueMessages: 1, activeMessages: 1, storyCount: 1, newReplies: 1 })
      expect(new Set(view.threads.map((thread) => thread.stories[0]!.evidenceId)).size).toBe(1)
      expect(new Set(messages().map((message) => message.story_key)).size).toBe(1)
      expect(new Set(messages().map((message) => message.evidence_id)).size).toBe(1)
      const counted = (await evidenceView()).items.filter((item) => item.counts)
      expect(counted).toHaveLength(1)
      const sample = (await app.core.router.call('research.analysis', ref)).current.sample
      expect(sample.stories.evidenceIds).toEqual([counted[0]!.id])
      expect(sample.replies.evidenceIds).toEqual([counted[0]!.id])
      expect(sample.payment.paid.evidenceIds).toEqual([counted[0]!.id])
      expect(sample.messages).toHaveLength(2)
      expect(sample.threads).toHaveLength(2)
      // The second thread's part was added to the story the first thread made: the extractor got what was known of it.
      const prompts = engine.calls.filter((task) => task.label === 'research.replies.extract').map((task) => task.prompt)
      expect(prompts).toHaveLength(2)
      expect(prompts[1]).toContain('"known":{')
      expect(JSON.stringify([table('research_evidence'), messages()])).not.toMatch(/buyer_a/i)

      // Reading both again changes nothing and asks nothing.
      await app.core.router.call('research.replies.refresh', ref)
      expect(engine.calls.filter((task) => task.label === 'research.replies.extract')).toHaveLength(2)
      expect((await evidenceView()).items.filter((item) => item.counts)).toHaveLength(1)
      expect((await app.core.router.call('research.get', ref)).newReplies).toBe(2)
    })

    it('keeps two respondents apart, and one respondent with two messages in one thread is still one story', async () => {
      await linkBoth([inAbc('buyer_a'), commentThing({ id: 'c2', postId: 'abc', author: 'buyer_a', created: 1_760_000_100, body: 'It took the crew two hours.' })], [inDef('buyer_b')])
      const view = await app.core.router.call('research.replies.refresh', ref)
      expect(view.threads.map((thread) => [thread.externalId, thread.uniqueMessages, thread.storyCount]).sort()).toEqual([['t3_abc', 2, 1], ['t3_def', 1, 1]])
      const sample = (await app.core.router.call('research.analysis', ref)).current.sample
      expect(sample.stories.evidenceIds).toHaveLength(2)
      expect(sample.messages).toHaveLength(3)
      expect(sample.threads).toHaveLength(2)
    })

    it('brings rows keyed per thread by an earlier version under one respondent on the next read', async () => {
      // Two stories as an earlier version kept them: the same person in two threads, each under a key of its thread.
      await linkBoth([inAbc('buyer_a')], [inDef('someone_else')])
      await app.core.router.call('research.replies.refresh', ref)
      expect((await evidenceView()).items.filter((item) => item.counts)).toHaveLength(2)
      const legacy = (thread: string) => sha256(`${ref.studyId}:${thread}:buyer_a`).slice(0, 32)
      for (const [id, thread] of [['t1_c1', 't3_abc'], ['t1_d1', 't3_def']] as const) {
        app.core.db.prepare('UPDATE research_thread_messages SET author_key = ?, story_key = ? WHERE message_external_id = ?').run(legacy(thread), legacy(thread), id)
      }
      seeded.page.route(defPath, threadJson({ id: 'def', author: 'maria_vivaa', numComments: 1 }, [inDef('Buyer_A')]))
      const before = (await app.core.router.call('research.analysis', ref)).current.sample
      expect(before.stories.evidenceIds).toHaveLength(2)
      expect(before.payment.paid.evidenceIds).toHaveLength(2)

      await app.core.router.call('research.replies.refresh', ref)
      const key = sha256(`${ref.studyId}:buyer_a`).slice(0, 32)
      expect(messages().map((message) => [message.author_key, message.story_key])).toEqual([[key, key], [key, key]])
      expect(new Set(messages().map((message) => message.evidence_id)).size).toBe(1)
      const counted = (await evidenceView()).items.filter((item) => item.counts)
      expect(counted).toHaveLength(1)
      expect(counted[0]!.id).toBe(messages()[0]!.evidence_id)
      const after = (await app.core.router.call('research.analysis', ref)).current.sample
      expect(after.stories.evidenceIds).toEqual([counted[0]!.id])
      expect(after.payment.paid.evidenceIds).toEqual([counted[0]!.id])
      expect(after.messages).toHaveLength(2)
      expect(after.threads).toHaveLength(2)
      // The record that was merged away stays on the list, marked, and supports nothing.
      expect((await evidenceView()).items).toHaveLength(2)
      // Stable afterwards.
      const calls = engine.calls.length
      await app.core.router.call('research.replies.refresh', ref)
      expect(engine.calls.length).toBe(calls)
      expect((await evidenceView()).items.filter((item) => item.counts)).toHaveLength(1)
    })

    it('keeps the story while one of its threads still holds a message of it, and extracts it again from what is left', async () => {
      // An extractor that, as asked, keeps what was known of the parts it was not given.
      engine.scripts.set('research.replies.extract', (task) => {
        const data = JSON.parse(/<data>\n([\s\S]*?)\n<\/data>/.exec(task.prompt)![1]!) as { stories: { index: number; text: string; known?: { spending: string } }[] }
        return JSON.stringify({ stories: data.stories.map((story) => {
          const paid = `${story.text} ${story.known?.spending ?? ''}`.includes('$250')
          const free = !paid && story.text.includes('free')
          return {
            index: story.index, summary: 'A family described how the celebration went.', relevance: 'Past experience.', quote: '', region: null, names: [],
            situation: 'Birthday', difficulty: '', action: '', outcome: '', spending: paid ? 'Paid $250' : free ? 'Free' : '',
            payment: paid ? 'paid' : free ? 'free' : 'no_data', price: paid ? '$250' : '', scenario: 'other', theme: 'Party', stances: []
          }
        }) })
      })
      await linkBoth([inAbc('buyer_a', 'We simplified ours to a free park picnic.')], [inDef('buyer_a')])
      await app.core.router.call('research.replies.refresh', ref)
      const story = (await evidenceView()).items.find((item) => item.counts)!
      expect((await app.core.router.call('research.analysis', ref)).current.sample.payment.paid.evidenceIds).toEqual([story.id])
      // The message that spoke of paying is deleted in its thread.
      seeded.page.route(defPath, threadJson({ id: 'def', author: 'maria_vivaa', numComments: 1 }, [commentThing({ id: 'd1', postId: 'def', author: '[deleted]', body: '[deleted]' })]))
      await app.core.router.call('research.replies.refresh', ref)
      const kept = (await evidenceView()).items.find((item) => item.id === story.id)!
      expect(kept).toMatchObject({ source: 'verifiable', counts: true, spending: 'Free' })
      const sample = (await app.core.router.call('research.analysis', ref)).current.sample
      expect(sample.stories.evidenceIds).toEqual([story.id])
      expect(sample.payment.paid.evidenceIds).toEqual([])
      expect(sample.messages).toHaveLength(1)
      expect(sample.threads).toHaveLength(1)
      // And when the last message goes, the story supports nothing.
      seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'maria_vivaa', numComments: 1 }, [commentThing({ id: 'c1', postId: 'abc', author: '[deleted]', body: '[deleted]' })]))
      await app.core.router.call('research.replies.refresh', ref)
      expect((await evidenceView()).items.find((item) => item.id === story.id)).toMatchObject({ source: 'unverifiable', counts: false })
    })
  })

  // R114: without an extraction nobody chose an excerpt, so the opening of a raw reply is not kept as one.
  it('keeps no quote of a reply whose extraction failed', async () => {
    // Long enough that its opening is well under the share of a message a chosen excerpt may be.
    const body = `We paid $250 for a setup crew and it was the first party where I could sit down with the other parents. ${'After that we compared three more venues and kept notes on what each one charged for cleaning. '.repeat(5)}`
    app.core.settings.updateApp({ engineId: null })
    await linkThread('maria_vivaa', [commentThing({ id: 'c1', postId: 'abc', author: 'buyer_a', body })])
    const view = await app.core.router.call('research.replies.refresh', ref)
    expect(view.threads[0]).toMatchObject({ lastErrorKind: 'failed' })
    const rows = app.core.db.prepare('SELECT quote FROM research_evidence').all() as { quote: string }[]
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((row) => row.quote === '')).toBe(true)
    expect(JSON.stringify(app.core.db.prepare('SELECT * FROM research_evidence').all())).not.toContain('sit down with the other parents')
  })

  // R123: what is shown as the current error is the state of the last read.
  it('drops an earlier access error after a successful read, and keeps only a real extraction failure', async () => {
    const one = commentThing({ id: 'c1', postId: 'abc', author: 'buyer_a', body: 'We paid $250 for a setup crew.' })
    const two = commentThing({ id: 'c2', postId: 'abc', author: 'buyer_a', body: 'It was a birthday at home.' })
    await linkThread('maria_vivaa', [one, two])
    await app.core.router.call('research.replies.refresh', ref)
    seeded.page.route(threadPath, {}, 500)
    const failed = await app.core.router.call('research.replies.refresh', ref)
    expect(failed.threads[0]).toMatchObject({ lastErrorKind: 'unreachable', lastError: 'The thread could not be reached. Accumulated replies are kept.' })
    const success = failed.threads[0]!.lastSuccessAt
    // A successful but partial read whose stories wait for an extraction that was not tried now: the old access error is gone.
    app.core.db.prepare('UPDATE research_thread_messages SET extraction_pending = 1').run()
    app.clock.advance(60_000)
    seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'maria_vivaa', numComments: 2 }, [one, moreStub(['_'])]))
    const partial = await app.core.router.call('research.replies.refresh', ref)
    expect(partial.threads[0]).toMatchObject({ incompleteLastRead: true, lastError: null, lastErrorKind: null })
    expect(partial.threads[0]!.lastSuccessAt).not.toBe(success)
    expect(app.core.db.prepare('SELECT COUNT(*) AS n FROM research_thread_messages WHERE extraction_pending = 1').get()).toEqual({ n: 2 })

    // An extraction that was tried and failed is shown, and stays shown while its stories wait.
    app.core.settings.updateApp({ engineId: null })
    seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'maria_vivaa', numComments: 2 }, [one, two]))
    const noEngine = await app.core.router.call('research.replies.refresh', ref)
    expect(noEngine.threads[0]).toMatchObject({ lastErrorKind: 'failed' })
    expect(noEngine.threads[0]!.lastError).toMatch(/Choose an available AI engine in Settings/)
    seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'maria_vivaa', numComments: 2 }, [one, moreStub(['_'])]))
    const waiting = await app.core.router.call('research.replies.refresh', ref)
    expect(waiting.threads[0]).toMatchObject({ lastErrorKind: 'failed' })
    expect(waiting.threads[0]!.lastError).toMatch(/Choose an available AI engine in Settings/)
  })

  it('acknowledges fresh replies only after a successful calculation and scrubs earlier context copies when labels reveal a name', async () => {
    app.core.settings.updateApp({ engineId: null })
    await linkThread('maria_vivaa', [commentThing({ id: 'c1', postId: 'abc', author: 'buyer', body: 'Toby enjoyed the celebration.' })])
    await app.core.router.call('research.replies.refresh', ref)
    const evidenceId = (await evidenceView()).items[0]!.id
    // Simulate a legacy context row and earlier owner correction written before the extractor identified the name.
    app.core.db.prepare('UPDATE research_thread_messages SET excerpt = ? WHERE evidence_id = ?').run('Toby enjoyed the celebration.', evidenceId)
    await app.core.router.call('research.evidence.correct', { ...ref, evidenceId, changes: { summary: 'Toby enjoyed the celebration.' } })
    await app.core.router.call('research.setPaused', { ...ref, paused: true })
    await expect(app.core.router.call('research.analysis.recalculate', { ...ref, version: 1 })).rejects.toMatchObject({ code: 'invalid_state' })
    expect((await app.core.router.call('research.get', ref)).newReplies).toBe(1)
    expect((await repliesView()).threads[0]?.newReplies).toBe(1)
    await app.core.router.call('research.setPaused', { ...ref, paused: false })
    app.core.settings.updateApp({ engineId: engine.id })
    // The initial metadata-only reply requires a fresh read, not speculative
    // labelling during recalculation. The live extraction identifies the name.
    await app.core.router.call('research.replies.refresh', ref)
    const result = await app.core.router.call('research.analysis.recalculate', { ...ref, version: 1 })
    expect(result.current.stories[0]?.labelled).toBe(true)
    expect(JSON.stringify([table('research_thread_messages'), table('research_evidence'), table('research_corrections'), await repliesView()])).not.toContain('Toby')
    expect((await app.core.router.call('research.get', ref)).newReplies).toBe(0)
    expect((await repliesView()).threads[0]?.newReplies).toBe(0)
  })

  it('keeps one excluded story across out-of-order edits and late rediscovery of an alias', async () => {
    const comments = [
      commentThing({ id: 'c2', postId: 'abc', author: 'buyer', created: 1_760_000_100, body: 'Our party cost $250.' }),
      commentThing({ id: 'c1', postId: 'abc', author: 'buyer', created: 1_760_000_000, body: 'We hired help for the event.' })
    ]
    await linkThread('maria_vivaa', comments)
    await app.core.router.call('research.replies.refresh', ref)
    const story = (await evidenceView()).items[0]!
    await app.core.router.call('research.evidence.setIncluded', { ...ref, evidenceId: story.id, included: false })
    await app.core.router.call('research.evidence.correct', { ...ref, evidenceId: story.id, changes: { spending: 'Owner verified the cost' } })
    seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'maria_vivaa', numComments: 2 }, [
      commentThing({ id: 'c2', postId: 'abc', author: 'buyer', created: 1_760_000_100, body: 'Actually the party cost $300.' }),
      comments[1]
    ]))
    await app.core.router.call('research.replies.refresh', ref)
    app.core.services.researchEvidence!.intake(ref, [{
      url: 'https://reddit.com/comments/abc/_/c2', origin: 'web_search', summary: 'Rediscovered the same respondent.',
      source: ResearchRead.seal('Actually the party cost $300.')
    }])
    const after = (await evidenceView()).items
    expect(after).toHaveLength(1)
    expect(after[0]).toMatchObject({ id: story.id, included: false, spending: 'Owner verified the cost' })
    expect(new Set(table('research_thread_messages').map((message) => message.evidence_id))).toEqual(new Set([story.id]))
  })

  it('uses a previously found non-anchor reply as the grouped story and preserves its curation', async () => {
    const found = app.core.services.researchEvidence!.intake(ref, [{
      url: 'https://reddit.com/comments/abc/_/c2', origin: 'web_search',
      summary: 'The family purchased decorations.', source: ResearchRead.seal('We found help with the balloons.')
    }])
    const evidenceId = found.added[0]!
    await app.core.router.call('research.evidence.setIncluded', { ...ref, evidenceId, included: false })
    await linkThread('maria_vivaa', [
      commentThing({ id: 'c1', postId: 'abc', author: 'buyer', created: 1_760_000_000, body: 'We booked the package.' }),
      commentThing({ id: 'c2', postId: 'abc', author: 'buyer', created: 1_760_000_100, body: 'We found help with the balloons.' })
    ])
    const reply = await app.core.router.call('research.replies.refresh', ref)
    expect(reply.threads[0]?.stories).toHaveLength(1)
    expect(reply.threads[0]?.stories[0]).toMatchObject({ evidenceId, evidence: { included: false } })
    expect((await evidenceView()).items).toHaveLength(1)
    expect(new Set(table('research_thread_messages').map((message) => message.evidence_id))).toEqual(new Set([evidenceId]))
  })

  it('preserves accumulated facts on extraction failure and retries live input, but clears facts whose source was removed', async () => {
    const comments = [
      commentThing({ id: 'c1', postId: 'abc', author: 'buyer', body: 'We paid $250 for setup in Miami.' }),
      commentThing({ id: 'c2', postId: 'abc', author: 'buyer', body: 'Thanks for these tips.' })
    ]
    await linkThread('maria_vivaa', comments)
    await app.core.router.call('research.replies.refresh', ref)
    const before = (await evidenceView()).items[0]!
    expect(before.region).toBe('Miami')
    expect((await app.core.router.call('research.analysis', ref)).current.sample.payment.paid.evidenceIds).toEqual([before.id])
    const script = engine.scripts.get('research.replies.extract')!
    app.core.settings.updateApp({ engineId: null })
    seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'maria_vivaa', numComments: 2 }, [
      comments[0], commentThing({ id: 'c2', postId: 'abc', author: 'buyer', body: 'Edited follow-up comment.' })
    ]))
    const failed = await app.core.router.call('research.replies.refresh', ref)
    expect(failed.threads[0]?.lastError).toMatch(/Choose an available AI engine in Settings/)
    expect((await evidenceView()).items[0]).toMatchObject({ id: before.id, summary: before.summary, region: 'Miami' })
    expect((await app.core.router.call('research.analysis', ref)).current.sample.payment.paid.evidenceIds).toEqual([before.id])
    expect(table('research_thread_messages').every((message) => message.extraction_pending === 1)).toBe(true)
    const calls = engine.calls.length
    app.core.settings.updateApp({ engineId: engine.id })
    engine.scripts.set('research.replies.extract', script)
    await app.core.router.call('research.replies.refresh', ref)
    expect(engine.calls.length).toBeGreaterThan(calls)
    expect(table('research_thread_messages').every((message) => message.extraction_pending === 0)).toBe(true)
    await app.core.router.call('research.analysis.review', { ...ref, evidenceId: before.id, input: { label: 'payment', expectedValue: 'paid' } })
    // Now delete the only message that supported both payment and location.
    seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'maria_vivaa', numComments: 2 }, [
      commentThing({ id: 'c1', postId: 'abc', author: '[deleted]', body: '[deleted]' }), comments[1]
    ]))
    await app.core.router.call('research.replies.refresh', ref)
    const current = (await app.core.router.call('research.analysis', ref)).current
    expect(current.sample.payment.paid.evidenceIds).toEqual([])
    expect((await evidenceView()).items[0]).toMatchObject({ id: before.id, region: '', source: 'verifiable' })
  })
})
