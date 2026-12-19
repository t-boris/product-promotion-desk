// The reading of a study as a whole (2026-12-18): the fit of the sample, the interpretation, new observations and gaps.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { seedChannel } from '../../connectors/test-helpers'
import { RedditConnector } from '../../connectors/reddit/connector'
import type { StudyRef } from '../../shared/research'
import { storyUnconfirmedLabelCount } from '../../shared/research-filters'
import type { AiTask } from '../ports'
import { MIGRATIONS } from '../db/migrations'
import { makeTestCore, type TestCore } from '../testing/fakes'
import { assumptionsFor, LABEL_INSTRUCTIONS } from './labels'
import { webFinds } from './testkit'

const CRITERIA = 'research.analysis.criteria'
const FIT = 'research.analysis.fit'
const INSIGHTS = 'research.analysis.insights'
const REGIONS = 'research.analysis.regions'
const block = (task: AiTask, tag: string): unknown => JSON.parse(new RegExp(`<${tag}>\\n([\\s\\S]*?)\\n</${tag}>`).exec(task.prompt)![1]!)

describe('research quality and insights', () => {
  let app: TestCore
  let ref: StudyRef
  const view = () => app.core.router.call('research.analysis', ref)
  const recalculate = (version = 1) => app.core.router.call('research.analysis.recalculate', { ...ref, version })
  const asked = (label: string) => app.engine.calls.filter((task) => task.label === label)
  const create = async (context: Record<string, string>) => {
    const seeded = seedChannel(app)
    const study = await app.core.router.call('research.create', {
      productId: seeded.productId, question: 'What did families buy?', hypothesis: 'Parents pay to avoid cleanup\nFamilies need help finding venues',
      pendingDecision: 'Which package to offer first?', ...context
    })
    ref = { productId: study.productId, studyId: study.id }
  }
  const collect = async () => {
    const [cleanup, venue] = assumptionsFor(app.core, ref.studyId, 1).map((a) => a.id)
    const fields = { situation: 'Family party', difficulty: 'Cleanup', action: '', outcome: '', spending: '' }
    webFinds(app.engine, [
      { ...fields, url: 'https://example.test/one', publishedAt: '2025-10-02', region: 'Miami',
        sourceText: 'We were in Miami and booked the whole birthday bundle for our seven year old because someone else would clean up afterwards.',
        summary: 'A Miami family bought a party package for a seven-year-old for the cleanup.', relevance: 'Described purchase', action: 'Bought package',
        payment: 'paid', price: '', scenario: 'purchase', theme: 'Cleanup', stances: [{ assumptionId: cleanup, stance: 'for' }, { assumptionId: venue, stance: 'unclear' }] },
      { ...fields, url: 'https://example.test/two', region: null,
        sourceText: 'Instead of throwing a big event we took our own food to the park, did all the tidying ourselves, and had a great time for nothing.',
        summary: 'A family simplified the celebration to a park picnic and cleaned up themselves.', relevance: 'An alternative', action: 'Simplified event',
        payment: 'free', price: '$0', scenario: 'alternative', theme: 'Cleanup', stances: [{ assumptionId: cleanup, stance: 'unclear' }, { assumptionId: venue, stance: 'unclear' }] },
      { ...fields, url: 'https://example.test/three', region: 'Orlando',
        sourceText: 'I am trying to find a suitable place in Orlando for my teenager but have not decided on any of the options yet.',
        summary: 'An Orlando parent of a teenager looked for a venue without booking.', relevance: 'No confirmed purchase', difficulty: 'Venue',
        payment: 'no_data', price: '', scenario: 'search', theme: 'Venue', stances: [{ assumptionId: venue, stance: 'for' }] }
    ])
    const { plan } = await app.core.router.call('research.search', ref)
    await app.core.router.call('research.search.run', { ...ref, version: 1, plan })
  }
  const script = () => {
    app.engine.on(CRITERIA, JSON.stringify({ conditions: ['Parent of a child aged 5 to 10', 'Lives in Miami', 'Lives in Miami'] }))
    app.engine.on(FIT, (task) => JSON.stringify({ stories: (block(task, 'stories') as { n: number; summary: string }[]).map(({ n, summary }) => ({ n, fit: {
      c1: /seven/.test(summary) ? 'fits' : /teenager/.test(summary) ? 'differs' : 'unknown',
      c2: /Miami/.test(summary) ? 'fits' : /Orlando/.test(summary) ? 'differs' : 'unknown'
    } })) }))
    app.engine.on(INSIGHTS, JSON.stringify({
      summary: ['One story shows a family paying so that someone else cleans up. Write to planner@example.test for more.', 'Another family made the party smaller.'],
      contradictions: ['One family paid for cleanup, another did it themselves; nobody says an offer was refused.'],
      recommendations: ['Do not choose the package yet: ask Miami parents what they were offered.'],
      observations: [{ title: 'Parents struggle to put together the programme of the party', text: 'Two stories describe choosing activities.', stories: [1, 3, 3, 99] }, { text: 'No title' }],
      gaps: [{ title: 'Whether anyone was offered a cleanup service', text: 'Were you offered cleanup, and what did you answer?' }]
    }))
  }
  beforeEach(() => { app = makeTestCore({ connectors: [new RedditConnector({ pacingMs: 0 })] }) })
  afterEach(async () => { await app.core.shutdown() })

  it('checks every story against the audience and place, reads the stories as a whole and saves both with the counts', async () => {
    await create({ audience: 'Parents of children aged 5 to 10', geography: 'Miami' })
    await collect()
    // Before a recalculation nothing is invented: no conditions, no reading, and the screen is told why.
    const before = await view()
    expect(before.current).toMatchObject({ fit: { criteria: [], pending: [] }, insights: null })
    expect(before.insightsIssue).toBe('The stories are not read as a whole yet. Recalculate to get the interpretation, the gaps and new observations.')
    script()
    const saved = await recalculate()
    const ids = saved.current.stories.map((story) => story.evidence.id)
    const by = (pattern: RegExp) => saved.current.stories.find((story) => pattern.test(story.evidence.summary))!.evidence.id
    // The conditions are the owner's description in parts, each once; every story is in exactly one answer of each condition.
    expect(saved.current.fit).toEqual({ pending: [], criteria: [
      { id: 'c1', title: 'Parent of a child aged 5 to 10', fits: [by(/seven/)], differs: [by(/teenager/)], unknown: [by(/picnic/)] },
      { id: 'c2', title: 'Lives in Miami', fits: [by(/Miami/)], differs: [by(/Orlando/)], unknown: [by(/picnic/)] }
    ] })
    const insights = saved.current.insights!
    expect(insights).toMatchObject({ storiesRead: 3, storiesTotal: 3, createdAt: expect.any(String),
      contradictions: ['One family paid for cleanup, another did it themselves; nobody says an offer was refused.'],
      recommendations: ['Do not choose the package yet: ask Miami parents what they were offered.'],
      gaps: [{ title: 'Whether anyone was offered a cleanup service', text: 'Were you offered cleanup, and what did you answer?' }] })
    // A contact the AI wrote does not reach the screen; a story number it made up names nothing; an observation needs its sentence.
    expect(insights.summary).toHaveLength(2)
    expect(insights.summary[0]).not.toContain('planner@example.test')
    expect(insights.observations).toEqual([{ title: 'Parents struggle to put together the programme of the party', text: 'Two stories describe choosing activities.', evidenceIds: [ids[0], ids[2]] }])
    expect(saved.insightsIssue).toBeUndefined()
    // The saved conclusion keeps its own copy beside the counts.
    expect(saved.snapshots[0]!.result).toMatchObject({ fit: saved.current.fit, insights })
    // One call each. The reading gets the rules of evidence, the assumptions with their stories and the fit, and no address of a source.
    expect([asked(CRITERIA), asked(FIT), asked(INSIGHTS)].map((calls) => calls.length)).toEqual([1, 1, 1])
    const prompt = asked(INSIGHTS)[0]!.prompt
    expect(prompt).toContain('did not refuse to pay')
    expect(prompt).toContain('They say nothing about how common it is')
    expect(prompt).not.toContain('example.test')
    // Stories are numbered in the order of the list (the latest first); the numbers stand for them in the assumptions.
    expect(block(asked(INSIGHTS)[0]!, 'study')).toMatchObject({ pendingDecision: 'Which package to offer first?',
      assumptions: [{ statement: 'Parents pay to avoid cleanup', storiesFor: [3], storiesAgainst: [], storiesSayingNothing: 2 }, { statement: 'Families need help finding venues', storiesFor: [1] }],
      sampleFit: [{ condition: 'Parent of a child aged 5 to 10', fits: 1, differs: 1, notSaid: 1 }, { condition: 'Lives in Miami', fits: 1, differs: 1, notSaid: 1 }] })
    expect(asked(FIT)[0]!.prompt).toContain('Never judge by likelihood')
  })

  it('asks the AI again only for what changed', async () => {
    await create({ audience: 'Parents of children aged 5 to 10', geography: 'Miami' })
    await collect()
    script()
    const first = await recalculate()
    await recalculate()
    expect([asked(CRITERIA), asked(FIT), asked(INSIGHTS)].map((calls) => calls.length)).toEqual([1, 1, 1])
    // A story leaves the sample: the reading is older than the stories and says so; only the reading is written again.
    const gone = first.current.stories[1]!.evidence.id
    await app.core.router.call('research.evidence.setIncluded', { ...ref, evidenceId: gone, included: false })
    expect((await view()).insightsIssue).toBe('The stories or the study changed after this was written. Recalculate to read them again.')
    const second = await recalculate()
    expect([asked(CRITERIA), asked(FIT), asked(INSIGHTS)].map((calls) => calls.length)).toEqual([1, 1, 2])
    expect(second.insightsIssue).toBeUndefined()
    expect(second.current.insights).toMatchObject({ storiesRead: 2, storiesTotal: 2 })
    expect(second.current.fit!.criteria[0]).toMatchObject({ fits: [expect.any(String)], differs: [expect.any(String)], unknown: [] })
    // Another audience: other conditions, and every story is checked against them.
    const study = await app.core.router.call('research.update', { ...ref, version: 1, changes: { audience: 'Grandparents' } })
    const waiting = await view()
    expect(waiting.current.fit).toEqual({ criteria: [], pending: [] })
    app.engine.on(CRITERIA, JSON.stringify({ conditions: ['Grandparent', 'Lives in Miami'] }))
    const third = await recalculate(study.version)
    expect([asked(CRITERIA), asked(FIT)].map((calls) => calls.length)).toEqual([2, 2])
    expect(third.current.fit!.criteria.map((criterion) => criterion.title)).toEqual(['Grandparent', 'Lives in Miami'])
    expect(third.current.fit!.pending).toEqual([])
  })

  it('saves the counts when the AI cannot read the stories, says why, and reads them at the next recalculation', async () => {
    await create({ geography: 'Miami' })
    await collect()
    app.engine.on(CRITERIA, JSON.stringify({ conditions: ['Lives in Miami'] }))
    const failed = await recalculate()
    expect(failed.snapshots).toHaveLength(1)
    expect(failed.snapshots[0]!.result).toMatchObject({ insights: null, sample: { stories: { evidenceIds: expect.arrayContaining([expect.any(String)]) } } })
    expect(failed.snapshots[0]!.result.sample.stories.evidenceIds).toHaveLength(3)
    expect(failed.insightsIssue).toBe('Research work could not finish. Try again when the source and AI engine are available.')
    // The conditions were worked out before the failure and are kept; the stories wait to be checked.
    expect(failed.current.fit).toMatchObject({ criteria: [{ title: 'Lives in Miami', fits: [], differs: [], unknown: [] }] })
    expect(failed.current.fit!.pending).toHaveLength(3)
    script()
    // An answer that leaves a story or a condition out is asked for once more, then refused: nothing is counted from half an answer.
    for (const label of [FIT, `${FIT}.repair`]) app.engine.on(label, JSON.stringify({ stories: [{ n: 1, fit: { c1: 'fits' } }] }))
    const half = await recalculate()
    expect(half.insightsIssue).toBe('The AI engine answered in a form that could not be used. Retry this step.')
    expect(half.current.fit!.pending).toHaveLength(3)
    script()
    const read = await recalculate()
    expect(read.insightsIssue).toBeUndefined()
    expect(read.current.fit!.pending).toEqual([])
    expect(read.current.insights!.summary).toHaveLength(2)
    expect(asked(CRITERIA)).toHaveLength(1)
  })

  it('reads the stories of a study that names no audience and no place, without conditions', async () => {
    await create({})
    await collect()
    script()
    const saved = await recalculate()
    expect(saved.current.fit).toEqual({ criteria: [], pending: [] })
    expect(saved.current.insights!.summary).toHaveLength(2)
    expect([asked(CRITERIA), asked(FIT), asked(INSIGHTS)].map((calls) => calls.length)).toEqual([0, 0, 1])
  })

  it('works out once where the stories read before the region rule happened, from their site, address and record, and leaves the owner\'s region alone', async () => {
    await create({ audience: 'Parents of children aged 5 to 10', geography: 'Miami' })
    await collect()
    script()
    const id = (pattern: RegExp) => (app.core.services.researchEvidence!.list(ref)).find((item) => pattern.test(item.summary))!.id
    const [picnic, teenager] = [id(/picnic/), id(/teenager/)]
    // Two stories read under the earlier rule, with no region worked out; the owner wrote the region of one of them.
    app.core.db.prepare("UPDATE research_evidence SET region = '', region_checked_at = NULL WHERE id IN (?, ?)").run(picnic, teenager)
    app.core.db.prepare("INSERT INTO research_corrections (evidence_id, field, value, corrected_at) VALUES (?, 'region', 'Orlando', '2026-12-19T00:00:00.000Z')").run(teenager)
    app.engine.on(REGIONS, (task) => JSON.stringify({ stories: (block(task, 'stories') as { n: number }[]).map(({ n }) => ({ n, region: 'United Kingdom' })) }))
    const saved = await recalculate()
    expect(asked(REGIONS)).toHaveLength(1)
    expect(block(asked(REGIONS)[0]!, 'stories')).toEqual([expect.objectContaining({ n: 1, site: 'example.test', address: 'https://example.test/two', summary: expect.stringMatching(/picnic/) })])
    expect(asked(REGIONS)[0]!.prompt).toContain('Never use the place of the study and never guess from likelihood.')
    const region = (evidenceId: string) => saved.current.stories.find((story) => story.evidence.id === evidenceId)!.evidence.region
    expect(region(picnic)).toBe('United Kingdom')
    expect(region(teenager)).toBe('Orlando')
    // The place condition is checked with the region the story now has; a region outside the place does not fit, a wider one does not tell.
    expect(asked(FIT).at(-1)!.prompt).toContain('a region outside the place of a condition (another city, county, state or country) differs from it; a region wider than that place (only its state or country) does not tell, so it is unknown.')
    expect((block(asked(FIT).at(-1)!, 'stories') as { region: string }[]).map((story) => story.region)).toContain('United Kingdom')
    // Once: the next recalculation does not ask again.
    await recalculate()
    expect(asked(REGIONS)).toHaveLength(1)
  })

  it('marks a story checked in one step, leaves the owner\'s own corrections, and is refused for another product', async () => {
    await create({})
    await collect()
    const [story, other] = (await view()).current.stories
    const id = story!.evidence.id
    expect(storyUnconfirmedLabelCount(story!)).toBeGreaterThan(5)
    await app.core.router.call('research.analysis.review', { ...ref, evidenceId: id, input: { label: 'payment', expectedValue: story!.payment, value: 'willing' } })
    const checked = await app.core.router.call('research.analysis.confirmStory', { ...ref, evidenceId: id })
    const now = checked.current.stories.find((item) => item.evidence.id === id)!
    expect(storyUnconfirmedLabelCount(now)).toBe(0)
    expect(now).toMatchObject({ payment: 'willing', reviews: { payment: 'corrected', scenario: 'confirmed', theme: 'confirmed' } })
    expect(now.stances.every((stance) => stance.review === 'confirmed')).toBe(true)
    expect(storyUnconfirmedLabelCount(checked.current.stories.find((item) => item.evidence.id === other!.evidence.id)!)).toBeGreaterThan(5)
    const foreign = seedChannel(app)
    await expect(app.core.router.call('research.analysis.confirmStory', { ...ref, productId: foreign.productId, evidenceId: other!.evidence.id })).rejects.toMatchObject({ code: 'not_found' })
  })

  it('asks again for a stance "against" given under the earlier rule, unless the owner reviewed it', async () => {
    await create({})
    const [cleanup, venue] = assumptionsFor(app.core, ref.studyId, 1).map((a) => a.id)
    const fields = { situation: 'Family party', difficulty: 'Cleanup', action: '', outcome: '', spending: '', payment: 'free', price: '', scenario: 'alternative', theme: 'Cleanup' }
    webFinds(app.engine, [
      { ...fields, url: 'https://example.test/self', sourceText: 'We took our own food to the park, did all the tidying ourselves, and had a great time for nothing at all.',
        summary: 'A family cleaned up themselves after a park picnic.', relevance: 'An alternative', stances: [{ assumptionId: cleanup, stance: 'against' }, { assumptionId: venue, stance: 'unclear' }] },
      { ...fields, url: 'https://example.test/refused', sourceText: 'The venue offered a cleaning crew for a fee and we said no thanks because we would rather do it ourselves.',
        summary: 'A family was offered paid cleanup and declined.', relevance: 'A refusal', stances: [{ assumptionId: cleanup, stance: 'against' }, { assumptionId: venue, stance: 'unclear' }] }
    ])
    const { plan } = await app.core.router.call('research.search', ref)
    await app.core.router.call('research.search.run', { ...ref, version: 1, plan })
    const story = async (pattern: RegExp) => (await view()).current.stories.find((item) => pattern.test(item.evidence.summary))!
    const counted = async () => (await view()).current.assumptions.find((a) => a.id === cleanup)!
    expect((await counted()).counter.evidenceIds).toHaveLength(2)
    // The owner looked at one of them and kept it.
    const kept = await story(/declined/)
    await app.core.router.call('research.analysis.review', { ...ref, evidenceId: kept.evidence.id, input: { label: 'stance', assumptionId: cleanup!, questionVersion: 1, expectedValue: 'against' } })
    // The step of migration 430 that makes the unreviewed ones wait.
    const step = /UPDATE research_evidence_versions SET labels_pending = 1 WHERE EXISTS[\s\S]*?;/.exec(MIGRATIONS.find((m) => m.id === 430)!.sql)![0]
    app.core.db.exec(step)
    expect(await story(/declined/)).toMatchObject({ pendingQuestionVersions: [] })
    const waiting = await story(/themselves after/)
    expect(waiting.pendingQuestionVersions).toEqual([1])
    expect((await counted()).counter.evidenceIds).toEqual([kept.evidence.id])
    // The next recalculation asks under the new rule, and the answer replaces the earlier one.
    app.engine.on('research.analysis.label', JSON.stringify({ ...fields, stances: [{ assumptionId: cleanup, stance: 'unclear' }, { assumptionId: venue, stance: 'unclear' }] }))
    script()
    await recalculate()
    expect(asked('research.analysis.label')).toHaveLength(1)
    expect(asked('research.analysis.label')[0]!.prompt).toContain('Doing a thing oneself, or not mentioning it, is unclear')
    expect((await story(/themselves after/)).stances.find((stance) => stance.id === cleanup)).toMatchObject({ stance: 'unclear', review: 'unconfirmed' })
    expect(await counted()).toMatchObject({ counter: { evidenceIds: [kept.evidence.id] }, suggestedState: 'insufficient' })
    expect((await story(/themselves after/)).pendingQuestionVersions).toEqual([])
  })

  it('tells the AI that doing a thing oneself is not a stance against paying for it', () => {
    expect(LABEL_INSTRUCTIONS).toContain('against only when the story itself states the opposite')
    expect(LABEL_INSTRUCTIONS).toContain('Doing a thing oneself, or not mentioning it, is unclear')
  })
})
