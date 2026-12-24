// Render the study tabs used by the application and exercise their evidence, count and curation contracts.

import { createElement } from 'react'
import type * as React from 'react'
import type * as JSXRuntime from 'react/jsx-runtime'
import type * as JSXDevRuntime from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AnalysisResult, AnalysisStory, AnalysisView, ExpansionRun, StoryStance, AssumptionSummary, Evidence, ResearchClarificationDraft, ResearchDraftTarget, ResearchLinkedThreadStatus, ResearchReplyStory, ResearchSample, ResearchTheme, StudyDetail } from '../shared/research'
import { translateText } from '../shared/i18n'
import type { Conclusions as ConclusionsComponent } from '../renderer/src/pages/research/Sources'
import type * as Ui from '../renderer/src/ui'
import type * as Hooks from '../renderer/src/hooks'
import type { Product } from '../shared/types'
import type { ResearchDrilldown } from '../shared/research-filters'
import {
  DEFAULT_RESEARCH_FILTERS as REVIEW_DEFAULT_FILTERS, computeFilteredAssumptions, computeFilteredSample as filteredSampleOf,
  computeFilteredThemes as filteredThemesOf, filterCountedStories, sampleCounts
} from '../shared/research-filters'

const product = { id: 'p', name: 'VIVAA' } as Product
let queryAnswers: Record<string, { data?: unknown; error?: string }> | undefined
let preserveSelection = false
let hookNumber = 0
let selectionSlot: number | undefined
let savedSelection: ResearchDrilldown | undefined
let preserveFormState = false
const formSlots = new Map<number, unknown>()
const formHandlers = new Map<string, (event: { target: { value: string }; preventDefault: () => void }) => void>()

function captureManualForm(props: Record<string, unknown>) {
  const id = props['data-testid']
  if (typeof id !== 'string' || !id.startsWith('research-manual-')) return
  const handler = props.onChange ?? props.onSubmit
  if (typeof handler === 'function') formHandlers.set(id, handler as (event: { target: { value: string }; preventDefault: () => void }) => void)
}

// Server rendering doesn't preserve React state between renders. Retain only the drilldown action's
// state when rerendering the routed workspace after pressing a count (no replacement tab components).
vi.mock('react', async (original) => {
  const real = await original<typeof React>()
  return {
    ...real,
    useState: (initial: unknown) => {
      const state = real.useState(initial)
      if (preserveFormState) {
        const slot = ++hookNumber
        return [formSlots.has(slot) ? formSlots.get(slot) : state[0], (next: unknown) => formSlots.set(slot, next)]
      }
      if (!preserveSelection) return state
      const slot = ++hookNumber
      return [
        slot === selectionSlot ? savedSelection : state[0],
        (next: unknown) => {
          if (next && typeof next === 'object' && 'evidenceIds' in next && 'label' in next) {
            selectionSlot = slot
            savedSelection = next as ResearchDrilldown
          }
          state[1](next)
        }
      ]
    }
  }
})
vi.mock('react/jsx-runtime', async (original) => {
  const real = await original<typeof JSXRuntime>()
  const wrap = (render: typeof real.jsx) => (type: Parameters<typeof real.jsx>[0], props: Record<string, unknown>, key?: React.Key) => {
    const id = props['data-testid']
    if (type === 'button' && typeof id === 'string' && (id.startsWith('research-stat-') || id.startsWith('research-fit-') || id.startsWith('research-conclusion-outcome-') || id.startsWith('research-version-answers-') || id.startsWith('research-coverage-')) && typeof props.onClick === 'function') {
      presses.set(id, [...(presses.get(id) ?? []), props.onClick as () => void])
    }
    captureManualForm(props)
    return render(type, props, key)
  }
  return { ...real, jsx: wrap(real.jsx), jsxs: wrap(real.jsxs) }
})
vi.mock('react/jsx-dev-runtime', async (original) => {
  const real = await original<typeof JSXDevRuntime>()
  return {
    ...real,
    jsxDEV: (...args: Parameters<typeof real.jsxDEV>) => {
      const [type, rawProps] = args
      const props = rawProps as Record<string, unknown>
      const id = props['data-testid']
      if (type === 'button' && typeof id === 'string' && (id.startsWith('research-stat-') || id.startsWith('research-fit-') || id.startsWith('research-conclusion-outcome-') || id.startsWith('research-version-answers-') || id.startsWith('research-coverage-')) && typeof props.onClick === 'function') {
        presses.set(id, [...(presses.get(id) ?? []), props.onClick as () => void])
      }
      captureManualForm(props)
      return real.jsxDEV(...args)
    }
  }
})
vi.mock('../renderer/src/hooks', async (original) => {
  const real = await original<typeof Hooks>()
  return {
    ...real,
    useQuery: (method: string) => ({ data: queryAnswers?.[method]?.data, error: queryAnswers?.[method]?.error ?? null, loading: !queryAnswers, reload: () => undefined })
  }
})
vi.mock('../renderer/src/use-hash', () => ({ useHash: () => window.location.hash }))
vi.mock('../renderer/src/product-context', () => ({ useCurrentProduct: () => ({ current: product, loading: false, error: null }) }))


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

let Conclusions: typeof ConclusionsComponent
const invoke = vi.fn(async (..._args: unknown[]) => undefined)
beforeAll(async () => {
  vi.stubGlobal('window', { ppd: { invoke, onEvent: () => () => {} }, location: { search: '', hash: '' } })
  ;({ Conclusions } = await import('../renderer/src/pages/research/Sources'))
})
beforeEach(() => { presses.clear(); invoke.mockClear(); queryAnswers = undefined; preserveSelection = false; selectionSlot = undefined; savedSelection = undefined; hookNumber = 0; preserveFormState = false; formSlots.clear(); formHandlers.clear() })

