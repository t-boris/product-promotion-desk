// The Conclusions tab of a study: the decision of the owner, the reading of the stories, the themes, and what is missing with the work of Continue research on it.

// The fixture comes first: it puts the stand-ins in place before React and the tabs are loaded.
import { Conclusions, assumption, emptySample, held, invoke, presses, russian, sampleOf, story, study, studyFixture } from './research-sources-render-fixture'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { AnalysisResult, AnalysisStory, AnalysisView, ExpansionRun, ResearchDraftTarget, ResearchTheme, StudyDetail } from '../shared/research'
import { DEFAULT_RESEARCH_FILTERS as REVIEW_DEFAULT_FILTERS, computeFilteredSample as filteredSampleOf, computeFilteredThemes as filteredThemesOf } from '../shared/research-filters'

describe('the sources of a study', () => {
  it('carries the owner decision forward while leaving a different snapshot correction empty', async () => {
    const { ConclusionsTab } = await import('../renderer/src/pages/research/ConclusionsTab')
    const { DEFAULT_RESEARCH_FILTERS } = await import('../shared/research-filters')
    const result = { questionVersion: 1, stories: [], sample: emptySample, themes: [], assumptions: [], collectionIssues: [] }
    const view = {
      current: result, snapshots: [{ id: 'new', createdAt: studyFixture.updatedAt, result }, { id: 'old', createdAt: studyFixture.updatedAt, result }],
      decisions: [{ id: 'd', snapshotId: 'old', questionVersion: 1, status: 'decided' as const, decision: 'Try cleanup', nextTest: 'Interview a family', conclusionCorrection: 'Earlier correction', createdAt: studyFixture.updatedAt }],
      metrics: { correctedLabels: 0, labelCorrectionEvents: 0, decisionCorrections: 1, correctedConclusions: 1 }
    }
    const props = { study: studyFixture, view, legacyConclusions: [], filteredCounted: [], filteredSample: emptySample,
      filteredThemes: [], filters: DEFAULT_RESEARCH_FILTERS, onDrilldown: () => {}, onClearFilters: () => {}, onReload: () => {} }
    const next = renderToStaticMarkup(createElement(ConclusionsTab, props))
    expect(next).toContain('Try cleanup')
    expect(next).toContain('Interview a family')
    expect(next).not.toContain('Earlier correction')
    expect(next).toMatch(/data-testid="research-conclusion-correction"><\/textarea>/)
    const earlier = renderToStaticMarkup(createElement(ConclusionsTab, { ...props, view: { ...view, snapshots: view.snapshots.slice(1) } }))
    expect(earlier).toContain('Earlier correction')
    expect(earlier).toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-save-decision"/)
    expect(earlier).toContain('No changes to save.')
    expect(earlier).toContain('No changes to the conclusion correction.')
    const insufficient = renderToStaticMarkup(createElement(ConclusionsTab, { ...props, view: {
      ...view, snapshots: view.snapshots.slice(1), decisions: [{ ...view.decisions[0]!, status: 'insufficient' }]
    } }))
    expect(insufficient).toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-mark-insufficient"/)
    expect(insufficient).toContain('Data is already marked as insufficient.')
  })

  it('says so when there is nothing yet, and lists earlier conclusions as they were recorded', () => {
    expect(renderToStaticMarkup(createElement(Conclusions, { conclusions: [] }))).toBe('')
    const listed = renderToStaticMarkup(createElement(Conclusions, {
      conclusions: [{ id: 'k', studyId: 's', questionVersion: 1, text: 'Families pay for cleanup.', createdAt: '2026-12-17T10:00:00.000Z', evidence: [{ evidenceId: 'a', url: 'https://reddit.com/comments/a', origin: 'community', channel: 'r/Miami', summary: 'Summary a', quote: '' }] }]
    }))
    expect(listed).toContain('Families pay for cleanup.')
    expect(listed).toMatch(/1 <span>sources<\/span>/)
  })
})

