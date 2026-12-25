// Threads the search finds: one record under every form of an address, own identities and removals remembered, and no generic copy kept.

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { commentThing, listing, postThing, seedChannel, threadJson, type RedditFakePage } from '../../connectors/test-helpers'
import type { SearchPlan, StudyRef } from '../../shared/research'
import { FindingStore } from '../pipeline/findings'
import type { Ingestor } from '../pipeline/ingest'
import type { TestCore } from '../testing/fakes'
import { extract, openSearch, pageStory, searchCalls, story, thread } from './search-fixture'
import { webFinds } from './testkit'

describe('read-only story collection (I-2)', () => {
  let app: TestCore
  let ref: StudyRef
  let page: RedditFakePage
  let channelId: string
  let plan: SearchPlan
  const { run, items, stored } = searchCalls(() => ({ app, ref, plan }))

  beforeEach(async () => { ({ app, ref, page, channelId, plan } = await openSearch()) })
  afterEach(async () => { await app.core.shutdown() })

  it('protects web-discovered threads across product channels, minimizes earlier generic copies, and keeps Feed triage from storing them again', async () => {
    const evidence = app.core.services.researchEvidence!
    const generic = (app.core.services.monitor as unknown as { ingestor: Ingestor }).ingestor
    const findings = new FindingStore(app.core)
    const alternate = seedChannel(app, { target: 'r/elsewhere' })
    app.core.db.prepare('UPDATE channels SET product_id = ? WHERE id = ?').run(ref.productId, alternate.channel.id)
    const channel = app.core.repos.channel(alternate.channel.id)
    const remote = {
      externalId: 't3_abc', url: thread, author: 'stranger', title: 'My son Liam, email family@example.test',
      body: 'This is my full personal account of planning and discussing our event.', postedAt: null,
      comments: [{ externalId: 't1_cc', parentExternalId: 't3_abc', author: 'stranger', body: 'My complete private reply.', url: 'https://reddit.com/comments/abc/_/cc', postedAt: null }]
    }
    generic.ingest(channel, app.core.repos.account(channel.accountId), [remote])
    expect(findings.addPending(ref.productId, channel.id, remote, true)).toBe(true)
    webFinds(app.engine, [{ ...story, url: thread }])
    await run()
    expect(evidence.guardsThread(channelId, 't3_abc')).toBe(true)
    expect(evidence.guardsThread(channel.id, 't3_abc')).toBe(true)
    expect(JSON.stringify(app.core.db.prepare('SELECT body, title FROM discussions').all())).not.toMatch(/Liam|family@example|full personal account/)
    expect(JSON.stringify(app.core.db.prepare('SELECT body FROM comments').all())).not.toContain(remote.comments[0].body)
    expect(JSON.stringify(app.core.db.prepare('SELECT title FROM findings').all())).not.toContain('Liam')
    generic.refreshThread(channel, app.core.repos.account(channel.accountId), remote)
    expect(findings.addPending(ref.productId, channelId, remote, true)).toBe(false)
    const foreign = seedChannel(app)
    expect(evidence.guardsThread(foreign.channel.id, 't3_abc')).toBe(false)
    expect(findings.addPending(foreign.productId, foreign.channel.id, remote, true)).toBe(true)
  })

  it('remembers connected own identities and explicit removals across studies and refuses a removed manual link', async () => {
    page.route('/r/test/new.json', listing([postThing({ id: 'abc', author: 'natal_bot' })]))
    webFinds(app.engine, [{ ...story, url: thread }])
    await run({ channelIds: [channelId] })
    expect(items()).toMatchObject([{ counts: false }])
    const deleted = 'https://reddit.com/comments/def'
    page.route('/r/test/new.json', listing([postThing({ id: 'def', removedByCategory: 'deleted' })]))
    await run({ web: false, channelIds: [channelId] })
    const second = await app.core.router.call('research.create', { productId: ref.productId, question: 'Another question' })
    const secondRef = { productId: ref.productId, studyId: second.id }
    webFinds(app.engine, [{ ...story, url: thread }, { ...story, url: deleted }])
    await app.core.router.call('research.search.run', { ...secondRef, version: 1, plan })
    expect(app.core.services.researchEvidence!.list(secondRef)).toEqual([])
    await expect(app.core.router.call('research.replies.attachManualLink', {
      ...secondRef, input: { url: deleted, channelId: null, summary: 'A family hired a cleaner.' }
    })).rejects.toThrow(/original source was removed/)
  })

  it('refuses a manual link to a found story and leaves that story as it was (BUG-071)', async () => {
    webFinds(app.engine, [pageStory])
    await run()
    const before = items()
    expect(before).toMatchObject([{ origin: 'web_search' }])
    const attach = (url: string, summary: string) => app.core.router.call('research.replies.attachManualLink', { ...ref, input: { url, channelId: null, summary } })
    await expect(attach('https://forum.test/party/', 'Another wording of the owner.')).rejects.toMatchObject({ code: 'invalid_state', message: expect.stringContaining('already in the study') })
    expect(items()).toEqual(before)
    // A link the owner added is theirs to update.
    await attach('https://forum.test/other', 'A family cleaned up alone.')
    await attach('https://forum.test/other', 'A family cleaned up with friends.')
    expect(items().filter((item) => item.origin === 'owner_link')).toMatchObject([{ summary: 'A family cleaned up with friends.' }])
  })

  it('accepts ordinary public thread links in a plan and keeps the stories a web search found at such addresses', async () => {
    const links = [
      'https://stackoverflow.com/questions/12345678/how', 'https://news.ycombinator.com/item?id=41234567',
      'https://www.mumsnet.com/talk/parties/4567890-party-cost', 'https://www.mumsnet.com/talk/parties/4567890-how-much-did-you-pay',
      'https://forum.test/viewtopic.php?t=1234567', 'https://forum.test/threads/birthday-party-ideas.1234567/',
      'https://x.com/someuser/status/1789012345678901234', 'https://forum.test/showthread.php?1234567-party-costs',
      'https://www.facebook.com/groups/123456789012/posts/987654321098/', 'https://medium.com/@some.writer/what-a-party-costs-1a2b3c4d5e6f'
    ]
    const saved = await app.core.router.call('research.search.save', { ...ref, version: 1, plan: { ...plan, links: links.map((url) => ({ url, channelId: null })) } })
    expect(saved.plan.links.map((link) => link.url)).toEqual(links)
    await app.core.router.call('research.search.save', { ...ref, version: 1, plan })
    webFinds(app.engine, [
      { ...story, url: links[0] }, { ...story, url: links[1] }, { ...story, url: links[3] }, { ...story, url: links[5] }, { ...story, url: links[6] }, { ...story, url: links[7] }
    ])
    expect((await run()).results).toEqual([{ status: 'found', found: 6 }])
    expect(items().map((item) => item.url).sort()).toEqual([links[0], links[1], links[3], links[5], links[6], links[7]].sort())
    expect(items().every((item) => item.counts)).toBe(true)
  })

  // R125: one Reddit thread reached under several hosts and path prefixes is one record.
  it('keeps one record for a Reddit thread found under different hosts and path prefixes', async () => {
    webFinds(app.engine, [
      { ...story, url: 'https://www.reddit.com/r/test/comments/abc/title/' },
      { ...story, url: 'https://sh.reddit.com/r/test/comments/abc/title/' },
      { ...story, url: 'https://www.reddit.com/user/bob/comments/abc/title/' },
      { ...story, url: 'https://de.reddit.com/r/test/comments/abc/title/' },
      { ...story, url: 'https://www.google.com/amp/s/amp.reddit.com/r/test/comments/abc/title/' }
    ])
    expect((await run()).results).toEqual([{ status: 'found', found: 1 }])
    expect(items()).toMatchObject([{ url: 'https://reddit.com/comments/abc' }])
    expect((await run()).results).toEqual([{ status: 'found', found: 1 }])
    expect(items()).toHaveLength(1)
  })

  // R126: two threads of a forum that routes by the fragment are two records, each with its own link.
  // R125, records kept before the fix: one thread stored once per form of its link.
  it('joins the records an earlier version kept for one Reddit thread under different link forms when the thread is found again', async () => {
    webFinds(app.engine, [{ ...story, url: 'https://forum.test/a' }, { ...story, url: 'https://forum.test/b' }, { ...story, url: 'https://forum.test/c' }])
    await run({ phrases: ['party'] })
    const rows = app.core.db.prepare('SELECT id FROM research_evidence ORDER BY first_seen_at, id').all() as { id: string }[]
    expect(rows).toHaveLength(3)
    const legacy = ['https://sh.reddit.com/r/test/comments/abc/title', 'https://reddit.com/user/bob/comments/abc/title', 'https://google.com/amp/s/amp.reddit.com/r/test/comments/abc/title']
    rows.forEach((row, index) => app.core.db.prepare('UPDATE research_evidence SET address = ?, url = ? WHERE id = ?').run(legacy[index], legacy[index], row.id))
    // The owner had excluded one of the copies: the joined record keeps that choice.
    app.core.db.prepare('UPDATE research_evidence SET included = 0 WHERE id = ?').run(rows[1]!.id)
    expect(items().filter((item) => item.source === 'verifiable')).toHaveLength(3)

    webFinds(app.engine, [{ ...story, url: 'https://de.reddit.com/r/test/comments/abc/title/' }])
    await run({ phrases: ['party'] })
    const after = items()
    expect(after).toHaveLength(3)
    expect(after.filter((item) => item.source === 'verifiable')).toMatchObject([{ id: rows[0]!.id, url: 'https://reddit.com/comments/abc', included: false, counts: false }])
    expect(after.filter((item) => item.source === 'unverifiable').map((item) => item.counts)).toEqual([false, false])
    expect(app.core.db.prepare('SELECT COUNT(*) AS n FROM research_evidence_aliases WHERE target_id = ?').get(rows[0]!.id)).toEqual({ n: 2 })
    // Found once more: nothing is added and nothing changes.
    await run({ phrases: ['party'] })
    expect(items()).toHaveLength(3)
    expect(app.core.db.prepare('SELECT COUNT(*) AS n FROM research_evidence_aliases').get()).toEqual({ n: 2 })
  })

  it('keeps two threads of a hash-routed forum apart, each with its own link and summary', async () => {
    webFinds(app.engine, [
      { ...story, url: 'https://forum.test/#/thread/5', summary: 'A family hired a cleaner.' },
      { ...story, url: 'https://forum.test/#/thread/6', summary: 'A family rented a hall.' }
    ])
    expect((await run()).results).toEqual([{ status: 'found', found: 2 }])
    expect(items().map((item) => [item.url, item.summary]).sort()).toEqual([
      ['https://forum.test/#/thread/5', 'A family hired a cleaner.'], ['https://forum.test/#/thread/6', 'A family rented a hall.']
    ])
  })

  it('retires a previously accepted citation when a later read identifies a child name in its address', async () => {
    const url = 'https://forum.test/t/Toby-party'
    webFinds(app.engine, [{ ...story, url, summary: 'Toby chose a venue.' }])
    expect((await run()).results[0]?.status).toBe('found')
    const id = items()[0]!.id
    const old = await app.core.router.call('research.analysis.recalculate', { ...ref, version: 1 })
    expect(old.snapshots[0]?.result.sample.stories.evidenceIds).toEqual([id])
    webFinds(app.engine, [{ ...story, url, summary: 'A child chose a venue.',
      sourceText: 'My son Toby wanted a party venue that was easier for his family to reach.', names: ['Toby'] }])
    expect((await run()).results[0]?.status).toBe('failed')
    expect(items()[0]).toMatchObject({ id, counts: false, url: '' })
    const current = await app.core.router.call('research.analysis.recalculate', { ...ref, version: 1 })
    expect(current.current.sample.stories.evidenceIds).toEqual([])
    expect(current.snapshots[1]?.privacyRedaction?.fields.length).toBeGreaterThan(0)
    expect(current.snapshots[1]?.result.sample.stories.evidenceIds).toEqual([id])
    expect(JSON.stringify(current)).not.toContain('Toby')
    expect(stored()).not.toContain('Toby')
    expect(JSON.stringify(app.core.db.prepare('SELECT * FROM research_conclusions').all())).not.toContain('Toby')
  })

  it('protects the first read but does not register a missing or mismatched thread', async () => {
    const path = '/r/test/comments/abc.json'
    const check = () => app.core.services.researchEvidence!.guardsThread(channelId, 't3_abc')
    const attached = { web: false, links: [{ url: thread, channelId }] }
    page.route(path, {}, 404)
    const pending = run(attached)
    expect(check()).toBe(true)
    expect((await pending).results[0].status).toBe('unreachable')
    expect(check()).toBe(false)
    page.route(path, threadJson({ id: 'abc', subreddit: 'wrong' }, []))
    expect((await run(attached)).results[0].status).toBe('unreachable')
    expect(check()).toBe(false)
    expect(app.engine.calls).toHaveLength(0)
  })

  it('shares protection for readable links across studies and trusts connected access states only from the reader', async () => {
    const path = '/r/test/comments/abc.json'
    page.route(path, threadJson({ id: 'abc', numComments: 1 }, [commentThing({ id: 'foo', body: 'Useful first-hand experience.' })]))
    app.engine.on(extract, JSON.stringify({ issue: 'login', finds: [{ index: 0, ...story }] }))
    const attached = { ...plan, web: false, links: [{ url: thread, channelId }] }
    expect((await run(attached)).results).toEqual([{ status: 'found', found: 1 }])
    const second = await app.core.router.call('research.create', { productId: ref.productId, question: 'What else did families do?' })
    expect((await app.core.router.call('research.search.run', { productId: ref.productId, studyId: second.id, version: 1, plan: attached })).results)
      .toEqual([{ status: 'found', found: 1 }])
    expect(app.core.db.prepare('SELECT count(*) AS n FROM research_threads WHERE channel_id = ? AND external_id = ?').get(channelId, 't3_abc')).toEqual({ n: 2 })
  })
})