const studyFixture: StudyDetail = {
  id: 's', productId: 'p', question: 'What was difficult?', version: 1,
  audience: '', geography: 'Miami', language: 'en', period: '', hypothesis: '', pendingDecision: '', changeCondition: '',
  stage: 'summary', paused: false, newReplies: 1, summaryVersion: null, summaryStale: false,
  createdAt: '2026-12-17T10:00:00.000Z', updatedAt: '2026-12-17T10:00:00.000Z',
  history: [{ version: 1, question: 'What was difficult?', createdAt: '2026-12-17T10:00:00.000Z' }],
  scheduledPosts: []
}
const storyFixture = (evidence: Evidence, over: Partial<AnalysisStory> = {}): AnalysisStory => ({
  evidence, questionVersion: 1, labelled: true, payment: 'paid', price: null, scenario: 'purchase', theme: 'Cleanup',
  reviews: { situation: 'unconfirmed', difficulty: 'unconfirmed', action: 'unconfirmed', outcome: 'unconfirmed',
    spending: 'unconfirmed', payment: 'unconfirmed', price: 'unconfirmed', scenario: 'unconfirmed', theme: 'unconfirmed' },
  stances: [], ...over
})
const emptyCount = { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 }
const emptySample: ResearchSample = {
  stories: emptyCount, threads: [], messages: [], found: emptyCount, replies: emptyCount, manual: emptyCount,
  payment: { paid: emptyCount, willing: emptyCount, free: emptyCount, no_data: emptyCount },
  scenarios: { purchase: emptyCount, alternative: emptyCount, search: emptyCount, other: emptyCount },
  regions: [], unknownDate: emptyCount, unknownPrice: emptyCount, unknownMessages: emptyCount, pendingLabels: emptyCount,
  earliestDate: null, latestDate: null
}

