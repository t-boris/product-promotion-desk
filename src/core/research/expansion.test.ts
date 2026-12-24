// DEC-079: continuing a study. The gaps of the reading carry the next action; the run searches for the "search" gaps without reading an
// address the study has, proposes questions for the "ask" gaps, repeats within the limits and says why it ended.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { seedChannel } from '../../connectors/test-helpers'
import { RedditConnector } from '../../connectors/reddit/connector'
import type { StudyRef } from '../../shared/research'
import type { AiTask } from '../ports'
import { makeTestCore, type TestCore } from '../testing/fakes'
import { canonicalAddress } from './intake'
import { pageOf, WEB_FIND, WEB_PAGE } from './testkit'

const FIT = 'research.analysis.fit'
const CRITERIA = 'research.analysis.criteria'
const INSIGHTS = 'research.analysis.insights'
const QUESTIONS = 'research.expansion.questions'
const block = (task: AiTask, tag: string): Record<string, unknown> => JSON.parse(new RegExp(`<${tag}>\\n([\\s\\S]*?)\\n</${tag}>`).exec(task.prompt)![1]!)

/** A story a page read returns: labelled in the same call, as a real read is. */
const story = (url: string, summary: string) => ({
  url, publishedAt: '2025-10-02', region: 'Miami', summary, relevance: 'A first-hand account',
  // The page in the family's own words: the summary above paraphrases it and copies none of it.
  sourceText: `Writing this up for anyone planning ahead (${url.split('/').pop()}): our birthday got messy, we sorted it out the way we could, and it went fine in the end.`,
  situation: 'Family party', difficulty: 'Cleanup', action: 'Hired help', outcome: 'Done', spending: '',
  payment: 'paid', price: '', scenario: 'purchase', theme: 'Cleanup', stances: []
})

const GAPS = [
  { title: 'No stories from Miami', text: 'Look for Miami parents.', action: 'search', next: 'Find local parent communities' },
  { title: 'Cleaning is barely covered', text: 'Ask parents who cleaned up.', action: 'ask', next: 'Prepare a separate question for parents' }
]

