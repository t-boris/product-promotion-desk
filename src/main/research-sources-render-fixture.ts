// What the drawings of the study tabs stand on: the stand-ins for React, the application's hooks and its buttons, the state a test sets for them, and the
// given studies, stories and assumptions. A test imports it before anything else: the stand-ins hold for what is loaded after them.

import type * as React from 'react'
import type * as JSXRuntime from 'react/jsx-runtime'
import type * as JSXDevRuntime from 'react/jsx-dev-runtime'
import { beforeAll, beforeEach, vi } from 'vitest'
import type { AnalysisStory, StoryStance, AssumptionSummary, Evidence, ResearchSample, StudyDetail } from '../shared/research'
import { translateText } from '../shared/i18n'
import type { Conclusions as ConclusionsComponent } from '../renderer/src/pages/research/Sources'
import type * as Ui from '../renderer/src/ui'
import type * as Hooks from '../renderer/src/hooks'
import type { Product } from '../shared/types'
import type { ResearchDrilldown } from '../shared/research-filters'
import { sampleCounts } from '../shared/research-filters'

const product = { id: 'p', name: 'VIVAA' } as Product
/** What a test sets for the stand-ins below: the answers of the core by method, and which state a second drawing keeps. */
export const held: {
  queryAnswers: Record<string, { data?: unknown; error?: string }> | undefined
  preserveSelection: boolean
  hookNumber: number
  selectionSlot: number | undefined
  savedSelection: ResearchDrilldown | undefined
  preserveFormState: boolean
} = { queryAnswers: undefined, preserveSelection: false, hookNumber: 0, selectionSlot: undefined, savedSelection: undefined, preserveFormState: false }
const formSlots = new Map<number, unknown>()
export const formHandlers = new Map<string, (event: { target: { value: string }; preventDefault: () => void }) => void>()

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
      if (held.preserveFormState) {
        const slot = ++held.hookNumber
        return [formSlots.has(slot) ? formSlots.get(slot) : state[0], (next: unknown) => formSlots.set(slot, next)]
      }
      if (!held.preserveSelection) return state
      const slot = ++held.hookNumber
      return [
        slot === held.selectionSlot ? held.savedSelection : state[0],
        (next: unknown) => {
          if (next && typeof next === 'object' && 'evidenceIds' in next && 'label' in next) {
            held.selectionSlot = slot
            held.savedSelection = next as ResearchDrilldown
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
    useQuery: (method: string) => ({ data: held.queryAnswers?.[method]?.data, error: held.queryAnswers?.[method]?.error ?? null, loading: !held.queryAnswers, reload: () => undefined })
  }
})
vi.mock('../renderer/src/use-hash', () => ({ useHash: () => window.location.hash }))
vi.mock('../renderer/src/product-context', () => ({ useCurrentProduct: () => ({ current: product, loading: false, error: null }) }))

export const presses = new Map<string, (() => void)[]>()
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

export const source = (id: string, over: Partial<Evidence> = {}): Evidence => ({
  id, studyId: 's', url: `https://reddit.com/comments/${id}`, origin: 'community', channel: 'r/Miami', title: `Story ${id}`, publishedAt: '2025-08-02T10:00:00.000Z',
  summary: `Summary ${id}`, relevance: 'Describes an actual payment', region: 'Miami', situation: 'Home party', difficulty: '', action: '', outcome: '', spending: 'Paid $150',
  quote: 'best $150 I spent', included: true, source: 'verifiable', unverifiableAt: null, counts: true, corrected: [],
  firstSeenAt: '2026-12-17T10:00:00.000Z', lastSeenAt: '2026-12-17T10:00:00.000Z', updatedAt: '2026-12-17T10:00:00.000Z', ...over
})

