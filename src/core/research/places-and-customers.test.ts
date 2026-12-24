// The study data of the marketing assistant: the condition that would change the owner's mind, the places of the plan with the ban the
// program enforces, the limit of a search, and customer answers counted apart from the public stories.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { RedditConnector } from '../../connectors/reddit/connector'
import { seedChannel } from '../../connectors/test-helpers'
import type { CustomerAnswerInput, SearchPlan, StudyRef } from '../../shared/research'
import { makeTestCore, type TestCore } from '../testing/fakes'
import { WEB_FIND, WEB_PAGE, webFinds, pageOf } from './testkit'

const story = { summary: 'A family hired a cleaner.', relevance: 'A purchase after a home party.', sourceText: 'We paid somebody to tidy up the mess after our celebration at home, which saved us a lot of work.' }

describe('study data for the assistant', () => {
  let app: TestCore
  let ref: StudyRef
  let channelId: string
  let plan: SearchPlan
  const call = (): TestCore['core']['router']['call'] => app.core.router.call.bind(app.core.router)
  beforeEach(async () => {
    app = makeTestCore({ connectors: [new RedditConnector({ pacingMs: 0 })] })
    const seeded = seedChannel(app)
    channelId = seeded.channel.id
    const study = await call()('research.create', { productId: seeded.productId, question: 'What did parents pay for?', hypothesis: 'Cleaning is the worst part', changeCondition: 'Three families did not mind cleaning' })
    ref = { productId: study.productId, studyId: study.id }
    plan = (await call()('research.search', ref)).plan
  })
  afterEach(async () => { await app.core.shutdown() })

  it('keeps the condition as an optional field whose edit is no new question version', async () => {
    expect((await call()('research.get', ref)).changeCondition).toBe('Three families did not mind cleaning')
    const edited = await call()('research.update', { ...ref, version: 1, changes: { changeCondition: '' } })
    expect(edited).toMatchObject({ changeCondition: '', version: 1 })
    expect(await call()('research.create', { productId: ref.productId, question: 'By hand?' })).toMatchObject({ changeCondition: '' })
  })

  it('saves places unchanged, refuses words as a ban and a plan that reads what it bans', async () => {
    const places = { preferred: [{ place: 'Venue reviews', why: 'buyers write there' }], excluded: ['reddit.com'] }
    const save = (fields: Partial<SearchPlan>) => call()('research.search.save', { ...ref, version: 1, plan: { ...plan, ...fields } })
    expect((await save(places)).plan).toEqual({ ...plan, ...places })
    await expect(save({ excluded: ['forums for mothers'] })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(save({ ...places, channelIds: [channelId] })).rejects.toThrow(/excludes reddit\.com/)
    expect((await save({ preferred: [], excluded: [] })).plan).toEqual(plan)
  })

  it('discards found addresses of an excluded site before any of them is read, and keeps sites that are not preferred', async () => {
    webFinds(app.engine, [{ ...story, url: 'https://old.reddit.com/r/x/comments/abc/t/' }, { ...story, url: 'https://redd.it/zzz' }, { ...story, url: 'https://other.test/a' }])
    const view = await call()('research.search.run', { ...ref, version: 1, plan: { ...plan, preferred: [{ place: 'forum.test', why: 'local' }], excluded: ['reddit.com'] } })
    expect(view.results).toEqual([{ status: 'found', found: 1, excluded: [{ place: 'reddit.com', count: 2 }] }])
    expect(app.engine.calls.filter((task) => task.label === WEB_PAGE).map(pageOf)).toEqual(['https://other.test/a'])
    const prompt = app.engine.calls.find((task) => task.label === WEB_FIND)!.prompt
    expect(prompt).toContain('forum.test')
    expect(prompt).toContain('excludedSites')
    expect(app.core.services.researchEvidence!.list(ref).map((item) => item.url)).toEqual(['https://other.test/a'])
  })

  it('stops a limited search at its AI requests and keeps what was found', async () => {
    webFinds(app.engine, Array.from({ length: 6 }, (_, i) => ({ ...story, url: `https://site${i}.test/a` })))
    const view = await app.core.services.researchSearch!.run(ref, 1, plan, 3)
    expect(app.engine.calls.filter((task) => task.label.startsWith('research.')).length).toBeLessThanOrEqual(3)
    expect(view.results[0]!.status).toBe('interrupted')
    expect(app.core.services.researchEvidence!.list(ref).length).toBeGreaterThan(0)
  })

  it('counts customer answers apart, refuses personal data, edits and deletes them', async () => {
    const id = (await call()('research.analysis', ref)).current.assumptions[0]!.id
    const input: CustomerAnswerInput = { who: 'Мама, праздник на 20 детей', answeredOn: '2026-11-07', text: 'Устала от уборки', assumptionId: id }
    const save = (fields: Partial<CustomerAnswerInput>) => call()('research.customerAnswers.save', { ...ref, input: { ...input, ...fields } })
    const [saved] = await save({})
    expect(saved).toMatchObject({ who: input.who, text: input.text, answeredOn: '2026-11-07', assumption: { id, statement: 'Cleaning is the worst part' } })
    const analysis = (await call()('research.analysis', ref)).current
    expect(analysis.sample.stories.evidenceIds).toEqual([])
    expect(analysis.assumptions[0]!.support.evidenceIds).toEqual([])
    for (const bad of [{ who: 'mom@mail.test' }, { text: 'Call me at 305-555-1234' }, { who: ' ' }, { answeredOn: '2026-02-31' }, { assumptionId: 'none' }]) await expect(save(bad)).rejects.toMatchObject({ code: 'invalid_input' })
    await call()('research.update', { ...ref, version: 1, changes: { hypothesis: 'Decor is chosen first' } })
    expect(await save({ id: saved!.id, text: 'Уборка заняла вечер' })).toMatchObject([{ text: 'Уборка заняла вечер', assumption: { id } }])
    const foreign = seedChannel(app)
    await expect(call()('research.customerAnswers', { productId: foreign.productId, studyId: ref.studyId })).rejects.toMatchObject({ code: 'not_found' })
    expect(await call()('research.customerAnswers.remove', { ...ref, id: saved!.id })).toEqual([])
  })
})