describe('continuing a study (DEC-079)', () => {
  let app: TestCore
  let ref: StudyRef
  /** What every web search finds, by call: the addresses it returns. */
  let finds: string[][]
  /** Pages and their stories; a page not listed holds nothing. */
  let pages: Map<string, ReturnType<typeof story>>
  let gaps: unknown[]
  const asked = (label: string) => app.engine.calls.filter((task) => task.label === label)
  const view = () => app.core.router.call('research.expansion', ref)
  const run = (limits = { iterations: 2, requests: 80 }) => app.core.router.call('research.expansion.run', { ...ref, version: 1, limits })

  /** The AI requests of the research itself: the assistant's own message after a search is not one of them. */
  const requests = (): number => app.engine.calls.filter((task) => task.label.startsWith('research.')).length
  beforeEach(async () => {
    app = makeTestCore({ connectors: [new RedditConnector({ pacingMs: 0 })] })
    const seeded = seedChannel(app)
    const study = await app.core.router.call('research.create', {
      productId: seeded.productId, question: 'What do families pay for at birthdays?', audience: 'Parents of children aged 5 to 10',
      geography: 'Miami', language: 'English', pendingDecision: 'Which package to offer first?'
    })
    ref = { productId: study.productId, studyId: study.id }
    finds = [['https://example.test/one', 'https://example.test/two']]
    pages = new Map([
      ['https://example.test/one', story('https://example.test/one', 'A family paid a planner to clean up after a party.')],
      ['https://example.test/two', story('https://example.test/two', 'A mother hired a cleaner for a birthday at home.')]
    ])
    gaps = GAPS
    app.engine.on(WEB_FIND, () => JSON.stringify({ issue: null, links: (finds.shift() ?? []).map((url) => ({ url })) }))
    app.engine.on(WEB_PAGE, (task) => {
      const page = [...pages.values()].find((item) => canonicalAddress(item.url) === canonicalAddress(pageOf(task)))
      return JSON.stringify({ issue: null, finds: page ? [page] : [] })
    })
    app.engine.on(CRITERIA, JSON.stringify({ conditions: ['Lives in Miami'] }))
    app.engine.on(FIT, (task) => JSON.stringify({ stories: (block(task, 'stories') as unknown as { n: number }[]).map(({ n }) => ({ n, fit: { c1: 'unknown' } })) }))
    app.engine.on(INSIGHTS, () => JSON.stringify({ summary: ['One story shows a family paying for cleanup.'], contradictions: [], recommendations: [], observations: [], gaps }))
    app.engine.on(QUESTIONS, (task) => JSON.stringify({ questions: (block(task, 'study').gaps as { n: number }[]).map(({ n }) => ({
      n, title: 'Who cleaned up after your last birthday party?', text: 'Thinking of your last party at home, who did the cleaning and what did it cost? Good and bad experiences welcome.'
    })) }))
    const { plan } = await app.core.router.call('research.search', ref)
    await app.core.router.call('research.search.run', { ...ref, version: 1, plan })
    await app.core.router.call('research.analysis.recalculate', { ...ref, version: 1 })
  })
  afterEach(async () => { await app.core.shutdown() })

  it('gives every gap of the reading the next action of the program', async () => {
    const reading = (await app.core.router.call('research.analysis', ref)).current.insights!
    expect(reading.gaps).toEqual([
      { title: 'No stories from Miami', text: 'Look for Miami parents.', action: 'search', next: 'Find local parent communities' },
      { title: 'Cleaning is barely covered', text: 'Ask parents who cleaned up.', action: 'ask', next: 'Prepare a separate question for parents' }
    ])
    const prompt = asked(INSIGHTS)[0]!.prompt
    expect(prompt).toMatch(/"action": "search" or "ask"/)
    expect(block(asked(INSIGHTS)[0]!, 'study').alreadyDone).toEqual([])
  })

  it('searches for a gap without reading an address the study has, proposes a question, and stops when a round finds nothing new', async () => {
    finds = [['https://example.test/one', 'https://example.test/three'], ['https://example.test/three', 'https://example.test/two']]
    pages.set('https://example.test/three', story('https://example.test/three', 'A Miami family booked a full package with cleanup.'))
    const callsBefore = requests()
    const readsBefore = asked(WEB_PAGE).length

    const result = await run()
    const last = result.last!
    expect(last.running).toBe(false)
    expect(last.outcome).toBe('no_new')
    // Round 1: the question and one search; round 2: only the search (the question of that gap was proposed already).
    expect(last.rounds.map((round) => round.steps.map((step) => [step.action, step.status]))).toEqual([
      [['search', 'found'], ['ask', 'proposed']],
      [['search', 'nothing_new']]
    ])
    const [first, second] = [last.rounds[0]!.steps[0]!, last.rounds[1]!.steps[0]!]
    expect(first).toMatchObject({ gap: 'No stories from Miami', next: 'Find local parent communities', known: 1 })
    expect(first.evidenceIds).toHaveLength(1)
    expect(second.known).toBe(2)
    // Only the new page was read: known addresses cost no request.
    expect(asked(WEB_PAGE).slice(readsBefore).map(pageOf)).toEqual(['https://example.test/three'])
    // The search was told the gap and the addresses the study had.
    const findData = block(asked(WEB_FIND).at(-2)!, 'data')
    expect(findData.gap).toEqual({ missing: 'No stories from Miami', lookFor: 'Find local parent communities' })
    expect(findData.alreadyKnown).toEqual(expect.arrayContaining(['https://example.test/one', 'https://example.test/two']))
    // Every AI request of the run was counted.
    expect(last.used).toBe(requests() - callsBefore)
    expect(result.proposals).toEqual([{ gap: 'Cleaning is barely covered', title: 'Who cleaned up after your last birthday party?',
      text: 'Thinking of your last party at home, who did the cleaning and what did it cost? Good and bad experiences welcome.' }])
    // The closing reading was told what was done about each gap, the latest of each, and a conclusion with the new story was saved.
    expect(block(asked(INSIGHTS).at(-1)!, 'study').alreadyDone).toEqual([
      { gap: 'Cleaning is barely covered', done: 'prepared a question to buyers; the answers are not in yet' },
      { gap: 'No stories from Miami', done: 'searched the web: no new stories' }
    ])
    // The screen gets the latest step of each gap.
    expect(result.latest.map((step) => [step.gap, step.status])).toEqual([['Cleaning is barely covered', 'proposed'], ['No stories from Miami', 'nothing_new']])
    const analysis = await app.core.router.call('research.analysis', ref)
    expect(analysis.snapshots[0]!.result.sample.stories.evidenceIds).toHaveLength(3)
    expect(analysis.insightsIssue).toBeUndefined()
  })

  it('tells the assistant about a search that did not work even when an earlier one brought a story', async () => {
    finds = [['https://example.test/three'], ['https://down.test/a']]
    pages.set('https://example.test/three', story('https://example.test/three', 'A Miami family booked a full package with cleanup.'))
    const read = app.engine.scripts.get(WEB_PAGE) as (task: AiTask) => string
    app.engine.on(WEB_PAGE, (task) => (pageOf(task).includes('down.test') ? JSON.stringify({ issue: 'unreachable', finds: [] }) : read(task)))
    const told = vi.spyOn(app.core.services.assistant!, 'searchEnded').mockReturnValue(undefined)
    await run()
    expect(told.mock.calls.map(([, ended]) => ended)).toMatchObject([{ end: 'partial', added: 1, detail: expect.stringMatching(/would not open|could not/) }])
  })

  it('stops at the iteration limit while rounds keep finding stories', async () => {
    finds = [['https://example.test/three'], ['https://example.test/four']]
    pages.set('https://example.test/three', story('https://example.test/three', 'A Miami family booked a full package with cleanup.'))
    pages.set('https://example.test/four', story('https://example.test/four', 'A Miami dad paid for a bounce house and cleanup.'))
    gaps = [GAPS[0]]
    const last = (await run({ iterations: 1, requests: 80 })).last!
    expect(last.outcome).toBe('iterations')
    expect(last.rounds).toHaveLength(1)
    expect(asked(WEB_FIND).length).toBe(2)
  })

  it('never makes more AI requests than the limit and says the limit stopped it', async () => {
    const many = Array.from({ length: 12 }, (_, index) => `https://example.test/p${index}`)
    for (const url of many) pages.set(url, story(url, `A Miami family number ${url.slice(-2)} paid for cleanup after a party.`))
    finds = [many, many]
    gaps = [GAPS[0], { ...GAPS[0], title: 'No prices from Miami', next: 'Find discussions of real prices' }]
    // A changed study makes the reading stale, so the run reads it again and gets these two gaps.
    await app.core.router.call('research.update', { ...ref, version: 1, changes: { pendingDecision: 'Which package first, for Miami?' } })
    const callsBefore = requests()
    const last = (await run({ iterations: 5, requests: 10 })).last!
    expect(last.outcome).toBe('requests')
    expect(requests() - callsBefore).toBeLessThanOrEqual(10)
    expect(last.used).toBe(requests() - callsBefore)
    // A gap the run did not get to says so.
    const statuses = last.rounds.flatMap((round) => round.steps.map((step) => step.status))
    expect(statuses).toContain('skipped')
    expect(last.rounds.flatMap((round) => round.steps).find((step) => step.status === 'skipped')!.detail).toBe('The limit of AI requests of this run was reached.')
  })

  it('stops on the owner\'s Stop and keeps what was found', async () => {
    finds = [['https://example.test/three', 'https://example.test/four']]
    pages.set('https://example.test/three', story('https://example.test/three', 'A Miami family booked a full package with cleanup.'))
    gaps = [GAPS[0]]
    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })
    app.engine.on(WEB_PAGE, async (task) => {
      if (pageOf(task).endsWith('/four')) await held
      const page = [...pages.values()].find((item) => canonicalAddress(item.url) === canonicalAddress(pageOf(task)))
      return JSON.stringify({ issue: null, finds: page ? [page] : [] })
    })
    const running = run()
    await expect.poll(async () => (await view()).last?.running).toBe(true)
    await expect(app.core.router.call('research.search.run', { ...ref, version: 1, plan: (await app.core.router.call('research.search', ref)).plan }))
      .rejects.toThrow(/being continued/)
    await expect(app.core.router.call('research.analysis.recalculate', { ...ref, version: 1 })).rejects.toThrow(/being continued/)
    await expect(app.core.router.call('research.delete', ref)).rejects.toThrow(/being continued/)
    await expect.poll(() => asked(WEB_PAGE).some((task) => pageOf(task).endsWith('/four'))).toBe(true)
    await app.core.router.call('research.expansion.stop', ref)
    release()
    const last = (await running).last!
    expect(last.outcome).toBe('stopped')
    const evidence = await app.core.router.call('research.evidence', ref)
    expect(evidence.items.map((item) => item.url)).toEqual(expect.arrayContaining(['https://example.test/three']))
  })

  it('says "nothing new" when pages opened without a new story, and "not done" only when no page opened', async () => {
    gaps = [GAPS[0]]
    await app.core.router.call('research.update', { ...ref, version: 1, changes: { pendingDecision: 'Which package first, for Miami?' } })
    app.engine.on(WEB_PAGE, (task) => JSON.stringify(pageOf(task).includes('closed') ? { issue: 'unreachable', finds: [] } : { issue: null, finds: [] }))
    finds = [['https://example.test/empty-a', 'https://example.test/empty-b', 'https://closed.test/c']]
    const some = (await run({ iterations: 1, requests: 80 })).last!.rounds[0]!.steps[0]!
    expect(some).toMatchObject({ status: 'nothing_new', detail: 'Pages that could not be read: 1 of 3' })
    finds = [['https://closed.test/d', 'https://closed.test/e']]
    await app.core.router.call('research.update', { ...ref, version: 1, changes: { pendingDecision: 'Which package first?' } })
    const last = (await run({ iterations: 1, requests: 80 })).last!
    expect(last.rounds[0]!.steps[0]!.status).toBe('failed')
    expect(last.outcome).toBe('failed')
  })

  it('refuses limits outside the bounds and a second run at once', async () => {
    await expect(run({ iterations: 0, requests: 80 })).rejects.toThrow(/1 to 5 iterations and 10 to 500 AI requests/)
    await expect(run({ iterations: 2, requests: 9 })).rejects.toThrow(/1 to 5 iterations/)
    await expect(run({ iterations: 2.5, requests: 80 } as never)).rejects.toThrow(/1 to 5 iterations/)
  })

  it('stops at once when the reading names nothing missing, or nothing a search can fill', async () => {
    gaps = []
    await app.core.router.call('research.update', { ...ref, version: 1, changes: { pendingDecision: 'Which package first, for Miami?' } })
    expect((await run()).last!.outcome).toBe('nothing_missing')
    gaps = [GAPS[1]]
    await app.core.router.call('research.update', { ...ref, version: 1, changes: { pendingDecision: 'Which package first?' } })
    const last = (await run()).last!
    expect(last.outcome).toBe('nothing_to_search')
    expect(last.rounds[0]!.steps.map((step) => step.status)).toEqual(['proposed'])
  })

  it('never proposes a question again for a gap an earlier run already asked about', async () => {
    gaps = [GAPS[1]]
    await app.core.router.call('research.update', { ...ref, version: 1, changes: { pendingDecision: 'Which package first, for Miami?' } })
    expect((await run()).last!.rounds[0]!.steps.map((step) => step.status)).toEqual(['proposed'])
    const questions = asked(QUESTIONS).length
    // The gap is named again, in other letter case: the answers are not in yet, so there is nothing to do for it.
    gaps = [{ ...GAPS[1], title: 'cleaning is barely covered.' }]
    await app.core.router.call('research.update', { ...ref, version: 1, changes: { pendingDecision: 'Which package first?' } })
    const second = await run()
    expect(second.last!.outcome).toBe('nothing_to_search')
    expect(second.last!.rounds).toEqual([])
    expect(asked(QUESTIONS).length).toBe(questions)
    // The earlier run's result is still what the screen shows for the gap, and its question is still proposed.
    expect(second.latest.map((step) => [step.gap, step.status])).toEqual([['Cleaning is barely covered', 'proposed']])
    expect(second.proposals).toHaveLength(1)
  })

  it('asks for the reading again once when it was written before gaps had a next action', async () => {
    const before = asked(INSIGHTS).length
    app.core.db.prepare('UPDATE research_insights SET insights_key = ?, insights_json = json_set(insights_json, \'$.gaps\', json(?)) WHERE study_id = ?')
      .run('older', JSON.stringify([{ title: 'No stories from Miami', text: 'Look for Miami parents.' }]), ref.studyId)
    finds = [[]]
    gaps = [GAPS[0]]
    const last = (await run()).last!
    expect(asked(INSIGHTS).length).toBeGreaterThan(before)
    expect(last.rounds[0]!.steps[0]).toMatchObject({ action: 'search', next: 'Find local parent communities', status: 'nothing_new' })
  })

  it('shows a run cut by a restart as interrupted', async () => {
    app.core.db.prepare(`INSERT INTO research_expansions (id, study_id, question_version, iterations, requests, used, state, rounds_json, started_at)
      VALUES ('cut', ?, 1, 2, 80, 7, 'running', ?, '2026-12-18T10:00:00.000Z')`)
      .run(ref.studyId, JSON.stringify([{ iteration: 1, steps: [{ gap: 'No stories from Miami', action: 'search', next: 'Find', status: 'working', evidenceIds: [], known: 0 }] }]))
    const last = (await view()).last!
    expect(last).toMatchObject({ id: 'cut', running: false, outcome: 'interrupted', used: 7 })
    expect(last.rounds[0]!.steps[0]!.status).toBe('stopped')
    expect(app.core.db.prepare("SELECT state, outcome FROM research_expansions WHERE id = 'cut'").get()).toEqual({ state: 'ended', outcome: 'interrupted' })
  })
})
