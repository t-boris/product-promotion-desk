// The sources of a study rendered to markup (the renderer has no test runner of its own): what a source shows in each state, what its buttons call,
// and that a recorded conclusion is listed as it was. The components import the application's transport, which is stubbed before they load.

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Evidence } from '../shared/research'
import { translateText } from '../shared/i18n'
import type { Conclusions as ConclusionsComponent, SourceList as SourceListComponent } from '../renderer/src/pages/research/Sources'
import type * as Ui from '../renderer/src/ui'

const presses = new Map<string, (() => void)[]>()
vi.mock('../renderer/src/ui', async (original) => {
  const real = await original<typeof Ui>()
  return {
    ...real,
    Button: (props: Parameters<typeof real.Button>[0] & { 'data-testid'?: string }) => {
      const id = props['data-testid']
      if (id && props.onClick) presses.set(id, [...(presses.get(id) ?? []), props.onClick as () => void])
      return real.Button(props)
    }
  }
})

const source = (id: string, over: Partial<Evidence> = {}): Evidence => ({
  id, studyId: 's', url: `https://reddit.com/comments/${id}`, origin: 'community', channel: 'r/Miami', title: `Story ${id}`, publishedAt: '2025-08-02T10:00:00.000Z',
  summary: `Summary ${id}`, relevance: 'Describes an actual payment', region: 'Miami', situation: 'Home party', difficulty: '', action: '', outcome: '', spending: 'Paid $150',
  quote: 'best $150 I spent', included: true, source: 'verifiable', unverifiableAt: null, counts: true, corrected: [],
  firstSeenAt: '2026-12-17T10:00:00.000Z', lastSeenAt: '2026-12-17T10:00:00.000Z', updatedAt: '2026-12-17T10:00:00.000Z', ...over
})

let SourceList: typeof SourceListComponent
let Conclusions: typeof ConclusionsComponent
beforeAll(async () => {
  vi.stubGlobal('window', { ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} }, location: { search: '', hash: '' } })
  ;({ SourceList, Conclusions } = await import('../renderer/src/pages/research/Sources'))
})
beforeEach(() => presses.clear())

const rowsOf = (markup: string): string[] => markup.split('data-testid="research-source"').slice(1)