describe('the sources of a study', () => {
  const items = [
    source('a'),
    source('b', { included: false, counts: false, corrected: ['summary', 'spending'] }),
    source('c', { source: 'unverifiable', unverifiableAt: '2026-12-17T11:00:00.000Z', counts: false, origin: 'web_search', channel: 'example.com', region: '', publishedAt: null, title: '' })
  ]
  const stories = items.map((item) => storyFixture(item))

  it('renders actual Answers tab curation, linked and original provenance, active message counts and exact units', async () => {
    const { AnswersTab } = await import('../renderer/src/pages/research/AnswersTab')
    const { DEFAULT_RESEARCH_FILTERS, unitDrilldown } = await import('../shared/research-filters')
    const linked = storyFixture(items[0]!, { effectiveOrigin: 'reply' })
    const sample: ResearchSample = {
      ...emptySample,
      messages: [
        { id: 'm1', url: 'https://reddit.com/comments/a/_/1', evidenceIds: ['a'] },
        { id: 'm2', url: 'https://reddit.com/comments/a/_/2', evidenceIds: ['a'] }
      ]
    }
    const props = {
      study: studyFixture, allStories: [linked, ...stories.slice(1)], visibleStories: [linked],
      assumptions: [], repliesView: undefined, sample, filters: DEFAULT_RESEARCH_FILTERS, drilldown: null,
      searchOpen: false, onToggleSearch: () => {}, onClearFilters: () => {}, onClearDrilldown: () => {},
      onContinueToConclusions: async () => {}, onReload: () => {}
    }
    const markup = renderToStaticMarkup(createElement(AnswersTab, props))
    expect(markup).toContain('Replies to your question')
    expect(markup).toContain('Originally found through')
    expect(markup).toContain('Chosen community')
    expect(markup).toContain('2 <span>Unique messages</span>')
    expect(markup).toContain('2 <span>messages in one story</span>')
    expect(markup).toContain('No longer verifiable')
    expect(markup).not.toContain('Original deleted · no longer verifiable')
    expect(markup).toContain('Region unknown')
    expect(markup).toContain('Date unknown')
    expect(markup).toContain('Corrected by you')
    expect(markup).toContain('Describes an actual payment')
    expect(markup).toContain('key quote, personal data removed')
    expect(markup).toContain('href="https://reddit.com/comments/a"')

    const selection = unitDrilldown('messages', sample.messages)
    const exact = renderToStaticMarkup(createElement(AnswersTab, { ...props, drilldown: selection }))
    expect(exact).toContain('Selected buyer messages')
    expect(exact).toContain('data-unit-id="m1"')
    expect(exact).toContain('data-unit-id="m2"')
    expect(exact.match(/data-testid="research-answer-row"/g)).toHaveLength(1)

    const activeOnly = renderToStaticMarkup(createElement(AnswersTab, {
      ...props, sample: { ...sample, messages: sample.messages.slice(0, 1) }
    }))
    expect(activeOnly).toContain('1 <span>Unique messages</span>')
    expect(activeOnly).not.toContain('2 <span>Unique messages</span>')

    presses.get('research-source-exclude')![0]!()
    presses.get('research-source-restore')![0]!()
    expect(invoke.mock.calls).toEqual([
      ['research.evidence.setIncluded', { productId: 'p', studyId: 's', evidenceId: 'a', included: false }],
      ['research.evidence.setIncluded', { productId: 'p', studyId: 's', evidenceId: 'b', included: true }]
    ])
  })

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
    queryAnswers = { 'research.list': { data: [] }, 'research.get': { data: studyFixture },
      'research.analysis': { data: view }, 'research.evidence': { data: { items: [a.evidence, b.evidence], conclusions: [] } },
      'research.replies': { data: { threads: [], manualLinks: [], manualChannels: [], clarificationSuggestion: '' } } }
    window.location.hash = '#/research/s/statistics'
    preserveSelection = true
    const screen = () => { hookNumber = 0; return renderToStaticMarkup(createElement(ResearchPage)) }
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
    expect(savedSelection?.evidenceIds).toEqual(['a'])

    // A saved count keeps its frozen story even when current owner changes the outcome.
    queryAnswers['research.analysis'] = { data: { ...view, snapshots: [{ id: 'snap', createdAt: studyFixture.updatedAt, result: {
      ...view.current, stories: [{ ...a, evidence: { ...a.evidence, url: '[link removed for privacy]' } }, b]
    }, privacyRedaction: { reason: 'privacy', redactedAt: studyFixture.updatedAt, fields: ['summary', 'url'] } }],
      current: { ...view.current, stories: [storyFixture(a.evidence, { scenario: 'search' }), b] } } }
    savedSelection = undefined
    selectionSlot = undefined
    window.location.hash = '#/research/s/conclusions'
    presses.clear()
    const conclusion = screen()
    expect(conclusion).toMatch(/data-testid="research-conclusion-outcome-purchase"[^>]*>2<\/button>/)
    presses.get('research-conclusion-outcome-purchase')![0]()
    expect(savedSelection).toMatchObject({ snapshotId: 'snap', evidenceIds: ['a', 'b'] })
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
    queryAnswers['research.get'] = { data: { ...studyFixture, version: 2, history: [
      ...studyFixture.history, { version: 2, question: 'What changed?', createdAt: studyFixture.updatedAt }
    ] } }
    queryAnswers['research.analysis'] = { data: view }
    queryAnswers['research.questions'] = { data: { questionVersion: 2, targets: [], drafts: [], threads: [], suggestion: { title: '', text: '' } } }
    savedSelection = undefined
    selectionSlot = undefined
    window.location.hash = '#/research/s/questions'
    presses.clear()
    expect(screen()).toContain('Question versions and tested assumptions')
    presses.get('research-version-answers-1')![0]()
    expect(savedSelection).toMatchObject({ questionVersion: 1, evidenceIds: ['a', 'b'] })
    const versionAnswers = screen()
    expect(versionAnswers).toContain('Earlier assumption')
    expect(versionAnswers).not.toContain('Later assumption')
    expect(versionAnswers).not.toContain('unconfirmed labels')
    preserveSelection = false
    queryAnswers['research.get'] = { error: 'Study not found in this product.' }
    const unavailable = screen()
    expect(unavailable).toContain('Study unavailable')
    expect(unavailable).toContain('All studies')
    expect(unavailable).not.toContain('What was difficult?')
    expect(window.location.hash).toBe('#/research/s/answers')
    queryAnswers['research.get'] = { data: studyFixture }
    queryAnswers['research.analysis'] = { error: 'Analysis failed.' }
    const failure = screen()
    expect(failure).toContain('Analysis failed.')
    expect(failure).toContain('Retry analysis')
    expect(failure).not.toContain('Loading analysis')
  })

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

  it('keeps an unchanged label correction disabled and asks for no confirmation of a single label', async () => {
    const { LabelRow } = await import('../renderer/src/pages/research/AnswersTab')
    const onReview = vi.fn(async () => true)
    const props = { title: 'Payment status', value: 'paid', review: 'unconfirmed' as const, options: ['paid', 'free'], busy: false, onReview }
    preserveFormState = true
    hookNumber = 0
    const initial = renderToStaticMarkup(createElement(LabelRow, props))
    expect(initial).not.toContain('>Confirm<')
    expect(initial).not.toContain('AI label')
    presses.get('research-label-correct')![0]()
    hookNumber = 0
    const unchanged = renderToStaticMarkup(createElement(LabelRow, props))
    expect(unchanged).toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-label-save"/)
    expect(unchanged).toContain('No changes to save.')
    expect(onReview).not.toHaveBeenCalled()
  })

  it('explains excluded-only Answers and keeps unavailable source addresses unlinked', async () => {
    const { AnswersTab } = await import('../renderer/src/pages/research/AnswersTab')
    const { DEFAULT_RESEARCH_FILTERS } = await import('../shared/research-filters')
    const retired = storyFixture(source('retired', { source: 'unverifiable', counts: false, url: '[link removed for privacy]' }))
    const markup = renderToStaticMarkup(createElement(AnswersTab, {
      study: studyFixture, allStories: [retired], visibleStories: [], assumptions: [], repliesView: undefined,
      sample: emptySample, filters: DEFAULT_RESEARCH_FILTERS, drilldown: null, searchOpen: false,
      onToggleSearch: () => {}, onClearFilters: () => {}, onClearDrilldown: () => {},
      onContinueToConclusions: async () => {}, onReload: () => {}
    }))
    expect(markup).toContain('All collected stories are excluded or unavailable.')
    expect(markup).toContain('Inspect the excluded or unverifiable stories below.')
    expect(markup).toContain('Source address removed for privacy.')
    expect(markup).not.toContain('href="[link removed for privacy]"')
    expect(markup).not.toContain('No included stories match the active filters.')
    expect(markup).not.toContain('Original deleted')
  })

  it('displays pending extraction separately from grounded no-data labels', async () => {
    const { AnswersTab } = await import('../renderer/src/pages/research/AnswersTab')
    const { DEFAULT_RESEARCH_FILTERS } = await import('../shared/research-filters')
    const story = storyFixture(source('pending'), { labelled: false, awaitingSourceRefresh: true, payment: 'no_data', scenario: 'other' })
    const props = {
      study: studyFixture, allStories: [story], visibleStories: [story], assumptions: [], repliesView: undefined,
      sample: emptySample, filters: DEFAULT_RESEARCH_FILTERS, searchOpen: false,
      onToggleSearch: () => {}, onClearFilters: () => {}, onClearDrilldown: () => {},
      onContinueToConclusions: async () => {}, onReload: () => {}
    }
    const current = renderToStaticMarkup(createElement(AnswersTab, { ...props, drilldown: null }))
    expect(current).toContain('Payment label awaiting extraction')
    expect(current).toContain('Some replies need a complete source refresh before AI labelling.')
    const saved = renderToStaticMarkup(createElement(AnswersTab, { ...props, drilldown: { label: 'Saved', evidenceIds: ['pending'], snapshotId: 'snap' } }))
    expect(saved).toContain('Scenario label awaiting extraction')
    expect(saved).toContain('Payment label awaiting extraction')
    expect(saved).not.toContain('No payment data')
    expect(saved).not.toContain('Other or unknown')
  })

  it('keeps the manual link form filled after an existing grouped reply is refused', async () => {
    const { ManualLinkCard } = await import('../renderer/src/pages/research/RepliesPanel')
    const reload = vi.fn()
    const props = { study: studyFixture, view: { threads: [], manualLinks: [], manualChannels: [], clarificationSuggestion: '' }, stopped: null, reload }
    preserveFormState = true
    const screen = () => { hookNumber = 0; return renderToStaticMarkup(createElement(ManualLinkCard, props)) }
    screen()
    const event = (value: string) => ({ target: { value }, preventDefault: () => {} })
    formHandlers.get('research-manual-url')!(event('https://reddit.com/comments/abc/_/c1'))
    formHandlers.get('research-manual-summary')!(event('New owner summary'))
    expect(screen()).not.toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-manual-attach"/)
    invoke.mockRejectedValueOnce(new Error('This link already belongs to a grouped reply. Correct or restore that story in Answers.'))
    formHandlers.get('research-manual-form')!(event(''))
    await vi.waitFor(() => {
      const markup = screen()
      expect(markup).toContain('This link already belongs to a grouped reply. Correct or restore that story in Answers.')
      expect(markup).toContain('https://reddit.com/comments/abc/_/c1')
      expect(markup).toContain('New owner summary')
    })
    expect(reload).not.toHaveBeenCalled()
  })

  it('makes no-op study and source saves unavailable and shows why', async () => {
    const { StudyForm } = await import('../renderer/src/pages/research/StudyForm')
    const { CorrectionForm } = await import('../renderer/src/pages/research/Sources')
    const study = renderToStaticMarkup(createElement(StudyForm, { productId: 'p', study: studyFixture, onCancel: () => {}, onSaved: () => {} }))
    expect(study).toContain('No changes to save.')
    expect(study).toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-save"/)
    const correction = renderToStaticMarkup(createElement(CorrectionForm, { item: source('a'), busy: false, onCancel: () => {}, onSave: async () => {} }))
    expect(correction).toContain('No changes to save.')
    expect(correction).toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-source-save"/)
  })

  it('keeps a publication day on the same day in the real Answers tab', async () => {
    const { AnswersTab } = await import('../renderer/src/pages/research/AnswersTab')
    const { DEFAULT_RESEARCH_FILTERS } = await import('../shared/research-filters')
    const day = storyFixture(source('day', { publishedAt: '2025-10-02' }))
    const markup = renderToStaticMarkup(createElement(AnswersTab, {
      study: studyFixture, allStories: [day], visibleStories: [day], assumptions: [], repliesView: undefined,
      sample: emptySample, filters: DEFAULT_RESEARCH_FILTERS, drilldown: null, searchOpen: false,
      onToggleSearch: () => {}, onClearFilters: () => {}, onClearDrilldown: () => {},
      onContinueToConclusions: async () => {}, onReload: () => {}
    }))
    expect(markup).toContain('Oct 2, 2025')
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
        results: [{ status: 'found', found: 2 }, { status: 'login', found: 0 }, { status: 'unreachable', found: 0 }, { status: 'empty', found: 0, unplaced: 2 }]
      }
    }))
    expect(markup).toContain('<span>Left out: a part of the site is excluded, and the page does not tell which part it is from</span>: 2')
    expect(markup).toMatch(/Partial results.*Web search.*Stories found.*r\/Test.*Sign-in required.*Page unreachable.*No matching stories/s)
    for (const retry of presses.get('research-retry')!) retry()
    expect(onRetry.mock.calls).toEqual([[1], [2]])
    presses.get('research-continue')![0]()
    expect(onContinue).toHaveBeenCalledOnce()
  })

  it('says so when there is nothing yet, and lists earlier conclusions as they were recorded', () => {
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
      'Continue to conclusions', 'Retry this step', 'Read through', 'Save plan', 'Add thread link',
      'Sources', 'Web search', 'Chosen community', 'Reply to your question', 'Link you added',
      'Original deleted · no longer verifiable', 'Excluded by you', 'Corrected by you', 'Exclude', 'Restore', 'Region unknown', 'Date unknown',
      'Details', 'Why included', 'key quote, personal data removed', 'Not stated', 'Open the original',
      'Correct', 'Undo my corrections', 'Save corrections', 'Earlier conclusions', 'Situation', 'Difficulty', 'Action', 'Outcome', 'Spending', 'Region', 'Key quote',
      'The source holds a password or a key.', 'The source has no summary.', 'Unknown question version.',
      'Source not found in this study.', 'A source needs a summary.', 'That part of a source cannot be corrected.',
      'Linked thread replies', 'Refresh replies', 'Last successful read', 'Not refreshed yet', 'Stories', 'Unique messages',
      'Own messages excluded', 'Deleted or unavailable', 'Reply context', 'Your message', 'Buyer reply', 'Clarification draft',
      'Clarification sending is disabled. Drafts are reviewed locally from the original author account only; automatic replies are disabled.',
      'Save clarification version', 'Clarification history', 'Manual verifiable links', 'Attach verifiable link',
      'This channel does not support automated comment reading; attaching links manually keeps them verifiable.',
      'Labelling research story', 'Sign in to the selected Reddit account to refresh replies.',
      'Solve the CAPTCHA on the selected account to refresh replies.', 'The selected channel cannot read the thread right now. Accumulated replies are kept.',
      'This link already belongs to a grouped reply. Correct or restore that story in Answers.',
      'Enter a verifiable URL.', 'Enter a summary.', 'Save a clarification version before marking it reviewed.',
      'Personal details have been removed from this saved conclusion. Its historical counts and findings are retained.'
    ]) expect(translateText(text, 'ru'), text).not.toBe(text)
  })

  it('renders linked thread reply metadata, errors, multi-message story context, isolated clarification notice and manual link form', async () => {
    const { LinkedThreadCard, ManualLinkCard } = await import('../renderer/src/pages/research/RepliesPanel')
    const study = {
      id: 's', productId: 'p', question: 'What did parents pay for?', version: 1, audience: '', geography: '',
      language: 'en', period: '', hypothesis: '', pendingDecision: '', changeCondition: '', stage: 'replies' as const,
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
      stopped: null,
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
      stopped: null,
      reload: () => {},
      view: {
        threads: [],
        manualChannels: [{ id: 'ig1', platform: 'instagram', target: '@vivaa', account: 'IG', readsComments: false }],
        manualLinks: [source('ml1', { origin: 'owner_link', summary: 'Manual IG story.', source: 'unverifiable', counts: false })],
        clarificationSuggestion: 'Did you pay?'
      }
    }))
    expect(manualMarkup).toContain('Manual verifiable links')
    expect(manualMarkup).toContain('Manual IG story.')
    expect(manualMarkup).toContain('No longer verifiable')
    expect(manualMarkup).not.toContain('Original deleted')
    expect(manualMarkup).toContain('Attach verifiable link')
    expect(manualMarkup).toContain('Enter a verifiable URL.')
    expect(manualMarkup).toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-manual-attach"/)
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

  it('shows removed linked originals in Questions and tracks previous clarification per actual message', async () => {
    const { ThreadLinks } = await import('../renderer/src/pages/research/QuestionsPanel')
    const { latestClarification, clarificationEditorKey, ClarificationEditor } = await import('../renderer/src/pages/research/RepliesPanel')
    const target: ResearchDraftTarget = {
      channelId: 'c1', platform: 'reddit', target: 'r/Miami', destination: 'https://www.reddit.com/r/Miami/',
      accountId: 'a1', author: 'maria', identity: 'maria', role: 'Founder', profileKind: 'personal',
      disclosure: 'Disclosure: I am affiliated with VIVAA.', key: 'k1'
    }
    const thread: ResearchLinkedThreadStatus = {
      id: 'lt1', questionVersion: 1, target, externalId: 't3_abc', url: 'https://reddit.com/comments/abc',
      provenance: 'owner_link', originalAuthorMatches: true, verifiedAt: '2026-12-17T10:00:00.000Z',
      threadState: 'removed', removedAt: '2026-12-18T10:00:00.000Z', lastRunAt: null, lastSuccessAt: null,
      lastError: null, lastErrorKind: null, incompleteLastRead: false, newReplies: 0, uniqueMessages: 0,
      activeMessages: 0, deletedMessages: 0, ownMessages: 0, storyCount: 0, authorCurrent: true, canClarify: true,
      canClarifyReason: null, stories: []
    }
    const markup = renderToStaticMarkup(createElement(ThreadLinks, {
      study: studyFixture, view: { questionVersion: 1, suggestion: { title: 'Question', text: 'Question text' },
        targets: [target], drafts: [], threads: [thread] }, reload: () => {}
    }))
    expect(markup).toContain('Original deleted · no longer verifiable')
    expect(markup).toContain('Last verified')
    expect(markup).not.toContain('Verified existing thread')

    const previous: ResearchClarificationDraft = {
      id: 'd1', linkedThreadId: 'lt1', evidenceId: 'e1', targetMessageId: 'm1', targetUrl: 'https://reddit.com/comments/abc/_/1',
      version: 1, author: target, text: 'Existing draft on m1', createdAt: '2026-12-17T10:00:00.000Z', rejectedAt: null,
      review: null, authorCurrent: true, targetActive: true
    }
    const base: ResearchReplyStory = {
      storyKey: 'story', evidenceId: 'e1', evidence: source('e1'), messages: [], context: [],
      clarifyTargetMessageId: 'm2', clarifications: [previous]
    }
    expect(latestClarification(base)).toBeUndefined()
    const earlier = { ...base, clarifyTargetMessageId: 'm1' }
    expect(latestClarification(earlier)?.id).toBe('d1')
    expect(clarificationEditorKey(base)).not.toBe(clarificationEditorKey(earlier))

    const editor = renderToStaticMarkup(createElement(ClarificationEditor, {
      study: studyFixture, thread: { ...thread, threadState: 'verifiable' }, story: base, suggestion: 'Question for m2', reload: () => {}
    }))
    expect(editor).toMatch(/<textarea[^>]*>Question for m2<\/textarea>/)
    const nextPrevious = { ...previous, id: 'd2', targetMessageId: 'm2', text: 'Current draft on m2' }
    expect(latestClarification({ ...base, clarifications: [previous, nextPrevious] })?.id).toBe('d2')
  })

  it('renders friendly collection issue labels and translates controlled fallback text and dynamic UI labels', async () => {
    const { CollectionIssue, evidenceDisplayText } = await import('../renderer/src/pages/research/labels')
    const issue = renderToStaticMarkup(createElement(CollectionIssue, { source: 'web', status: 'failed: login', questionVersion: 1 }))
    expect(issue).toContain('Web search')
    expect(issue).toContain('Search failed')
    expect(issue).toContain('Sign-in required')
    expect(issue).not.toContain('failed: login')
    const russian = (text: string) => translateText(text, 'ru')
    expect(evidenceDisplayText('Buyer reply in r/Miami (1 message in thread).', russian)).toBe('Ответ покупателя в r/Miami (одно сообщение в ветке).')
    expect(evidenceDisplayText('Buyer reply in r/Miami (3 messages in one story).', russian)).toContain('сообщений в истории: 3')
    expect(evidenceDisplayText('Actual evidence text', russian)).toBe('Actual evidence text')
    for (const text of [
      'Web search', 'Search failed', 'Search interrupted', 'Incomplete read', 'Sign-in required', 'Waiting for results',
      'Selected buyer messages', 'Selected source threads', 'These are the exact records behind the count. The story list below provides their context.',
      'This is not evidence of zero demand — only that the active filters match no story in this sample.',
      'Evidence state for {assumption}', 'Account in your hands', 'Last verified',
      'Question version', 'Payment status', 'Scenario', 'Linked stories', 'For', 'Against', 'Unclear',
      'Choose an available AI engine in Settings to read research stories.',
      'Disclosure: I am affiliated with', 'Could you share a relevant past experience?'
    ]) expect(russian(text), text).not.toBe(text)
  })
})

