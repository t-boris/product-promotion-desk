// The web part of the search: pages found and read one by one, the source each story must show, its region and its date.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RedditConnector } from '../../connectors/reddit/connector'
import { seedChannel } from '../../connectors/test-helpers'
import type { SearchPlan, StudyRef } from '../../shared/research'
import { AiError, type AiTask } from '../ports'
import { FakeEngine, makeTestCore, type TestCore } from '../testing/fakes'
import { answer, openSearch, pageRead, pageStory, searchCalls, story, web } from './search-fixture'
import { pageOf, webFinds } from './testkit'

describe('read-only story collection (I-2)', () => {
  let app: TestCore
  let ref: StudyRef
  let plan: SearchPlan
  const { search, run, retry, items, stored } = searchCalls(() => ({ app, ref, plan }))

  beforeEach(async () => { ({ app, ref, plan } = await openSearch()) })
  afterEach(async () => { await app.core.shutdown() })

  it('rejects invented citations on attached links, preserves valid siblings and suppresses raw engine diagnostics', async () => {
    // The search names an address that is no public page (never opened) and a page whose read gives no usable story; the read of the
    // owner's link answers with another page's address.
    webFinds(app.engine, [pageStory, { ...story, url: 'javascript:alert(1)' }, { url: 'https://invalid.test', summary: 'no reason' }])
    const found = app.engine.scripts.get(pageRead) as (task: AiTask) => string
    app.engine.on(pageRead, (task) => pageOf(task).includes('other.test') ? answer(pageStory) : found(task))
    const mixed = await run({ links: [{ url: 'https://other.test/only', channelId: null }] })
    expect(mixed.results).toEqual([{ status: 'partial', found: 1, detail: 'Pages that could not be read: 1 of 2' }, { status: 'failed', found: 0 }])
    expect(app.engine.calls.filter((call) => call.label === pageRead).map(pageOf).sort()).toEqual(['https://invalid.test/', 'https://other.test/only', 'https://www.forum.test/party'])
    vi.spyOn(app.engine, 'run').mockImplementation(async (_, options) => {
      options?.onProgress?.('UNREDACTED BODY')
      throw new AiError('failed', 'UNREDACTED BODY')
    })
    expect((await retry(mixed.runId!, 0)).results[0].status).toBe('failed')
    expect(items()).toHaveLength(1)
    expect(JSON.stringify(app.core.aiActivity.list()) + stored()).not.toContain('UNREDACTED BODY')
  })

  it('requires the transient web source and rejects text copied from it, without storing that body', async () => {
    const body = 'There was a long messy party and after everyone left, we spent the entire Sunday scrubbing chairs and floor mats by hand.'
    webFinds(app.engine, [{ ...pageStory, sourceText: body, summary: body }, { ...story, url: 'https://other.test/t', sourceText: undefined }])
    expect((await run()).results).toEqual([{ status: 'failed', found: 0, detail: 'Pages that could not be read: 2 of 2' }])
    expect(items()).toEqual([])
    expect(stored()).not.toContain(body)
  })

  it('works with the engine chosen in Settings, also one that is not tool-free, and never with another one', async () => {
    const codex = new FakeEngine('codex', 'Codex')
    codex.toolFree = false
    const claude = new FakeEngine('claude', 'Claude Code')
    const other = makeTestCore({ engines: [claude, codex], connectors: [new RedditConnector({ pacingMs: 0 })] })
    try {
      other.core.settings.updateApp({ engineId: 'codex' })
      const seeded = seedChannel(other)
      const study = await other.core.router.call('research.create', { productId: seeded.productId, question: 'What did parents pay for?' })
      webFinds(codex, [pageStory])
      const view = await other.core.router.call('research.search.run', { productId: seeded.productId, studyId: study.id, version: 1, plan: { web: true, phrases: ['cleanup'], language: '', period: '', channelIds: [], links: [] } })
      expect(view.results).toEqual([{ status: 'found', found: 1 }])
      expect(codex.calls.map((call) => call.label).slice(0, 2)).toEqual([web, pageRead])
      expect(claude.calls).toEqual([])
      // With no engine chosen the step says what to do, and no other engine is taken in its place.
      other.core.settings.updateApp({ engineId: null })
      const again = await other.core.router.call('research.search.run', { productId: seeded.productId, studyId: study.id, version: 1, plan: { web: true, phrases: ['cleanup'], language: '', period: '', channelIds: [], links: [] } })
      expect(again.results).toEqual([{ status: 'failed', found: 0, detail: 'Choose an available AI engine in Settings to read research stories.' }])
      expect(claude.calls).toEqual([])
    } finally {
      await other.core.shutdown()
    }
  })

  it('removes a child\'s name that only the page tells to be one, though the AI did not flag it', async () => {
    webFinds(app.engine, [{ ...story, url: 'https://forum.test/a', names: [], summary: 'Kaisley blew out the candles while a cleaner tidied up.', sourceText: `${story.sourceText} Our daughter Kaisley turned five that day.` }])
    await run()
    expect(JSON.stringify(app.core.services.researchEvidence!.list(ref))).not.toContain('Kaisley')
  })

  it('reads the found pages one by one, keeps what each gave at once, says how far it is, and names the reason of a failure', async () => {
    const pages = ['a', 'b', 'c', 'd'].map((name) => ({ ...story, url: `https://forum.test/${name}`, sourceText: `${story.sourceText} (${name})` }))
    webFinds(app.engine, pages)
    const read = app.engine.scripts.get(pageRead) as (task: AiTask) => string
    const seen: { status: string; found: number; detail?: string; kept: number }[] = []
    app.engine.on(pageRead, async (task) => {
      // What is on the screen while this page is read, and what is already kept.
      const step = (await search()).results[0]
      seen.push({ ...step, kept: items().length })
      if (pageOf(task).endsWith('/c')) throw new AiError('timeout', 'RAW ENGINE WORDS')
      return read(task)
    })
    const result = await run()
    expect(result.results).toEqual([{ status: 'partial', found: 3, detail: 'Pages that could not be read: 1 of 4' }])
    expect(items().map((item) => item.url).sort()).toEqual(['https://forum.test/a', 'https://forum.test/b', 'https://forum.test/d'])
    // Three pages at a time: the first three start before anything is kept; the fourth starts when a story is already saved.
    expect(seen.slice(0, 3)).toEqual(Array(3).fill({ status: 'pending', found: 0, detail: 'Pages read: 0 of 4', kept: 0 }))
    expect(seen[3]).toMatchObject({ status: 'pending' })
    expect(seen[3]!.kept).toBeGreaterThan(0)
    expect(seen[3]!.detail).toMatch(/^Pages read: [1-3] of 4$/)
    // Every page failing the same way gives the reason itself, in the application's words.
    app.engine.on(pageRead, () => { throw new AiError('timeout', 'RAW ENGINE WORDS') })
    const failed = await app.core.router.call('research.search.retry', { ...ref, runId: result.runId!, index: 0 })
    expect(failed.results).toEqual([{ status: 'failed', found: 0, detail: 'The AI engine did not answer in time. Retry this step.' }])
    expect(items()).toHaveLength(3)
    app.engine.on(web, () => { throw new AiError('timeout', 'RAW ENGINE WORDS') })
    expect((await app.core.router.call('research.search.retry', { ...ref, runId: result.runId!, index: 0 })).results)
      .toEqual([{ status: 'failed', found: 0, detail: 'The AI engine did not answer in time. Retry this step.' }])
    expect(stored() + JSON.stringify(app.core.aiActivity.list())).not.toContain('RAW ENGINE WORDS')
  })

  it('aims the search at where people of the study\'s place write, and takes the region of a story from its page, a national site or its currency included', async () => {
    webFinds(app.engine, [{ ...story, url: 'https://www.mumsnet.test/talk/party', region: 'United Kingdom' }])
    await run({ channelIds: [] })
    const find = app.engine.calls.find((call) => call.label === web)!
    // Owner 2026-12-19: a general search returns the biggest national forums, often of another country.
    expect(find.prompt).toContain('The study names a place, so aim at least half of the searches at where people of that place write')
    expect(find.prompt).toContain('customer reviews of local businesses')
    expect(find.prompt).toContain('A national forum of another country tells about another market: add it only after the local places.')
    const read = app.engine.calls.find((call) => call.label === pageRead)!
    expect(read.prompt).toContain('by the currency of its amounts or by being a national site of one country')
    expect(read.prompt).toContain('or where the local business a review is about is, as the page shows it')
    expect(read.prompt).toContain('Never take it from the query, the study\'s place or the community you were sent to.')
    expect(read.prompt).not.toContain('Give the region only if explicitly stated')
    // A story from another country is kept and counted, with its region: the place check then tells it does not fit.
    expect(items()).toMatchObject([{ url: 'https://www.mumsnet.test/talk/party', region: 'United Kingdom', counts: true }])
    // A story read under this rule is not asked about again by the reading of the stories.
    expect(app.core.db.prepare('SELECT region_checked_at AS checked FROM research_evidence').get()).toEqual({ checked: expect.any(String) })
    // Without a place there is no local search to aim at.
    await app.core.router.call('research.update', { ...ref, version: 1, changes: { geography: '' } })
    const version = (await app.core.router.call('research.get', ref)).version
    await app.core.router.call('research.search.run', { ...ref, version, plan: { ...(await search()).plan, channelIds: [] } })
    expect(app.engine.calls.filter((call) => call.label === web).at(-1)!.prompt).not.toContain('The study names a place')
  })

  it('searches once more for other sites when most of the found pages could not be opened, and never opens a closed site again', async () => {
    const closed = ['a', 'b', 'c'].map((name) => ({ ...story, url: `https://closed.test/${name}` }))
    const open = { ...story, url: 'https://open.test/thread' }
    const finds: AiTask[] = []
    app.engine.on(web, (task) => {
      finds.push(task)
      // The second search still names a page of the closed site and a page already tried: neither is opened.
      return JSON.stringify({ issue: null, links: (finds.length === 1 ? closed : [open, closed[0], { url: 'https://closed.test/other' }]).map(({ url }) => ({ url })) })
    })
    app.engine.on(pageRead, (task) => pageOf(task).includes('closed.test') ? JSON.stringify({ issue: 'unreachable', finds: [] }) : answer(open))
    expect((await run()).results).toEqual([{ status: 'partial', issue: 'unreachable', found: 1, detail: 'Pages that could not be read: 3 of 4' }])
    expect(finds).toHaveLength(2)
    expect(finds[0]!.prompt).not.toContain('unreadableSites')
    expect(finds[1]!.prompt).toContain('"unreadableSites":["closed.test"]')
    expect(finds[1]!.prompt).toContain('https://closed.test/a')
    expect(app.engine.calls.filter((call) => call.label === pageRead).map(pageOf).sort())
      .toEqual(['https://closed.test/a', 'https://closed.test/b', 'https://closed.test/c', 'https://open.test/thread'])
    expect(items().map((item) => item.url)).toEqual(['https://open.test/thread'])
    // When most pages open there is no second search.
    finds.length = 0
    app.engine.on(web, (task) => {
      finds.push(task)
      return JSON.stringify({ issue: null, links: [{ url: 'https://open.test/one' }, { url: 'https://open.test/two' }, { url: 'https://shut.test/x' }] })
    })
    app.engine.on(pageRead, (task) => pageOf(task).includes('shut.test') ? JSON.stringify({ issue: 'unreachable', finds: [] }) : answer({ ...story, url: pageOf(task), sourceText: `${story.sourceText} ${pageOf(task)}` }))
    expect((await run()).results).toEqual([{ status: 'partial', issue: 'unreachable', found: 2, detail: 'Pages that could not be read: 1 of 3' }])
    expect(finds).toHaveLength(1)
  })

  it('leaves out a web story dated before the period of the plan, keeps one with no date, and does not filter the owner\'s own link (BUG-070)', async () => {
    webFinds(app.engine, [
      { ...story, url: 'https://forum.test/old', publishedAt: '2023-03-15' },
      { ...story, url: 'https://forum.test/new', publishedAt: '2025-06-01', sourceText: `${story.sourceText} Later.` },
      { ...story, url: 'https://forum.test/undated', publishedAt: null, sourceText: `${story.sourceText} Sometime.` },
      { ...story, url: 'https://forum.test/mine', publishedAt: '2020-01-01', sourceText: `${story.sourceText} Long ago.` }
    ])
    const result = await run({ period: '2025', links: [{ url: 'https://forum.test/mine', channelId: null }] })
    expect(result.results).toEqual([{ status: 'found', found: 2, detail: 'Older than the period, left out: 2' }, { status: 'found', found: 1 }])
    expect(items().map((item) => [item.url, item.origin]).sort()).toEqual([
      ['https://forum.test/mine', 'owner_link'], ['https://forum.test/new', 'web_search'], ['https://forum.test/undated', 'web_search']
    ])
    // A period in free words cannot be checked by the application: nothing is left out.
    webFinds(app.engine, [{ ...story, url: 'https://forum.test/old', publishedAt: '2023-03-15' }])
    expect((await run({ period: 'last two years' })).results).toEqual([{ status: 'found', found: 1 }])
  })
})