describe('the sources of a study', () => {
  const items = [
    source('a'),
    source('b', { included: false, counts: false, corrected: ['summary', 'spending'] }),
    source('c', { source: 'unverifiable', unverifiableAt: '2026-12-17T11:00:00.000Z', counts: false, origin: 'web_search', channel: 'example.com', region: '', publishedAt: null, title: '' })
  ]

  it('shows each source with its origin, why it is there, its marks and the counts that follow from them', () => {
    const onInclude = vi.fn()
    const markup = renderToStaticMarkup(createElement(SourceList, { items, busy: false, onInclude, onCorrect: async () => true }))
    expect(markup).toMatch(/data-testid="research-source-counts"[^>]*><span>1 <span>used in conclusions<\/span><\/span><span>1 <span>excluded by you<\/span><\/span><span>1 <span>no longer verifiable/)
    const [a, b, c] = rowsOf(markup) as [string, string, string]
    expect(a).toContain('r/Miami')
    expect(a).toContain('Describes an actual payment')
    expect(a).toContain('key quote, personal data removed')
    expect(a).toContain('Not stated')
    expect(a).toContain('href="https://reddit.com/comments/a"')
    expect(a).not.toMatch(/Excluded by you|no longer verifiable|Corrected by you/)
    expect(b).toMatch(/Excluded by you.*Corrected by you/s)
    expect(b).toContain('data-testid="research-source-restore"')
    expect(b).not.toContain('data-testid="research-source-exclude"')
    // A deleted original stays on the list with its mark and what it means; an unknown region or date is said to be unknown.
    expect(c).toContain('Original deleted · no longer verifiable')
    expect(c).toContain('Not used in new conclusions. Earlier conclusions are unchanged.')
    expect(c).toContain('Web search')
    expect(c).toMatch(/Region unknown.*Date unknown/s)
    expect(c).toContain('Summary c')
    expect(markup).toContain('Full text, children&#x27;s names, contacts and exact birth dates are never kept.')

    presses.get('research-source-exclude')![0]!()
    presses.get('research-source-restore')![0]!()
    expect(onInclude.mock.calls).toEqual([[items[0], false], [items[1], true]])
  })

  it('keeps a publication day on that day without inventing a time', () => {
    const markup = renderToStaticMarkup(createElement(SourceList, {
      items: [source('day', { publishedAt: '2025-10-02' })], busy: false, onInclude: () => {}, onCorrect: async () => true
    }))
    expect(markup).toContain('Oct 2, 2025 · ')
  })

  it('shows a region filter and takes only usable evidence to the conclusions stage', async () => {
    const { ConclusionSources } = await import('../renderer/src/pages/research/Sources')
    const markup = renderToStaticMarkup(createElement(SourceList, { items, busy: false, onInclude: () => {}, onCorrect: async () => true }))
    expect(markup).toMatch(/Filter by region.*All regions.*Region unknown.*Miami.*<\/select>/s)
    const evidence = renderToStaticMarkup(createElement(ConclusionSources, { items }))
    expect(evidence).toContain('Summary a')
    expect(evidence).not.toMatch(/Summary [bc]/)
    expect(renderToStaticMarkup(createElement(ConclusionSources, { items: items.slice(1) }))).toContain('too little evidence')
  })

  it('offers a separate retry only on each failed read and a direct continuation', async () => {
    const { SearchResults } = await import('../renderer/src/pages/research/SearchPanel')
    const onRetry = vi.fn()
    const onContinue = vi.fn()
    const markup = renderToStaticMarkup(createElement(SearchResults, {
      disabled: false, continueDisabled: false, onRetry, onContinue,
      view: {
        version: 1, running: false, runId: 'r', channels: [{ id: 'c', target: 'r/Test', account: 'Main' }],
        plan: { phrases: ['party'], period: '', language: '', web: true, channelIds: ['c'], links: [
          { url: 'https://example.test/down', channelId: null }, { url: 'https://example.test/empty', channelId: null }
        ] },
        results: [{ status: 'found', found: 2 }, { status: 'login', found: 0 }, { status: 'unreachable', found: 0 }, { status: 'empty', found: 0 }]
      }
    }))
    expect(markup).toMatch(/Partial results.*Web search.*Stories found.*r\/Test.*Sign-in required.*Page unreachable.*No matching stories/s)
    for (const retry of presses.get('research-retry')!) retry()
    expect(onRetry.mock.calls).toEqual([[1], [2]])
    presses.get('research-continue')![0]()
    expect(onContinue).toHaveBeenCalledOnce()
  })

  it('says so when there is nothing yet, and lists earlier conclusions as they were recorded', () => {
    const empty = renderToStaticMarkup(createElement(SourceList, { items: [], busy: false, onInclude: () => {}, onCorrect: async () => true }))
    expect(empty).toContain('No sources yet.')
    expect(empty).not.toContain('research-source-counts')
    expect(renderToStaticMarkup(createElement(Conclusions, { conclusions: [] }))).toBe('')
    const listed = renderToStaticMarkup(createElement(Conclusions, {
      conclusions: [{ id: 'k', studyId: 's', questionVersion: 1, text: 'Families pay for cleanup.', createdAt: '2026-12-17T10:00:00.000Z', evidence: [{ evidenceId: 'a', url: 'https://reddit.com/comments/a', origin: 'community', channel: 'r/Miami', summary: 'Summary a', quote: '' }] }]
    }))
    expect(listed).toContain('Families pay for cleanup.')
    expect(listed).toMatch(/1 <span>sources<\/span>/)
  })

  it('has Russian for every line of the section and for every refusal the owner can meet', () => {
    for (const text of [
      'Search plan', 'Search phrases', 'Search for stories', 'No matching stories', 'Page unreachable', 'Sign-in required', 'Partial results',
      'Continue to conclusions', 'Retry this step', 'Read through', 'Filter by region', 'All regions', 'Save plan', 'Add thread link',
      'Sources', 'used in conclusions', 'excluded by you', 'no longer verifiable', 'Web search', 'Chosen community', 'Reply to your question', 'Link you added',
      'Original deleted · no longer verifiable', 'Excluded by you', 'Corrected by you', 'Exclude', 'Restore', 'Region unknown', 'Date unknown',
      'Not used in new conclusions. Earlier conclusions are unchanged.', 'Details', 'Why included', 'key quote, personal data removed', 'Not stated', 'Open the original',
      'Correct', 'Undo my corrections', 'Save corrections', 'Earlier conclusions', 'Situation', 'Difficulty', 'Action', 'Outcome', 'Spending', 'Region', 'Key quote',
      'Source not found in this study.', 'A source needs a summary.', 'That part of a source cannot be corrected.', 'Loading sources…',
      'No sources yet. They appear here after a search or when replies arrive.',
      'Linked thread replies', 'Refresh replies', 'Last successful read', 'Not refreshed yet', 'Stories', 'Unique messages',
      'Own messages excluded', 'Deleted or unavailable', 'Reply context', 'Your message', 'Buyer reply', 'Clarification draft',
      'Clarification sending is disabled. Drafts are reviewed locally from the original author account only; automatic replies are disabled.',
      'Save clarification version', 'Clarification history', 'Manual verifiable links', 'Attach verifiable link',
      'This channel does not support automated comment reading; attaching links manually keeps them verifiable.'
    ]) expect(translateText(text, 'ru'), text).not.toBe(text)
  })

  it('renders linked thread reply metadata, errors, multi-message story context, isolated clarification notice and manual link form', async () => {
    const { LinkedThreadCard, ManualLinkCard } = await import('../renderer/src/pages/research/RepliesPanel')
    const study = {
      id: 's', productId: 'p', question: 'What did parents pay for?', version: 1, audience: '', geography: '',
      language: 'en', period: '', hypothesis: '', pendingDecision: '', stage: 'replies' as const,
      paused: false, newReplies: 2, summaryVersion: null, summaryStale: false,
      createdAt: '2026-12-17T10:00:00.000Z', updatedAt: '2026-12-17T10:00:00.000Z'
    }
    const target = {
      channelId: 'c1', platform: 'reddit', target: 'r/Miami', destination: 'https://www.reddit.com/r/Miami/',
      accountId: 'a1', author: 'maria_vivaa', identity: 'maria_vivaa', role: 'Founder', profileKind: 'personal' as const,
      disclosure: 'Disclosure: I am affiliated with VIVAA.', key: 'k1'
    }
    const ev = source('r1', { origin: 'reply', summary: 'Parent paid $250 for cleanup.' })
    const onRefresh = vi.fn()
    const threadMarkup = renderToStaticMarkup(createElement(LinkedThreadCard, {
      study,
      suggestion: 'Did you end up paying?',
      busy: false,
      inactive: false,
      onRefresh,
      reload: () => {},
      thread: {
        id: 'lt1', questionVersion: 1, target, externalId: 't3_abc', url: 'https://reddit.com/comments/abc',
        provenance: 'owner_link', originalAuthorMatches: true, verifiedAt: '2026-12-17T10:00:00.000Z',
        lastRunAt: '2026-12-17T11:00:00.000Z', lastSuccessAt: '2026-12-17T10:30:00.000Z',
        lastError: 'The thread could not be reached. Accumulated replies are kept.', lastErrorKind: 'unreachable',
        threadState: 'verifiable', removedAt: null, incompleteLastRead: true,
        newReplies: 2, uniqueMessages: 2, activeMessages: 2, deletedMessages: 0, ownMessages: 1, storyCount: 1,
        authorCurrent: true, canClarify: true, canClarifyReason: null,
        stories: [{
          storyKey: 'sk1', evidenceId: ev.id, evidence: ev,
          messages: [
            { id: 'm1', linkedThreadId: 'lt1', channelId: 'c1', threadExternalId: 't3_abc', messageExternalId: 't1_1', parentExternalId: 't3_abc', storyKey: 'sk1', evidenceId: ev.id, isOwn: false, url: 'https://reddit.com/comments/abc/_/1', postedAt: '2026-12-17T10:10:00.000Z', excerpt: 'Paid $250 for help.', state: 'active', unavailableAt: null, firstSeenAt: '2026-12-17T10:20:00.000Z', lastSeenAt: '2026-12-17T10:30:00.000Z', updatedAt: '2026-12-17T10:20:00.000Z' },
            { id: 'm2', linkedThreadId: 'lt1', channelId: 'c1', threadExternalId: 't3_abc', messageExternalId: 't1_2', parentExternalId: 't1_own', storyKey: 'sk1', evidenceId: ev.id, isOwn: false, url: 'https://reddit.com/comments/abc/_/2', postedAt: '2026-12-17T10:15:00.000Z', excerpt: 'Cleanup was included.', state: 'active', unavailableAt: null, firstSeenAt: '2026-12-17T10:20:00.000Z', lastSeenAt: '2026-12-17T10:30:00.000Z', updatedAt: '2026-12-17T10:20:00.000Z' }
          ],
          context: [
            { id: 'm1', linkedThreadId: 'lt1', channelId: 'c1', threadExternalId: 't3_abc', messageExternalId: 't1_1', parentExternalId: 't3_abc', storyKey: 'sk1', evidenceId: ev.id, isOwn: false, url: 'https://reddit.com/comments/abc/_/1', postedAt: '2026-12-17T10:10:00.000Z', excerpt: 'Paid $250 for help.', state: 'active', unavailableAt: null, firstSeenAt: '2026-12-17T10:20:00.000Z', lastSeenAt: '2026-12-17T10:30:00.000Z', updatedAt: '2026-12-17T10:20:00.000Z' },
            { id: 'm_own', linkedThreadId: 'lt1', channelId: 'c1', threadExternalId: 't3_abc', messageExternalId: 't1_own', parentExternalId: 't1_1', storyKey: null, evidenceId: null, isOwn: true, url: 'https://reddit.com/comments/abc/_/own', postedAt: '2026-12-17T10:12:00.000Z', excerpt: 'Did that cover cleanup?', state: 'active', unavailableAt: null, firstSeenAt: '2026-12-17T10:20:00.000Z', lastSeenAt: '2026-12-17T10:30:00.000Z', updatedAt: '2026-12-17T10:20:00.000Z' }
          ],
          clarifyTargetMessageId: 'm2',
          clarifications: []
        }]
      }
    }))
    expect(threadMarkup).toContain('Verified existing thread')
    expect(threadMarkup).toContain('Incomplete read')
    expect(threadMarkup).toContain('The thread could not be reached. Accumulated replies are kept.')
    expect(threadMarkup).toContain('2 <span>messages in one story</span>')
    expect(threadMarkup).toContain('Own messages excluded')
    expect(threadMarkup).toContain('Clarification sending is disabled')
    presses.get('research-replies-refresh')![0]!()
    expect(onRefresh).toHaveBeenCalledOnce()

    const manualMarkup = renderToStaticMarkup(createElement(ManualLinkCard, {
      study,
      inactive: false,
      reload: () => {},
      view: {
        threads: [],
        manualChannels: [{ id: 'ig1', platform: 'instagram', target: '@vivaa', account: 'IG', readsComments: false }],
        manualLinks: [source('ml1', { origin: 'owner_link', summary: 'Manual IG story.' })],
        clarificationSuggestion: 'Did you pay?'
      }
    }))
    expect(manualMarkup).toContain('Manual verifiable links')
    expect(manualMarkup).toContain('Manual IG story.')
    expect(manualMarkup).toContain('Attach verifiable link')
  })

  it('renders Assumptions, Questions, Statistics, Conclusions and SharedFilterBar with qualitative states, exact drill-down, disabled publishing and Russian strings (I-7)', async () => {
    const { AssumptionsTab } = await import('../renderer/src/pages/research/AssumptionsTab')
    const { QuestionsTab } = await import('../renderer/src/pages/research/QuestionsTab')
    const { StatisticsTab } = await import('../renderer/src/pages/research/StatisticsTab')
    const { ConclusionsTab } = await import('../renderer/src/pages/research/ConclusionsTab')
    const { SharedFilterBar } = await import('../renderer/src/pages/research/SharedFilterBar')
    const { DEFAULT_RESEARCH_FILTERS, computeFilteredSample } = await import('../shared/research-filters')

    const study = {
      id: 's1', productId: 'p1', question: 'What should VIVAA offer Miami parents first?', version: 2,
      audience: 'Parents of 3–8 y.o.', geography: 'Miami', language: 'English', period: 'Last 24 months',
      hypothesis: 'Parents pay for cleanup\nFinding a venue is hardest', pendingDecision: 'Pick first paid offer',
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
