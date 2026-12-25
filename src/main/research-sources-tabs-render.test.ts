// The tabs of a study together: the routed page from a count to its records, every tab over one sample, and the filters they share.

// The fixture comes first: it puts the stand-ins in place before React and the tabs are loaded.
import { emptySample, held, presses, sampleOf, source, story, storyFixture, study, studyFixture } from './research-sources-render-fixture'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { AnalysisStory, Evidence } from '../shared/research'
import { translateText } from '../shared/i18n'
import { DEFAULT_RESEARCH_FILTERS as REVIEW_DEFAULT_FILTERS } from '../shared/research-filters'

describe('the sources of a study', () => {
  it('renders the routed study from answered queries, presses a unit count and opens its exact records', async () => {
    const { ResearchPage } = await import('../renderer/src/pages/Research')
    const { computeFilteredSample } = await import('../shared/research-filters')
    const a = storyFixture(source('a'), {
      effectiveOrigin: 'reply', questionVersions: [1, 2],
      stances: [
        { id: 'assumption-old', statement: 'Earlier assumption', questionVersion: 1, stance: 'for', review: 'unconfirmed' },
        { id: 'assumption-new', statement: 'Later assumption', questionVersion: 2, stance: 'against', review: 'confirmed' }
      ]
    })
    const b = storyFixture(source('b'))
    const stories = [a, b]
    const sample = computeFilteredSample({
      ...emptySample,
      threads: [
        { id: 't1', url: 'https://reddit.com/comments/a', evidenceIds: ['a'] },
        { id: 't2', url: 'https://reddit.com/comments/b', evidenceIds: ['b'] }
      ],
      messages: [
        { id: 'm1', url: 'https://reddit.com/comments/a/_/1', evidenceIds: ['a'] },
        { id: 'm2', url: 'https://reddit.com/comments/a/_/2', evidenceIds: ['a'] }
      ]
    }, stories)
    const view = {
      current: { questionVersion: 1, stories, sample, themes: [], assumptions: [], collectionIssues: [] },
      snapshots: [], decisions: [], metrics: { correctedLabels: 0, labelCorrectionEvents: 0, decisionCorrections: 0, correctedConclusions: 0 }
    }
    // A just-created study may not yet exist in the list query; its owned detail is authoritative.
    held.queryAnswers = { 'research.list': { data: [] }, 'research.get': { data: studyFixture },
      'research.analysis': { data: view }, 'research.evidence': { data: { items: [a.evidence, b.evidence], conclusions: [] } },
      'research.replies': { data: { threads: [], manualLinks: [], manualChannels: [], clarificationSuggestion: '' } } }
    window.location.hash = '#/research/s/statistics'
    held.preserveSelection = true
    const screen = () => { held.hookNumber = 0; return renderToStaticMarkup(createElement(ResearchPage)) }
    const stats = screen()
    expect(stats).toContain('What was difficult?')
    for (const tab of ['assumptions', 'questions', 'answers', 'statistics', 'conclusions']) {
      expect(stats).toContain(`aria-controls="research-panel-${tab}"`)
      expect(stats).toContain(`id="research-panel-${tab}"`)
    }
    expect(stats).toMatch(/data-testid="research-stat-messages"><strong>2<\/strong>/)
    presses.get('research-stat-messages')![0]()
    expect(window.location.hash).toBe('#/research/s/answers')
    const answers = screen()
    expect(answers).toContain('data-unit-id="m1"')
    expect(answers).toContain('data-unit-id="m2"')
    expect(answers).toContain('data-evidence-id="a"')
    expect(answers).not.toContain('data-evidence-id="b"')
    expect(held.savedSelection?.evidenceIds).toEqual(['a'])

    // A saved count keeps its frozen story even when current owner changes the outcome.
    held.queryAnswers['research.analysis'] = { data: { ...view, snapshots: [{ id: 'snap', createdAt: studyFixture.updatedAt, result: {
      ...view.current, stories: [{ ...a, evidence: { ...a.evidence, url: '[link removed for privacy]' } }, b]
    }, privacyRedaction: { reason: 'privacy', redactedAt: studyFixture.updatedAt, fields: ['summary', 'url'] } }],
      current: { ...view.current, stories: [storyFixture(a.evidence, { scenario: 'search' }), b] } } }
    held.savedSelection = undefined
    held.selectionSlot = undefined
    window.location.hash = '#/research/s/conclusions'
    presses.clear()
    const conclusion = screen()
    expect(conclusion).toMatch(/data-testid="research-conclusion-outcome-purchase"[^>]*>2<\/button>/)
    presses.get('research-conclusion-outcome-purchase')![0]()
    expect(held.savedSelection).toMatchObject({ snapshotId: 'snap', evidenceIds: ['a', 'b'] })
    const frozen = screen()
    expect(frozen).toContain('Saved conclusion records')
    expect(frozen).toContain('Described purchases')
    expect(frozen).not.toContain('Searches without confirmed deal')
    expect(frozen).not.toContain('research-source-exclude')
    expect(frozen).toContain('Personal details have been removed from this saved conclusion.')
    expect(frozen).toContain('Source address removed for privacy.')
    expect(frozen).not.toContain('href="[link removed for privacy]"')
    // A label the owner has not touched carries no mark: it is used as the AI gave it.
    expect(frozen).toMatch(/Described purchases.*Completed payment/)
    expect(frozen).toMatch(/Earlier assumption.*For/)
    expect(frozen).not.toContain('not confirmed')
    expect(frozen).toMatch(/Later assumption.*Against.*Confirmed by you/)

    // Clicking the v1 row sets an exact version scope independently of the shared filter.
    held.queryAnswers['research.get'] = { data: { ...studyFixture, version: 2, history: [
      ...studyFixture.history, { version: 2, question: 'What changed?', createdAt: studyFixture.updatedAt }
    ] } }
    held.queryAnswers['research.analysis'] = { data: view }
    held.queryAnswers['research.questions'] = { data: { questionVersion: 2, targets: [], drafts: [], threads: [], suggestion: { title: '', text: '' } } }
    held.savedSelection = undefined
    held.selectionSlot = undefined
    window.location.hash = '#/research/s/questions'
    presses.clear()
    expect(screen()).toContain('Question versions and tested assumptions')
    presses.get('research-version-answers-1')![0]()
    expect(held.savedSelection).toMatchObject({ questionVersion: 1, evidenceIds: ['a', 'b'] })
    const versionAnswers = screen()
    expect(versionAnswers).toContain('Earlier assumption')
    expect(versionAnswers).not.toContain('Later assumption')
    expect(versionAnswers).not.toContain('unconfirmed labels')
    held.preserveSelection = false
    held.queryAnswers['research.get'] = { error: 'Study not found in this product.' }
    const unavailable = screen()
    expect(unavailable).toContain('Study unavailable')
    expect(unavailable).toContain('All studies')
    expect(unavailable).not.toContain('What was difficult?')
    expect(window.location.hash).toBe('#/research/s/answers')
    held.queryAnswers['research.get'] = { data: studyFixture }
    held.queryAnswers['research.analysis'] = { error: 'Analysis failed.' }
    const failure = screen()
    expect(failure).toContain('Analysis failed.')
    expect(failure).toContain('Retry analysis')
    expect(failure).not.toContain('Loading analysis')
  })

  it('renders Assumptions, Questions, Statistics, Conclusions and SharedFilterBar with qualitative states, exact drill-down, disabled publishing and Russian strings (I-7)', async () => {
    const { AssumptionsTab } = await import('../renderer/src/pages/research/AssumptionsTab')
    const { QuestionsTab } = await import('../renderer/src/pages/research/QuestionsTab')
    const { StatisticsTab } = await import('../renderer/src/pages/research/StatisticsTab')
    const { ConclusionsTab } = await import('../renderer/src/pages/research/ConclusionsTab')
    const { SharedFilterBar } = await import('../renderer/src/pages/research/SharedFilterBar')
    const { DEFAULT_RESEARCH_FILTERS, computeFilteredSample, computeFilteredThemes } = await import('../shared/research-filters')

    const study = {
      id: 's1', productId: 'p1', question: 'What should VIVAA offer Miami parents first?', version: 2,
      audience: 'Parents of 3–8 y.o.', geography: 'Miami', language: 'English', period: 'Last 24 months',
      hypothesis: 'Parents pay for cleanup\nFinding a venue is hardest', pendingDecision: 'Pick first paid offer', changeCondition: '',
      stage: 'summary' as const, paused: false, newReplies: 2, summaryVersion: 1, summaryStale: true,
      createdAt: '2026-12-17T10:00:00.000Z', updatedAt: '2026-12-18T10:00:00.000Z',
      history: [
        { version: 2, question: 'What should VIVAA offer Miami parents first?', createdAt: '2026-12-18T09:00:00.000Z' },
        { version: 1, question: 'What did Miami parents struggle with?', createdAt: '2026-12-17T10:00:00.000Z' }
      ],
      scheduledPosts: []
    }
    const baseStory = (id: string, over: Record<string, unknown> = {}, ev: Partial<Evidence> = {}) => ({
      evidence: source(id, ev),
      questionVersion: 1,
      labelled: true,
      payment: 'paid' as const,
      price: null,
      scenario: 'purchase' as const,
      theme: 'Cleanup',
      reviews: {
        situation: 'unconfirmed' as const, difficulty: 'unconfirmed' as const, action: 'unconfirmed' as const,
        outcome: 'unconfirmed' as const, spending: 'unconfirmed' as const, payment: 'unconfirmed' as const,
        price: 'unconfirmed' as const, scenario: 'unconfirmed' as const, theme: 'unconfirmed' as const
      },
      stances: [{ id: 'a1', statement: 'Parents pay for cleanup', questionVersion: 1, stance: 'for' as const, review: 'unconfirmed' as const }],
      ...over
    })
    const stories = [
      baseStory('e1', { payment: 'paid', scenario: 'purchase' }, { region: 'Miami', origin: 'reply' }),
      baseStory('e2', { payment: 'free', scenario: 'alternative', stances: [{ id: 'a1', statement: 'Parents pay for cleanup', questionVersion: 1, stance: 'against' as const, review: 'unconfirmed' as const }] }, { region: '', origin: 'web_search' }),
      baseStory('e3', { questionVersion: 2, payment: 'no_data', scenario: 'search', theme: 'Venue', stances: [{ id: 'a2', statement: 'Finding a venue is hardest', questionVersion: 2, stance: 'for' as const, review: 'unconfirmed' as const }] }, { region: 'Orlando', origin: 'community' })
    ]
    const assumptions = [
      {
        id: 'a1', statement: 'Parents pay for cleanup', questionVersions: [1, 2], inCurrentQuestion: true,
        suggestedState: 'mixed' as const, ownerState: 'supported' as const, ownerConfirmedAt: '2026-12-18T10:00:00.000Z', state: 'supported' as const,
        linked: { evidenceIds: ['e1', 'e2'], unconfirmed: 2, unconfirmedLabels: 2 },
        support: { evidenceIds: ['e1'], unconfirmed: 1, unconfirmedLabels: 1 },
        counter: { evidenceIds: ['e2'], unconfirmed: 1, unconfirmedLabels: 1 },
        unclear: { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 }
      },
      {
        id: 'a2', statement: 'Finding a venue is hardest', questionVersions: [2], inCurrentQuestion: true,
        suggestedState: 'supported' as const, ownerState: null, ownerConfirmedAt: null, state: 'supported' as const,
        linked: { evidenceIds: ['e3'], unconfirmed: 1, unconfirmedLabels: 1 },
        support: { evidenceIds: ['e3'], unconfirmed: 1, unconfirmedLabels: 1 },
        counter: { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 },
        unclear: { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 }
      }
    ]
    const baseSample = {
      stories: { evidenceIds: ['e1', 'e2', 'e3'], unconfirmed: 3, unconfirmedLabels: 30 },
      threads: [
        { id: 't1', url: 'https://reddit.com/comments/t1', evidenceIds: ['e1', 'e2'] },
        { id: 't2', url: 'https://reddit.com/comments/t2', evidenceIds: ['e3'] }
      ],
      messages: [{ id: 'm1', url: 'https://reddit.com/comments/t1/_/1', evidenceIds: ['e1'] }],
      found: { evidenceIds: ['e2', 'e3'], unconfirmed: 2, unconfirmedLabels: 20 },
      replies: { evidenceIds: ['e1'], unconfirmed: 1, unconfirmedLabels: 10 },
      manual: { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 },
      payment: {
        paid: { evidenceIds: ['e1'], unconfirmed: 1, unconfirmedLabels: 1 },
        willing: { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 },
        free: { evidenceIds: ['e2'], unconfirmed: 1, unconfirmedLabels: 1 },
        no_data: { evidenceIds: ['e3'], unconfirmed: 1, unconfirmedLabels: 1 }
      },
      scenarios: {
        purchase: { evidenceIds: ['e1'], unconfirmed: 1, unconfirmedLabels: 1 },
        alternative: { evidenceIds: ['e2'], unconfirmed: 1, unconfirmedLabels: 1 },
        search: { evidenceIds: ['e3'], unconfirmed: 1, unconfirmedLabels: 1 },
        other: { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 }
      },
      regions: [
        { region: '', count: { evidenceIds: ['e2'], unconfirmed: 1, unconfirmedLabels: 10 } },
        { region: 'Miami', count: { evidenceIds: ['e1'], unconfirmed: 1, unconfirmedLabels: 10 } },
        { region: 'Orlando', count: { evidenceIds: ['e3'], unconfirmed: 1, unconfirmedLabels: 10 } }
      ],
      unknownDate: { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 },
      unknownPrice: { evidenceIds: ['e1', 'e2', 'e3'], unconfirmed: 3, unconfirmedLabels: 3 },
      unknownMessages: { evidenceIds: ['e2', 'e3'], unconfirmed: 2, unconfirmedLabels: 20 },
      pendingLabels: { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 },
      earliestDate: '2025-08-02', latestDate: '2025-08-02'
    }

    const assumptionsHtml = renderToStaticMarkup(createElement(AssumptionsTab, {
      study, assumptions, filters: DEFAULT_RESEARCH_FILTERS, totalIncluded: 3, filteredIncludedCount: 3,
      onDrilldown: () => {}, onReload: () => {}
    }))
    expect(assumptionsHtml).toContain('Parents pay for cleanup')
    expect(assumptionsHtml).toContain('Confirmed by owner')
    expect(assumptionsHtml).toContain('AI suggestion · not confirmed')
    expect(assumptionsHtml).toContain('No numeric confidence score is shown')
    expect(assumptionsHtml).not.toMatch(/\d+\s*%|confidence[:\s]+\d/i)
    const filteredHtml = renderToStaticMarkup(createElement(AssumptionsTab, {
      study, assumptions, filters: { ...DEFAULT_RESEARCH_FILTERS, region: 'Miami' }, totalIncluded: 3, filteredIncludedCount: 1,
      onDrilldown: () => {}, onReload: () => {}
    }))
    expect(filteredHtml).toContain('Clear the filters to confirm an assumption state')
    expect(filteredHtml).toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-assumption-confirm"/)


    const questionsHtml = renderToStaticMarkup(createElement(QuestionsTab, {
      study, assumptions, filteredStories: stories, onDrilldown: () => {}
    }))
    expect(questionsHtml).toContain('Research publishing is disabled')
    expect(questionsHtml).toContain('Question versions and tested assumptions')
    expect(questionsHtml).toContain('v2')
    expect(questionsHtml).toContain('v1')
    expect(questionsHtml).not.toContain('Approve and send')
    expect(questionsHtml).not.toContain('Posting allowed')

    const sample = computeFilteredSample(baseSample, stories)
    const statsHtml = renderToStaticMarkup(createElement(StatisticsTab, {
      study, allStories: stories, filteredCounted: stories, sample,
      metrics: { correctedLabels: 2, labelCorrectionEvents: 3, decisionCorrections: 1, correctedConclusions: 1 },
      filters: DEFAULT_RESEARCH_FILTERS, onDrilldown: () => {}, onClearFilters: () => {}, onShowIncluded: () => {}, onFindStories: () => {}
    }))
    expect(statsHtml).toContain('Source threads')
    expect(statsHtml).toContain('Unique messages')
    expect(statsHtml).toContain('Selected stories')
    expect(statsHtml).toContain('not counted as')
    expect(statsHtml).toContain('Miami')
    expect(statsHtml).toContain('Price unknown (not treated as zero)')

    const emptyStatsHtml = renderToStaticMarkup(createElement(StatisticsTab, {
      study, allStories: stories, filteredCounted: [], sample: computeFilteredSample(baseSample, []),
      metrics: { correctedLabels: 0, labelCorrectionEvents: 0, decisionCorrections: 0, correctedConclusions: 0 },
      filters: { ...DEFAULT_RESEARCH_FILTERS, region: 'Miami', origin: 'found' },
      onDrilldown: () => {}, onClearFilters: () => {}, onShowIncluded: () => {}, onFindStories: () => {}
    }))
    expect(emptyStatsHtml).toContain('No records match these filters')
    expect(emptyStatsHtml).toContain('This is not evidence of zero demand')

    const filterHtml = renderToStaticMarkup(createElement(SharedFilterBar, {
      study, stories, filters: DEFAULT_RESEARCH_FILTERS, drilldown: null, shownCount: 3, totalIncluded: 3,
      onChange: () => {}, onClearDrilldown: () => {}
    }))
    expect(filterHtml).toContain('Filters kept across tabs')
    expect(filterHtml).toContain('Region unknown')

    const conclusionsHtml = renderToStaticMarkup(createElement(ConclusionsTab, {
      study,
      view: {
        current: { questionVersion: 2, stories, sample, themes: [], assumptions, collectionIssues: [] },
        snapshots: [], decisions: [],
        metrics: { correctedLabels: 0, labelCorrectionEvents: 0, decisionCorrections: 0, correctedConclusions: 0 }
      },
      legacyConclusions: [], filteredCounted: stories, filteredSample: sample, filteredThemes: [],
      filters: DEFAULT_RESEARCH_FILTERS, onDrilldown: () => {}, onClearFilters: () => {}, onReload: () => {}
    }))
    expect(conclusionsHtml).toContain('Recalculating keeps your decision below and never changes the product passport or posts.')
    expect(conclusionsHtml).toContain('End study')
    for (const scenario of ['purchase', 'alternative', 'search']) {
      expect(conclusionsHtml).toMatch(new RegExp(`data-testid="research-conclusion-outcome-${scenario}"[^>]*>1</button>`))
    }
    expect(conclusionsHtml).not.toContain('unconfirmed labels')

    const reviewedStories = stories.map((story, index) => index === 0 ? {
      ...story, reviews: { ...story.reviews, theme: 'confirmed' as const }
    } : story)
    const reviewedSample = computeFilteredSample(baseSample, reviewedStories)
    const reviewedResult = { questionVersion: 2, stories: reviewedStories, sample: reviewedSample, assumptions, themes: [], collectionIssues: [] }
    const reviewedThemes = computeFilteredThemes(reviewedResult, reviewedStories)
    const themedHtml = renderToStaticMarkup(createElement(ConclusionsTab, {
      study, view: { current: { ...reviewedResult, themes: reviewedThemes }, snapshots: [], decisions: [], metrics: { correctedLabels: 0, labelCorrectionEvents: 0, decisionCorrections: 0, correctedConclusions: 0 } },
      legacyConclusions: [], filteredCounted: reviewedStories, filteredSample: reviewedSample, filteredThemes: reviewedThemes,
      filters: DEFAULT_RESEARCH_FILTERS, onDrilldown: () => {}, onClearFilters: () => {}, onReload: () => {}
    }))
    expect(themedHtml).not.toContain('unconfirmed labels')
    expect(themedHtml).not.toContain('unconfirmed theme labels')

    for (const text of [
      'Assumptions', 'Questions', 'Answers', 'Statistics', 'Find stories', 'Ask a question',
      'Filters kept across tabs', 'No data', 'Supported', 'Contested', 'Mixed',
      'AI suggestion · not confirmed', 'Confirmed by owner', 'Add assumption',
      'Research publishing is disabled. You can prepare and locally review drafts, or verify and attach an existing thread to collect replies.',
      'Question versions and tested assumptions', 'Selected stories', 'This is not evidence of zero demand',
      'Price unknown (not treated as zero)', 'Owner work (pilot metrics)', 'End study',
      'Choose an assumption.', 'Choose a valid assumption evidence state.', 'Assumption not found in this study.'
    ]) expect(translateText(text, 'ru'), text).not.toBe(text)
  })
})