describe('what the study tabs show after the third review', () => {
  it('R60 and R135: a theme card lists each story once and carries no count of unconfirmed labels', async () => {
    const { ConclusionsTab } = await import('../renderer/src/pages/research/ConclusionsTab')
    const render = (stories: AnalysisStory[], shape: (themes: ResearchTheme[]) => ResearchTheme[] = (themes) => themes) => {
      const sample = sampleOf(stories)
      const result = { questionVersion: 1, stories, sample, assumptions: [], themes: [], collectionIssues: [] }
      const themes = shape(filteredThemesOf(result, stories))
      const markup = renderToStaticMarkup(createElement(ConclusionsTab, {
        study, view: { current: { ...result, themes }, snapshots: [], decisions: [], metrics: { correctedLabels: 0, labelCorrectionEvents: 0, decisionCorrections: 0, correctedConclusions: 0 } },
        legacyConclusions: [], filteredCounted: stories, filteredSample: filteredSampleOf(sample, stories), filteredThemes: themes,
        filters: REVIEW_DEFAULT_FILTERS, onDrilldown: () => {}, onClearFilters: () => {}, onReload: () => {}
      }))
      return markup.slice(markup.indexOf('data-testid="research-theme-card"'))
    }
    const stories = [
      story('one', { payment: 'paid', scenario: 'alternative', stances: [] }),
      story('two', { payment: 'no_data', scenario: 'purchase', stances: [] }),
      story('three', { payment: 'willing', scenario: 'search', stances: [] })
    ]
    const card = render(stories)
    // DEC-079: a purchase is stronger evidence of demand than a stated willingness to pay, so the two are counted apart.
    expect(card).toMatch(/Bought or paid<\/span>: 2\b/)
    expect(card).toMatch(/Willing to pay, no payment<\/span>: 1\b/)
    expect(card).not.toContain('Paid or willing stories')
    expect(card).toMatch(/Alternatives and unconfirmed searches<\/span>: 0\b/)
    expect(card).toMatch(/Unclear stories<\/span>: 0\b/)
    expect(card).not.toContain('unconfirmed labels')
    expect(card).toContain('A purchase is stronger evidence of demand than a willingness to pay.')
    const reviewed = render(stories.map((item) => ({ ...item, reviews: { ...item.reviews, theme: 'confirmed', payment: 'confirmed', scenario: 'corrected' } }) as AnalysisStory))
    expect(reviewed).toMatch(/Bought or paid<\/span>: 2\b/)
    // A conclusion saved before the split keeps its one line and its own sentence about the order.
    const older = render(stories, (themes) => themes.map(({ paid: _paid, willing: _willing, ...theme }) => theme))
    expect(older).toMatch(/Paid or willing stories<\/span>: 3\b/)
    expect(older).not.toContain('Bought or paid')
    expect(older).not.toContain('A purchase is stronger evidence of demand than a willingness to pay.')
    for (const text of ['Bought or paid', 'Willing to pay, no payment',
      'Each story is counted once: a purchase or a payment comes first, then a stated willingness to pay, then an alternative or a search without a deal. A purchase is stronger evidence of demand than a willingness to pay.'])
      expect(russian(text), text).not.toBe(text)
  })

  it('shows the reading of the stories above the counts, the fit of the sample with its stories, and adds an observation to the assumptions on one press', async () => {
    const { ConclusionsTab } = await import('../renderer/src/pages/research/ConclusionsTab')
    const stories = [story('one'), story('two'), story('three')]
    const sample = sampleOf(stories)
    const result = { questionVersion: 1, stories, sample, themes: [], assumptions: [assumption()], collectionIssues: [] }
    const metrics = { correctedLabels: 0, labelCorrectionEvents: 0, decisionCorrections: 0, correctedConclusions: 0 }
    const opened: unknown[][] = []
    const render = (current: AnalysisResult, over: Partial<AnalysisView> = {}, shown: StudyDetail = { ...study, audience: 'Parents' }) => renderToStaticMarkup(createElement(ConclusionsTab, {
      study: shown, view: { current, snapshots: [], decisions: [], metrics, ...over }, legacyConclusions: [], filteredCounted: stories, filteredSample: sample, filteredThemes: [],
      filters: REVIEW_DEFAULT_FILTERS, onDrilldown: (...args: unknown[]) => { opened.push(args) }, onClearFilters: () => {}, onReload: () => {}
    }))
    // Nothing written yet: the screen says so and invents no numbers.
    const waiting = render({ ...result, fit: { criteria: [], pending: [] }, insights: null }, { insightsIssue: 'The stories are not read as a whole yet. Recalculate to get the interpretation, the gaps and new observations.' })
    expect(waiting).toContain('data-testid="research-insights-issue"')
    expect(waiting).toContain('The stories are not checked against the audience and the place yet. Recalculate to check them.')
    expect(waiting).not.toContain('data-testid="research-fit"')
    expect(waiting).not.toContain('What the stories say')
    expect(render({ ...result, fit: { criteria: [], pending: [] }, insights: null }, {}, { ...study, geography: '' }))
      .toContain('Describe the audience and the place in Edit study: each story is then checked against them.')

    presses.clear()
    const insights = { createdAt: '2026-12-18T12:00:00.000Z', storiesRead: 3, storiesTotal: 3, summary: ['Families pay to save time.', 'Some make the party smaller.'],
      contradictions: ['One paid, one did not.'], recommendations: ['Ask what was offered.'],
      observations: [{ title: 'Parents struggle with the programme', text: 'Two stories say so.', evidenceIds: ['one', 'three'] }, { title: 'Cleanup matters.', text: '', evidenceIds: [] }],
      gaps: [{ title: 'Whether cleanup was offered', text: 'Were you offered cleanup?' }] }
    const fit = { pending: ['three'], criteria: [{ id: 'c1', title: 'Parent of a child aged 5 to 10', fits: ['one'], differs: [], unknown: ['two'] }] }
    const full = render({ ...result, fit, insights })
    expect(full).not.toContain('data-testid="research-insights-issue"')
    // The reading stands above the counts, and is marked as the AI's.
    expect(full.indexOf('What the stories say')).toBeLessThan(full.indexOf('The counts'))
    expect(full.indexOf('data-testid="research-insights"')).toBeLessThan(full.indexOf('data-testid="research-conclusion-outcomes"'))
    for (const text of ['Families pay to save time.', 'Some make the party smaller.', 'One paid, one did not.', 'Ask what was offered.', 'Whether cleanup was offered', 'Were you offered cleanup?',
      'Written by the AI from the stories', 'It is a reading of the stories, not a count: the numbers below are the evidence.']) expect(full).toContain(text)
    // The AI's own words are never run through the dictionary.
    expect(full).toContain('<p translate="no">Families pay to save time.</p>')
    // An observation that is already an assumption (whatever its punctuation) is marked, the other can be added.
    expect(full.match(/data-testid="research-insights-add-assumption"/g)).toHaveLength(1)
    expect(full).toContain('Added to assumptions')
    presses.get('research-insights-add-assumption')![0]()
    await Promise.resolve()
    expect(invoke.mock.calls).toEqual([['research.update', { productId: 'p', studyId: 's', version: 1, changes: { hypothesis: 'Cleanup matters\nParents struggle with the programme' } }]])
    // The numbers of the fit are the stories behind them.
    expect(full).toMatch(/Parent of a child aged 5 to 10<\/td>.*data-testid="research-fit-fits">1<\/button>.*disabled=""[^>]*data-testid="research-fit-differs">0<\/button>.*data-testid="research-fit-unknown">1<\/button>/)
    presses.get('research-fit-unknown')![0]()
    expect(opened.at(-1)).toEqual(['Not said', ['two'], { detail: 'Parent of a child aged 5 to 10', detailLiteral: true }])
    expect(full).toMatch(/Stories not checked yet<\/span>: 1\./)
    // A conclusion saved before the stories were read shows today's reading beside its own counts.
    const older = render({ ...result, fit, insights }, { snapshots: [{ id: 'n1', createdAt: '2026-12-17T10:00:00.000Z', result }] })
    expect(older).toContain('Families pay to save time.')
    expect(older).toContain('data-testid="research-fit"')
    // Under a filter the reading of the whole sample is not shown as if it were about the filtered stories.
    const narrowed = renderToStaticMarkup(createElement(ConclusionsTab, {
      study, view: { current: { ...result, fit, insights }, snapshots: [], decisions: [], metrics }, legacyConclusions: [], filteredCounted: stories.slice(0, 1), filteredSample: sampleOf(stories.slice(0, 1)),
      filteredThemes: [], filters: { ...REVIEW_DEFAULT_FILTERS, region: 'Miami' }, onDrilldown: () => {}, onClearFilters: () => {}, onReload: () => {}
    }))
    expect(narrowed).not.toContain('Families pay to save time.')
    expect(narrowed).toContain('The reading of the stories and the fit of the sample are written for all included stories. Clear the filters to see them.')
    for (const text of ['What the stories say', 'Contradictions', 'What to do', 'New observations', 'What is missing', 'To find out', 'How well the stories fit the study', 'Condition', 'Fits',
      'Does not fit', 'Not said', 'Add to assumptions', 'Added to assumptions', 'Stories behind the observation', 'The counts', 'Stories not checked yet', 'Written by the AI from the stories',
      'What the stories show and none of your assumptions covers. Add one to the assumptions to have every story checked against it.',
      'A story fits a condition only when it says so itself. "Not said" is not a mismatch: the story does not tell.',
      'The stories or the study changed after this was written. Recalculate to read them again.']) expect(russian(text), text).not.toBe(text)
  })

  it('DEC-079: shows each gap with the next action of the program and what the last run did, and continues within the limits the owner set', async () => {
    const { ConclusionsTab } = await import('../renderer/src/pages/research/ConclusionsTab')
    const stories = [story('one'), story('two'), story('three')]
    const sample = sampleOf(stories)
    const metrics = { correctedLabels: 0, labelCorrectionEvents: 0, decisionCorrections: 0, correctedConclusions: 0 }
    const opened: unknown[][] = []
    const insights = (gaps: NonNullable<AnalysisResult['insights']>['gaps']) => ({ createdAt: '2026-12-18T12:00:00.000Z', storiesRead: 3, storiesTotal: 3,
      summary: ['Families pay to save time.'], contradictions: [], recommendations: [], observations: [], gaps })
    const gaps = [
      { title: 'No stories from Miami', text: 'Where Miami parents talk.', action: 'search' as const, next: 'Find local parent communities' },
      { title: 'The cost of services is unknown', text: 'What families paid.', action: 'search' as const, next: 'Find discussions of actual costs' },
      { title: 'Too little about cleanup', text: 'Who cleaned up.', action: 'ask' as const, next: 'Prepare a separate question for parents' },
      { title: 'Why families refused', text: 'Reasons not to hire.' }
    ]
    const run = (over: Partial<ExpansionRun> = {}): ExpansionRun => ({
      id: 'r1', questionVersion: 1, limits: { iterations: 3, requests: 60 }, used: 57, running: false, outcome: 'no_new', detail: null,
      startedAt: '2026-12-18T12:00:00.000Z', finishedAt: '2026-12-18T12:20:00.000Z',
      rounds: [{ iteration: 1, steps: [
        { gap: 'No stories from Miami', action: 'search', next: 'Find local parent communities', status: 'found', evidenceIds: ['three'], known: 4 },
        { gap: 'the cost of services is unknown.', action: 'search', next: 'Find discussions of actual costs', status: 'nothing_new', evidenceIds: [], known: 10 },
        { gap: 'Too little about cleanup', action: 'ask', next: 'Prepare a separate question for parents', status: 'proposed', evidenceIds: [], known: 0,
          question: { title: 'Who cleaned up after your party?', text: 'Tell us who cleaned up and what it cost.' } },
        { gap: 'No prices from Orlando', action: 'search', next: 'Find Orlando discussions of prices', status: 'found', evidenceIds: ['two'], known: 0 }
      ] }],
      ...over
    })
    const render = (current: AnalysisResult, last: ExpansionRun | null, latest = last?.rounds.flatMap((round) => round.steps) ?? []) => {
      held.queryAnswers = { 'research.expansion': { data: { last, latest, proposals: [] } } }
      return renderToStaticMarkup(createElement(ConclusionsTab, {
        study, view: { current, snapshots: [], decisions: [], metrics }, legacyConclusions: [], filteredCounted: stories, filteredSample: sample, filteredThemes: [],
        filters: REVIEW_DEFAULT_FILTERS, onDrilldown: (...args: unknown[]) => { opened.push(args) }, onClearFilters: () => {}, onReload: () => {}
      }))
    }
    const result = { questionVersion: 1, stories, sample, themes: [], assumptions: [assumption()], collectionIssues: [], fit: { criteria: [], pending: [] }, insights: insights(gaps) }
    const done = render(result, run())
    const table = /data-testid="research-coverage".*?<\/table>/s.exec(done)![0]
    expect(table).toMatch(/<th>Gap<\/th><th>Next action of the program<\/th><th class="research-coverage-result">Result so far<\/th>/)
    expect(table.match(/data-testid="research-coverage-row"/g)).toHaveLength(4)
    // Each row: the gap, the action with what the program will do, and what the last run did (matched whatever the case and closing punctuation).
    expect(table).toMatch(/No stories from Miami.*>Search<\/span> <span translate="no">Find local parent communities<\/span>.*New stories<\/span>: 1<\/button>.*known addresses skipped<\/span>: 4/s)
    expect(table).toMatch(/The cost of services is unknown.*Nothing new<\/span>.*known addresses skipped<\/span>: 10/s)
    expect(table).toMatch(/Too little about cleanup.*>Question<\/span> <span translate="no">Prepare a separate question for parents<\/span>.*Question proposed in Questions/s)
    expect(table).toMatch(/Why families refused.*Recalculate to plan the next action\..*Not done yet/s)
    // A gap the last run worked on and the new reading no longer names stays in the table with what was done about it.
    expect(table).toMatch(/data-testid="research-coverage-dropped">.*No prices from Orlando.*The new reading of the stories no longer names this gap\..*New stories<\/span>: 1/s)
    // The plain list of gaps is gone: the table is in its place.
    expect(done).not.toContain('data-testid="research-insights-gaps"')
    // The new stories of a gap open as stories.
    presses.get('research-coverage-new')![0]()
    expect(opened.at(-1)).toEqual(['New stories of the continued research', ['three'], { detail: 'No stories from Miami', detailLiteral: true }])
    // The run in one line, and the limits start from the last run's.
    expect(done).toMatch(/Last run<\/span>: <span>iteration<\/span> 1 <span>of<\/span> 3 · <span>AI requests used<\/span> 57 <span>of<\/span> 60 · <span>new stories<\/span> 2 · <span>known addresses skipped<\/span> 14/)
    expect(done).toContain('The last round found no new stories.')
    expect(done).toMatch(/data-testid="research-coverage-iterations" value="3"/)
    expect(done).toMatch(/data-testid="research-coverage-requests" value="60"/)
    expect(done).toContain('data-testid="research-coverage-rounds"')
    expect(done).not.toContain('data-testid="research-stop-continuing"')
    presses.get('research-continue-research')![0]()
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('research.expansion.run', { productId: 'p', studyId: 's', version: 1, limits: { iterations: 3, requests: 60 } }))

    // While it runs: Stop instead of a second start, and the limits are fixed.
    const running = render(result, run({ running: true, outcome: null, finishedAt: null }))
    expect(running).toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-continue-research"/)
    expect(running).toContain('data-testid="research-stop-continuing"')
    expect(running).toMatch(/disabled=""[^>]*data-testid="research-coverage-iterations"/)
    expect(running).toMatch(/Continuing<\/span>: <span>iteration<\/span> 1 <span>of<\/span> 3/)
    presses.get('research-stop-continuing')![0]()
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('research.expansion.stop', { productId: 'p', studyId: 's' }))

    // Before the first run the defaults are offered; with nothing missing there is nothing to continue, and the button says why.
    const first = render(result, null)
    expect(first).toMatch(/data-testid="research-coverage-iterations" value="2"/)
    expect(first).toMatch(/data-testid="research-coverage-requests" value="80"/)
    expect(first).not.toContain('data-testid="research-coverage-run"')
    const complete = render({ ...result, insights: insights([]) }, null)
    expect(complete).toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-continue-research"/)
    expect(complete).toContain('The reading of the stories names nothing missing.')
    // What an earlier run did about a gap stays in its row after a later run that did not touch it.
    const earlier = render(result, run({ id: 'r2', rounds: [] }), [{ gap: 'Why families refused', action: 'search', next: 'Find', status: 'nothing_new', evidenceIds: [], known: 3 }])
    expect(/data-testid="research-coverage".*?<\/table>/s.exec(earlier)![0]).toMatch(/Why families refused.*Nothing new<\/span>.*known addresses skipped<\/span>: 3/s)
    // A run cut by a restart says so.
    expect(render(result, run({ outcome: 'interrupted' }))).toContain('Interrupted: the application was closed while it worked.')

    for (const text of ['What is missing and what the program will do', 'Gap', 'Next action of the program', 'Result so far', 'Search', 'Question',
      'New stories', 'known addresses skipped', 'Nothing new', 'Question proposed in Questions', 'Recalculate to plan the next action.', 'Not done yet',
      'Iterations', 'AI requests', 'Continue research', 'Stop', 'Last run', 'Continuing', 'iteration', 'AI requests used', 'new stories', 'What the last run did', 'Round',
      'The last round found no new stories.', 'The reading of the stories names nothing missing.', 'Interrupted: the application was closed while it worked.',
      'Stopped before it finished', 'Not done', 'The limit of AI requests of this run was reached.', 'The new reading of the stories no longer names this gap.', 'Choose 1 to 5 iterations and 10 to 500 AI requests.',
      'Continue research acts on these rows: it searches the web for each "Search" row and never reads a page the study already has, and it prepares a question for each "Question" row. Nothing is posted. Then it reads the stories again and repeats with the new gaps, within the limits below.'])
      expect(russian(text), text).not.toBe(text)
    expect(russian('Choose 1 to 5 iterations and 10 to 500 AI requests.')).toBe('Выберите от 1 до 5 итераций и от 10 до 500 запросов к ИИ.')
  })

  it('DEC-079: offers the questions Continue research proposed in the draft, and one press puts a question into it; nothing is posted', async () => {
    const { QuestionsPanel } = await import('../renderer/src/pages/research/QuestionsPanel')
    const proposal = { gap: 'Too little about cleanup', title: 'Who cleaned up after your party?', text: 'Tell us who cleaned up and what it cost.' }
    const target: ResearchDraftTarget = {
      channelId: 'c1', platform: 'reddit', target: 'r/Miami', destination: 'https://www.reddit.com/r/Miami/',
      accountId: 'a1', author: 'maria', identity: 'maria', role: 'Founder', profileKind: 'personal',
      disclosure: 'Disclosure: I am affiliated with VIVAA.', key: 'k1'
    }
    const questions = (targets: ResearchDraftTarget[]) => ({ data: { questionVersion: 1, targets, drafts: [], threads: [], suggestion: { title: 'Suggested title', text: 'Suggested text' } } })
    held.queryAnswers = {
      'research.questions': questions([target]),
      'research.expansion': { data: { last: null, proposals: [proposal] } }
    }
    held.preserveFormState = true
    const screen = () => { held.hookNumber = 0; return renderToStaticMarkup(createElement(QuestionsPanel, { study })) }
    const before = screen()
    expect(before).toContain('Questions proposed by Continue research')
    expect(before).toMatch(/For the gap<\/span>: <span translate="no">Too little about cleanup<\/span>/)
    expect(before).toContain('Who cleaned up after your party?')
    expect(before).toMatch(/data-testid="research-draft-title" value="Suggested title"/)
    presses.get('research-use-proposed-question')![0]()
    const after = screen()
    expect(after).toMatch(/data-testid="research-draft-title" value="Who cleaned up after your party\?"/)
    expect(after).toContain('>Tell us who cleaned up and what it cost.</textarea>')
    expect(invoke).not.toHaveBeenCalled()
    for (const text of ['Questions proposed by Continue research', 'For the gap', 'Use this question',
      'Each question asks about a gap that public discussions did not fill. Nothing was posted. Use one to fill the draft, then edit it.']) expect(russian(text), text).not.toBe(text)
    // Without a community and account there is no draft to fill: the question can be read, the press is not offered.
    held.queryAnswers['research.questions'] = questions([])
    expect(screen()).toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-use-proposed-question"/)
    // No proposals, no block.
    held.queryAnswers['research.expansion'] = { data: { last: null, proposals: [] } }
    expect(screen()).not.toContain('Questions proposed by Continue research')
  })
})