describe('what the study tabs show after the third review', () => {
  const study: StudyDetail = {
    id: 's', productId: 'p', question: 'What was difficult?', version: 1,
    audience: '', geography: 'Miami', language: 'en', period: '', hypothesis: 'Cleanup matters', pendingDecision: '', changeCondition: '',
    stage: 'summary', paused: false, newReplies: 0, summaryVersion: null, summaryStale: false,
    createdAt: '2026-12-17T10:00:00.000Z', updatedAt: '2026-12-17T10:00:00.000Z',
    history: [{ version: 1, question: 'What was difficult?', createdAt: '2026-12-17T10:00:00.000Z' }],
    scheduledPosts: []
  }
  const evidenceOf = (id: string, over: Partial<Evidence> = {}): Evidence => ({
    id, studyId: 's', url: `https://reddit.com/comments/${id}`, origin: 'community', channel: 'r/Miami', title: `Story ${id}`, publishedAt: '2025-08-02T10:00:00.000Z',
    summary: `Summary ${id}`, relevance: 'Describes an actual payment', region: 'Miami', situation: 'Home party', difficulty: '', action: '', outcome: '', spending: 'Paid $150',
    quote: '', included: true, source: 'verifiable', unverifiableAt: null, counts: true, corrected: [],
    firstSeenAt: '2026-12-17T10:00:00.000Z', lastSeenAt: '2026-12-17T10:00:00.000Z', updatedAt: '2026-12-17T10:00:00.000Z', ...over
  })
  const link = (over: Partial<StoryStance> = {}): StoryStance => ({ id: 'a1', statement: 'Cleanup matters', questionVersion: 1, stance: 'unclear', review: 'unconfirmed', ...over })
  const story = (id: string, over: Partial<AnalysisStory> = {}, evidence: Partial<Evidence> = {}): AnalysisStory => ({
    evidence: evidenceOf(id, evidence), questionVersion: 1, labelled: true, payment: 'paid', price: null, scenario: 'purchase', theme: 'Cleanup',
    reviews: { situation: 'unconfirmed', difficulty: 'unconfirmed', action: 'unconfirmed', outcome: 'unconfirmed',
      spending: 'unconfirmed', payment: 'unconfirmed', price: 'unconfirmed', scenario: 'unconfirmed', theme: 'unconfirmed' },
    stances: [link()], ...over
  })
  const sampleOf = (stories: AnalysisStory[]): ResearchSample => ({ threads: [], messages: [], ...sampleCounts(stories, new Set(), new Set()) })
  const empty = { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 }
  const assumption = (over: Partial<AssumptionSummary> = {}): AssumptionSummary => ({
    id: 'a1', statement: 'Cleanup matters', questionVersions: [1], inCurrentQuestion: true, suggestedState: 'supported',
    ownerState: null, ownerConfirmedAt: null, state: 'supported', linked: empty, support: empty, counter: empty, unclear: empty, ...over
  })
  const russian = (text: string) => translateText(text, 'ru')

  it('R130: the Answers detail asks for no confirmation of single labels and offers one press for a checked story', async () => {
    const { AnswersTab } = await import('../renderer/src/pages/research/AnswersTab')
    const render = (item: AnalysisStory) => renderToStaticMarkup(createElement(AnswersTab, {
      study, allStories: [item], visibleStories: [item], assumptions: [assumption()], repliesView: undefined,
      sample: sampleOf([item]), filters: REVIEW_DEFAULT_FILTERS, drilldown: null, searchOpen: false,
      onToggleSearch: () => {}, onClearFilters: () => {}, onClearDrilldown: () => {},
      onContinueToConclusions: async () => {}, onReload: () => {}
    }))
    const detail = (markup: string) => markup.slice(markup.indexOf('data-testid="research-story-labels"'))
    const waiting = detail(render(story('w', { labelled: false, payment: 'no_data', scenario: 'other', theme: '' })))
    expect(waiting).toContain('data-testid="research-story-stances"')
    expect(waiting).not.toContain('>Confirm<')
    expect(waiting).not.toContain('AI · not confirmed')
    expect(waiting).toContain('Labels awaiting extraction')
    expect(waiting).not.toMatch(/aria-pressed="true"/)
    // The owner can still set a value of their own.
    expect(waiting).toContain('data-testid="research-label-correct"')
    expect(waiting).toContain('data-testid="research-stance-for"')
    // A value the owner set on a waiting story is shown as theirs.
    const owned = detail(render(story('o', { labelled: false, payment: 'paid', reviews: { ...story('o').reviews, payment: 'corrected' },
      stances: [link({ stance: 'against', review: 'corrected' })] })))
    expect(owned).toContain('Corrected by you')
    expect(owned).toMatch(/aria-pressed="true"[^>]*data-testid="research-stance-against"|data-testid="research-stance-against"[^>]*aria-pressed="true"/)
    // A labelled story with one question version still pending: only that version's stance waits.
    const partly = detail(render(story('p', { pendingQuestionVersions: [2], stances: [link({ stance: 'for' }), link({ questionVersion: 2 })] })))
    expect(partly.match(/data-testid="research-stance-row"/g)).toHaveLength(2)
    const rows = partly.split('data-testid="research-stance-row"').slice(1)
    expect(rows[0]).not.toContain('not confirmed')
    expect(rows[0]).not.toContain('>Confirm<')
    expect(rows[1]).toContain('Labels awaiting extraction')
    expect(rows[1]).not.toContain('>Confirm<')
    // Once the AI has labelled the story, nothing asks for a confirmation of each label: one press says the story was checked.
    const labelled = detail(render(story('l')))
    expect(labelled).not.toContain('>Confirm<')
    expect(labelled).not.toContain('not confirmed')
    expect(labelled.match(/data-testid="research-story-confirm"/g)).toHaveLength(1)
    expect(labelled).toContain('All labels are right')
  })

  it('R132: the card of a confirmed assumption says when the evidence no longer is what was confirmed', async () => {
    const { AssumptionsTab } = await import('../renderer/src/pages/research/AssumptionsTab')
    const render = (item: AssumptionSummary, filters = REVIEW_DEFAULT_FILTERS) => renderToStaticMarkup(createElement(AssumptionsTab, {
      study, assumptions: [item], filters, totalIncluded: 7, filteredIncludedCount: 7, onDrilldown: () => {}, onReload: () => {}
    }))
    const confirmed = { ownerState: 'supported' as const, state: 'supported' as const, ownerConfirmedAt: '2026-12-18T10:00:00.000Z' }
    const contested = render(assumption({ ...confirmed, suggestedState: 'contested', evidenceChangedSinceConfirmation: true }))
    expect(contested).toContain('Confirmed by owner')
    expect(contested).toContain('data-testid="research-assumption-outdated"')
    expect(contested).toContain('The stories counted for or against changed after you confirmed this state.')
    expect(contested).toMatch(/AI suggestion now<\/span>: <strong>Contested<\/strong>/)
    expect(contested).toContain('data-testid="research-assumption-reconfirm"')
    // Same suggestion, other stories than the owner confirmed for.
    const moved = render(assumption({ ...confirmed, suggestedState: 'supported', evidenceChangedSinceConfirmation: true }))
    expect(moved).toContain('data-testid="research-assumption-outdated"')
    expect(moved).toContain('data-testid="research-assumption-reconfirm"')
    // The owner chose another state than the evidence suggests, for the evidence still counted: said, with nothing to confirm again.
    const chosen = render(assumption({ ...confirmed, suggestedState: 'mixed', evidenceChangedSinceConfirmation: false }))
    expect(chosen).toContain('The evidence does not suggest the state you confirmed.')
    expect(chosen).not.toContain('data-testid="research-assumption-reconfirm"')
    for (const quiet of [assumption({ ...confirmed, evidenceChangedSinceConfirmation: false }), assumption({ ...confirmed }), assumption()]) {
      expect(render(quiet)).not.toContain('data-testid="research-assumption-outdated"')
    }
    for (const text of ['Confirm again', 'The stories counted for or against changed after you confirmed this state.',
      'The evidence does not suggest the state you confirmed.', 'AI suggestion now',
      'This label is still waiting for the AI. Set it yourself, or recalculate to get the AI label first.',
      'A question must be at most 1000 characters.', 'Each study detail must be at most 500 characters.',
      'The assumptions must be at most 6000 characters in total.',
      'Each story is counted once: a purchase, a payment or willingness to pay comes first, then an alternative or a search without a deal.'
    ]) expect(russian(text), text).not.toBe(text)
  })

  it('R62: under a filter the card keeps the state of the complete study and Confirm stays unavailable', async () => {
    const { AssumptionsTab } = await import('../renderer/src/pages/research/AssumptionsTab')
    const stories = [
      story('paid', { payment: 'paid', stances: [link({ stance: 'for' })] }),
      story('free', { payment: 'free', scenario: 'alternative', stances: [link({ stance: 'against' })] })
    ]
    const base = [assumption({ suggestedState: 'mixed', state: 'mixed', linked: { evidenceIds: ['paid', 'free'], unconfirmed: 2, unconfirmedLabels: 2 } })]
    for (const filters of [{ ...REVIEW_DEFAULT_FILTERS, payment: 'paid' as const }, { ...REVIEW_DEFAULT_FILTERS, region: 'Nowhere' }]) {
      const counted = filterCountedStories(stories, filters)
      const shown = computeFilteredAssumptions(base, counted)
      expect(shown[0]).toMatchObject({ suggestedState: 'mixed', state: 'mixed' })
      expect(shown[0]!.linked.evidenceIds).toHaveLength(counted.length)
      const markup = renderToStaticMarkup(createElement(AssumptionsTab, {
        study, assumptions: shown, filters, totalIncluded: 2, filteredIncludedCount: counted.length, onDrilldown: () => {}, onReload: () => {}
      }))
      expect(markup.match(/<span class="badge[^"]*">([^<]*)<\/span>/g)).toEqual([
        '<span class="badge badge-warn">Mixed</span>', '<span class="badge badge-warn">AI suggestion · not confirmed</span>'])
      expect(markup).toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-assumption-confirm"/)
      expect(markup).toMatch(/<select[^>]*disabled=""[^>]*data-testid="research-assumption-state-select"|<select[^>]*data-testid="research-assumption-state-select"[^>]*disabled=""/)
      expect(markup).toContain('Clear the filters to confirm an assumption state for the complete sample.')
    }
  })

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
      queryAnswers = { 'research.expansion': { data: { last, latest, proposals: [] } } }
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
    queryAnswers = {
      'research.questions': questions([target]),
      'research.expansion': { data: { last: null, proposals: [proposal] } }
    }
    preserveFormState = true
    const screen = () => { hookNumber = 0; return renderToStaticMarkup(createElement(QuestionsPanel, { study })) }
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
    queryAnswers['research.questions'] = questions([])
    expect(screen()).toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-use-proposed-question"/)
    // No proposals, no block.
    queryAnswers['research.expansion'] = { data: { last: null, proposals: [] } }
    expect(screen()).not.toContain('Questions proposed by Continue research')
  })

  it('says how many stories take a side and never calls one story a supported or contested assumption', async () => {
    const { AssumptionsTab } = await import('../renderer/src/pages/research/AssumptionsTab')
    const { assumptionCounts } = await import('../shared/research-filters')
    const stories = [story('for', { stances: [link({ stance: 'for' })] }), ...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => story(id))]
    const one = assumptionCounts(stories, 'a1')
    expect(one.suggestedState).toBe('insufficient')
    const render = (item: AssumptionSummary) => renderToStaticMarkup(createElement(AssumptionsTab, {
      study, assumptions: [item], filters: REVIEW_DEFAULT_FILTERS, totalIncluded: 9, filteredIncludedCount: 9, onDrilldown: () => {}, onReload: () => {}
    }))
    const card = render(assumption({ ...one, state: one.suggestedState }))
    expect(card).toContain('Not enough data')
    expect(card).not.toMatch(/<span class="badge[^"]*">Supported</)
    expect(card).toMatch(/Stories that take a side<\/span>: 1 <span>of<\/span> 9\./)
    expect(card).toContain('One or two stories show that this happens, not how common it is.')
    expect(card).not.toContain('unconfirmed labels')
    // One story against is no refutation either, and the card asks to look at it.
    const against = assumptionCounts([story('no', { stances: [link({ stance: 'against' })] }), ...stories.slice(1)], 'a1')
    expect(against.suggestedState).toBe('insufficient')
    expect(render(assumption({ ...against, state: against.suggestedState }))).toContain('Check the stories counted against: doing it oneself is not a refusal to pay.')
    // Three stories for and none against are enough to suggest a state, and the caution about one or two stories goes.
    const three = assumptionCounts([...['x', 'y', 'z'].map((id) => story(id, { stances: [link({ stance: 'for' })] })), ...stories.slice(1)], 'a1')
    expect(three.suggestedState).toBe('supported')
    expect(render(assumption({ ...three, state: three.suggestedState }))).not.toContain('One or two stories show that this happens')
    // The owner may confirm the new state as any other.
    expect(card).toMatch(/<option value="insufficient">Not enough data<\/option>/)
    for (const text of ['Not enough data', 'Stories that take a side', 'One or two stories show that this happens, not how common it is.',
      'Check the stories counted against: doing it oneself is not a refusal to pay.', 'Checked by you', 'Not checked by you', 'All labels are right',
      "The AI's labels are used as they are. Correct what is wrong; nothing has to be confirmed."]) expect(russian(text), text).not.toBe(text)
  })
})