describe('what the study tabs show after the third review', () => {
  it('R63 and R134: the region control shows the region that is applied, and one option per region whatever form it was typed in', async () => {
    const { SharedFilterBar } = await import('../renderer/src/pages/research/SharedFilterBar')
    const render = (stories: AnalysisStory[], region: string) => renderToStaticMarkup(createElement(SharedFilterBar, {
      study, stories, filters: { ...REVIEW_DEFAULT_FILTERS, region }, drilldown: null, shownCount: 0, totalIncluded: stories.length,
      onChange: () => {}, onClearDrilldown: () => {}
    }))
    const region = (markup: string) => /<select[^>]*data-testid="research-filter-region"[^>]*>(.*?)<\/select>/s.exec(markup)![1]!
    // The only Miami story was corrected to Orlando while the Miami filter stays applied.
    const corrected = region(render([story('a', {}, { region: 'Orlando' })], 'Miami'))
    expect(corrected).toMatch(/<option value="miami"[^>]*selected=""[^>]*>Miami<\/option>/)
    expect(corrected).not.toMatch(/<option value="\*"[^>]*selected/)
    // The same with a filter on the unknown region when every story has one.
    expect(region(render([story('a', {}, { region: 'Orlando' })], ''))).toMatch(/<option value=""[^>]*selected=""[^>]*>Region unknown<\/option>/)
    const forms = [story('a', {}, { region: 'S\u00e3o Paulo' }), story('b', {}, { region: 'Sa\u0303o  paulo' }), story('c', {}, { region: 'Miam\u00ed' }), story('d', {}, { region: 'Miami\u0301' })]
    const options = region(render(forms, 'SA\u0303O PAULO'))
    expect(options.match(/<option/g)).toHaveLength(3)
    expect(options).toMatch(/<option value="s\u00e3o paulo"[^>]*selected=""/)
    expect(sampleOf(forms).regions.map((row) => row.count.evidenceIds)).toEqual([['c', 'd'], ['a', 'b']])
  })
})