export let Conclusions: typeof ConclusionsComponent
export const invoke = vi.fn(async (..._args: unknown[]) => undefined)
beforeAll(async () => {
  vi.stubGlobal('window', { ppd: { invoke, onEvent: () => () => {} }, location: { search: '', hash: '' } })
  ;({ Conclusions } = await import('../renderer/src/pages/research/Sources'))
})
beforeEach(() => { presses.clear(); invoke.mockClear(); held.queryAnswers = undefined; held.preserveSelection = false; held.selectionSlot = undefined; held.savedSelection = undefined; held.hookNumber = 0; held.preserveFormState = false; formSlots.clear(); formHandlers.clear() })

export const studyFixture: StudyDetail = {
  id: 's', productId: 'p', question: 'What was difficult?', version: 1,
  audience: '', geography: 'Miami', language: 'en', period: '', hypothesis: '', pendingDecision: '', changeCondition: '',
  stage: 'summary', paused: false, newReplies: 1, summaryVersion: null, summaryStale: false,
  createdAt: '2026-12-17T10:00:00.000Z', updatedAt: '2026-12-17T10:00:00.000Z',
  history: [{ version: 1, question: 'What was difficult?', createdAt: '2026-12-17T10:00:00.000Z' }],
  scheduledPosts: []
}
export const storyFixture = (evidence: Evidence, over: Partial<AnalysisStory> = {}): AnalysisStory => ({
  evidence, questionVersion: 1, labelled: true, payment: 'paid', price: null, scenario: 'purchase', theme: 'Cleanup',
  reviews: { situation: 'unconfirmed', difficulty: 'unconfirmed', action: 'unconfirmed', outcome: 'unconfirmed',
    spending: 'unconfirmed', payment: 'unconfirmed', price: 'unconfirmed', scenario: 'unconfirmed', theme: 'unconfirmed' },
  stances: [], ...over
})
const emptyCount = { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 }
export const emptySample: ResearchSample = {
  stories: emptyCount, threads: [], messages: [], found: emptyCount, replies: emptyCount, manual: emptyCount,
  payment: { paid: emptyCount, willing: emptyCount, free: emptyCount, no_data: emptyCount },
  scenarios: { purchase: emptyCount, alternative: emptyCount, search: emptyCount, other: emptyCount },
  regions: [], unknownDate: emptyCount, unknownPrice: emptyCount, unknownMessages: emptyCount, pendingLabels: emptyCount,
  earliestDate: null, latestDate: null
}

// A study with an assumption, and the stories and assumptions of the tests of the third review.
export const study: StudyDetail = {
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
export const link = (over: Partial<StoryStance> = {}): StoryStance => ({ id: 'a1', statement: 'Cleanup matters', questionVersion: 1, stance: 'unclear', review: 'unconfirmed', ...over })
export const story = (id: string, over: Partial<AnalysisStory> = {}, evidence: Partial<Evidence> = {}): AnalysisStory => ({
  evidence: evidenceOf(id, evidence), questionVersion: 1, labelled: true, payment: 'paid', price: null, scenario: 'purchase', theme: 'Cleanup',
  reviews: { situation: 'unconfirmed', difficulty: 'unconfirmed', action: 'unconfirmed', outcome: 'unconfirmed',
    spending: 'unconfirmed', payment: 'unconfirmed', price: 'unconfirmed', scenario: 'unconfirmed', theme: 'unconfirmed' },
  stances: [link()], ...over
})
export const sampleOf = (stories: AnalysisStory[]): ResearchSample => ({ threads: [], messages: [], ...sampleCounts(stories, new Set(), new Set()) })
const empty = { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 }
export const assumption = (over: Partial<AssumptionSummary> = {}): AssumptionSummary => ({
  id: 'a1', statement: 'Cleanup matters', questionVersions: [1], inCurrentQuestion: true, suggestedState: 'supported',
  ownerState: null, ownerConfirmedAt: null, state: 'supported', linked: empty, support: empty, counter: empty, unclear: empty, ...over
})
export const russian = (text: string) => translateText(text, 'ru')
