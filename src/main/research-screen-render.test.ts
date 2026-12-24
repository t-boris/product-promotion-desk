// The routed Research screen rendered from answered queries, with its buttons pressed: what an action calls, what the screen shows while
// the AI works, why a disabled action is disabled, and what is shown a page at a time. Server rendering keeps no state between renders,
// so `useState` is kept in a store here; effects do not run (keyboard handling is not covered by this file).

import { createElement } from 'react'
import type * as React from 'react'
import type * as JSXRuntime from 'react/jsx-runtime'
import type * as JSXDevRuntime from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { translateText } from '../shared/i18n'
import type { AnalysisStory, AnalysisView, Evidence, ResearchDraftTarget, ResearchLinkedThreadStatus, ResearchSample, SearchView, StudyDetail } from '../shared/research'
import type { AiTaskState, Product } from '../shared/types'
import type * as Hooks from '../renderer/src/hooks'
import type { ResearchPage as ResearchPageComponent } from '../renderer/src/pages/Research'

type Handler = { onClick?: (event: unknown) => unknown; onChange?: (event: unknown) => unknown; onSubmit?: (event: unknown) => unknown; disabled: boolean }

const shared = vi.hoisted(() => ({
  seen: new Map<string, number>(),
  store: new Map<string, unknown>(),
  handlers: new Map<string, Handler[]>(),
  forms: [] as ((event: unknown) => unknown)[],
  answers: {} as Record<string, { data?: unknown; error?: string }>,
  reloads: [] as string[]
}))

function capture(type: unknown, props: Record<string, unknown> | null): void {
  if (typeof type !== 'string' || !props) return
  if (type === 'form' && typeof props.onSubmit === 'function') shared.forms.push(props.onSubmit as (event: unknown) => unknown)
  const id = props['data-testid']
  if (typeof id !== 'string') return
  const handler: Handler = { disabled: props.disabled === true }
  for (const name of ['onClick', 'onChange', 'onSubmit'] as const) if (typeof props[name] === 'function') handler[name] = props[name] as (event: unknown) => unknown
  shared.handlers.set(id, [...(shared.handlers.get(id) ?? []), handler])
}

vi.mock('react', async (original) => {
  const real = await original<typeof React>()
  return {
    ...real,
    useState: (initial: unknown) => {
      const state = real.useState(initial)
      // A state is known by the place that asked for it (the hook and the component that called the hook) and by how many times that
      // place has asked in this render, so a panel that appears or leaves does not move the states of the components after it.
      const site = (new Error().stack ?? '').split('\n').slice(2, 4).join('|')
      const nth = (shared.seen.get(site) ?? 0) + 1
      shared.seen.set(site, nth)
      const slot = `${site}#${nth}`
      const read = (): unknown => (shared.store.has(slot) ? shared.store.get(slot) : state[0])
      return [read(), (next: unknown) => shared.store.set(slot, typeof next === 'function' ? (next as (value: unknown) => unknown)(read()) : next)]
    }
  }
})
vi.mock('react/jsx-runtime', async (original) => {
  const real = await original<typeof JSXRuntime>()
  const wrap = (render: typeof real.jsx) => (type: Parameters<typeof real.jsx>[0], props: Record<string, unknown>, key?: React.Key) => {
    capture(type, props)
    return render(type, props, key)
  }
  return { ...real, jsx: wrap(real.jsx), jsxs: wrap(real.jsxs) }
})
vi.mock('react/jsx-dev-runtime', async (original) => {
  const real = await original<typeof JSXDevRuntime>()
  return {
    ...real,
    jsxDEV: (...args: Parameters<typeof real.jsxDEV>) => {
      capture(args[0], args[1] as Record<string, unknown>)
      return real.jsxDEV(...args)
    }
  }
})
vi.mock('../renderer/src/hooks', async (original) => {
  const real = await original<typeof Hooks>()
  return {
    ...real,
    useQuery: (method: string) => ({
      data: shared.answers[method]?.data,
      error: shared.answers[method]?.error ?? null,
      loading: !(method in shared.answers),
      reload: () => void shared.reloads.push(method)
    })
  }
})
vi.mock('../renderer/src/use-hash', () => ({ useHash: () => window.location.hash }))
vi.mock('../renderer/src/product-context', () => ({ useCurrentProduct: () => ({ current: { id: 'p', name: 'VIVAA' } as Product, loading: false, error: null }) }))

// ───────────── the bridge to the core: every call is recorded; an action that starts the AI can be held open ─────────────

type Reply = { ok: true; result: unknown } | { ok: false; error: { code: string; message: string } }
const held = new Map<string, (reply: Reply) => void>()
const results = new Map<string, unknown>()
const invoke = vi.fn((method: string, _args: unknown): Promise<Reply> => {
  if (held.has(method)) return new Promise((resolve) => held.set(method, resolve))
  return Promise.resolve({ ok: true, result: results.get(method) })
})
/** Keeps the next call of `method` unanswered until the returned function is called with its result. */
function hold(method: string): (result: unknown) => Promise<void> {
  held.set(method, () => undefined)
  return async (result) => {
    held.get(method)!({ ok: true, result })
    held.delete(method)
    await settle()
  }
}
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}
const callsOf = (method: string): unknown[] => invoke.mock.calls.filter(([name]) => name === method).map(([, args]) => args)

let ResearchPage: typeof ResearchPageComponent
beforeAll(async () => {
  vi.stubGlobal('window', { ppd: { invoke, onEvent: () => () => {} }, location: { search: '', hash: '' } })
  ;({ ResearchPage } = await import('../renderer/src/pages/Research'))
})
beforeEach(() => {
  shared.store.clear()
  shared.handlers.clear()
  shared.forms.length = 0
  shared.reloads.length = 0
  shared.answers = {}
  held.clear()
  results.clear()
  invoke.mockClear()
})

function screen(): string {
  shared.seen.clear()
  shared.handlers.clear()
  shared.forms.length = 0
  return renderToStaticMarkup(createElement(ResearchPage))
}
const event = (value = ''): unknown => ({ target: { value, checked: true }, preventDefault: () => {}, stopPropagation: () => {} })
/** Presses the control as the owner would: a disabled one cannot be pressed. */
function press(id: string, index = 0): unknown {
  const handler = shared.handlers.get(id)?.[index]
  expect(handler?.onClick, `no pressable ${id}`).toBeTypeOf('function')
  expect(handler!.disabled, `${id} is disabled`).toBe(false)
  return handler!.onClick!(event())
}
const type = (id: string, value: string): unknown => shared.handlers.get(id)![0]!.onChange!(event(value))
/** Submits the form as the owner would with its submit button: a form that is not the one on screen has no handler. */
const submit = (id: string): unknown => {
  const handler = shared.handlers.get(id)?.[0]
  expect(handler?.onSubmit, `no form ${id}`).toBeTypeOf('function')
  return handler!.onSubmit!(event())
}
const disabled = (id: string, index = 0): boolean => shared.handlers.get(id)![index]!.disabled
const count = (markup: string, part: string): number => markup.split(part).length - 1

// ───────────── fixtures ─────────────

const NOW = '2026-12-17T10:00:00.000Z'
const study: StudyDetail = {
  id: 's', productId: 'p', question: 'What was difficult?', version: 1,
  audience: '', geography: 'Miami', language: 'en', period: '', hypothesis: '', pendingDecision: '', changeCondition: '',
  stage: 'summary', paused: false, newReplies: 1, summaryVersion: null, summaryStale: false,
  createdAt: NOW, updatedAt: NOW, history: [{ version: 1, question: 'What was difficult?', createdAt: NOW }], scheduledPosts: []
}
const source = (id: string, over: Partial<Evidence> = {}): Evidence => ({
  id, studyId: 's', url: `https://reddit.com/comments/${id}`, origin: 'community', channel: 'r/Miami', title: `Story ${id}`, publishedAt: '2025-08-02T10:00:00.000Z',
  summary: `Summary ${id}`, relevance: 'Describes an actual payment', region: 'Miami', situation: 'Home party', difficulty: '', action: '', outcome: '', spending: 'Paid $150',
  quote: '', included: true, source: 'verifiable', unverifiableAt: null, counts: true, corrected: [],
  firstSeenAt: NOW, lastSeenAt: NOW, updatedAt: NOW, ...over
})
const story = (id: string, over: Partial<AnalysisStory> = {}, evidence: Partial<Evidence> = {}): AnalysisStory => ({
  evidence: source(id, evidence), questionVersion: 1, labelled: true, payment: 'paid', price: null, scenario: 'purchase', theme: 'Cleanup',
  reviews: { situation: 'unconfirmed', difficulty: 'unconfirmed', action: 'unconfirmed', outcome: 'unconfirmed',
    spending: 'unconfirmed', payment: 'unconfirmed', price: 'unconfirmed', scenario: 'unconfirmed', theme: 'unconfirmed' },
  stances: [], ...over
})
const none = { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 }
const sampleOf = (stories: AnalysisStory[]): ResearchSample => {
  const all = { evidenceIds: stories.map((item) => item.evidence.id), unconfirmed: stories.length, unconfirmedLabels: stories.length * 9 }
  return {
    stories: all, threads: [], messages: [], found: all, replies: none, manual: none,
    payment: { paid: all, willing: none, free: none, no_data: none },
    scenarios: { purchase: all, alternative: none, search: none, other: none },
    regions: [], unknownDate: none, unknownPrice: none, unknownMessages: none, pendingLabels: none, earliestDate: null, latestDate: null
  }
}
const analysisOf = (stories: AnalysisStory[], over: Partial<AnalysisView> = {}): AnalysisView => ({
  current: { questionVersion: 1, stories, sample: sampleOf(stories), themes: [], assumptions: [], collectionIssues: [] },
  snapshots: [], decisions: [], metrics: { correctedLabels: 0, labelCorrectionEvents: 0, decisionCorrections: 0, correctedConclusions: 0 }, ...over
})
const target: ResearchDraftTarget = {
  channelId: 'c1', platform: 'reddit', target: 'r/Miami', destination: 'https://www.reddit.com/r/Miami/',
  accountId: 'a1', author: 'maria', identity: 'maria', role: 'Founder', profileKind: 'personal',
  disclosure: 'Disclosure: I am affiliated with VIVAA.', key: 'k1'
}
const thread: ResearchLinkedThreadStatus = {
  id: 'lt1', questionVersion: 1, target, externalId: 't3_abc', url: 'https://reddit.com/comments/abc',
  provenance: 'owner_link', originalAuthorMatches: true, verifiedAt: NOW, threadState: 'verifiable', removedAt: null,
  lastRunAt: null, lastSuccessAt: null, lastError: null, lastErrorKind: null, incompleteLastRead: false, newReplies: 0, uniqueMessages: 0,
  activeMessages: 0, deletedMessages: 0, ownMessages: 0, storyCount: 0, authorCurrent: true, canClarify: true, canClarifyReason: null, stories: []
}
const searchView = (over: Partial<SearchView> = {}): SearchView => ({
  version: 1, running: false, runId: null, channels: [],
  plan: { phrases: ['party cleanup'], period: '', language: '', web: true, channelIds: [], links: [] }, results: [], ...over
})
const task = (title: string): AiTaskState => ({
  id: 't1', title, engineLabel: 'Claude Code', subject: 's', startedAt: new Date().toISOString(), finishedAt: null, status: 'running', lines: ['Reading the stories'], error: null
})
function answer(stories: AnalysisStory[] = [story('a'), story('b')], over: Record<string, { data?: unknown; error?: string }> = {}): void {
  shared.answers = {
    'research.list': { data: [study] },
    'research.get': { data: study },
    'research.analysis': { data: analysisOf(stories) },
    'research.evidence': { data: { items: stories.map((item) => item.evidence), conclusions: [] } },
    'research.replies': { data: { threads: [thread], manualLinks: [], manualChannels: [], clarificationSuggestion: '' } },
    'research.questions': { data: { questionVersion: 1, targets: [target], drafts: [], threads: [], suggestion: { title: 'Title', text: 'Text' } } },
    'research.search': { data: searchView() },
    'ai.activity': { data: [] },
    ...over
  }
}
const ref = { productId: 'p', studyId: 's' }

// ───────────── the screen ─────────────

describe('the Research screen from answered queries', () => {
  it('opens the new study after it is created, while the list still holds the old answer (R61)', async () => {
    shared.answers = { 'research.list': { data: [] }, 'ai.activity': { data: [] } }
    window.location.hash = '#/research/new'
    expect(screen()).toContain('New study')
    type('research-question', 'What did families pay for?')
    results.set('research.create', { ...study, id: 'fresh', question: 'What did families pay for?' })
    screen()
    shared.forms[0]!(event())
    await settle()
    expect(callsOf('research.create')).toEqual([{ productId: 'p', question: 'What did families pay for?' }])
    expect(window.location.hash).toBe('#/research/fresh')
    // The form leaves the screen with its state. The list answer has not arrived yet: the route decides, and the study is shown, not the list.
    shared.store.clear()
    shared.answers['research.get'] = { data: { ...study, id: 'fresh', question: 'What did families pay for?' } }
    shared.answers['research.analysis'] = { data: analysisOf([]) }
    const opened = screen()
    expect(opened).toContain('data-testid="research-card"')
    expect(opened).toContain('What did families pay for?')
    expect(opened).not.toContain('data-testid="research-list"')
    expect(window.location.hash).toBe('#/research/fresh')
  })

  it('shows no zero counts and no endless wait when the analysis is loading or has failed, and keeps Questions usable (R64)', () => {
    answer()
    delete shared.answers['research.analysis']
    window.location.hash = '#/research/s/answers'
    const loading = screen()
    expect(loading).toContain('Loading analysis')
    expect(loading).not.toContain('research-tab-count-')
    expect(loading).not.toContain('data-testid="research-filter-bar"')

    shared.answers['research.analysis'] = { error: 'Analysis failed.' }
    for (const tab of ['assumptions', 'answers', 'statistics', 'conclusions']) {
      window.location.hash = `#/research/s/${tab}`
      const failed = screen()
      expect(failed, tab).toContain('Analysis failed.')
      expect(failed, tab).toContain('The analysis could not be loaded, so the counts and labels are not shown.')
      expect(failed, tab).not.toContain('Loading analysis')
      expect(failed, tab).not.toContain('research-tab-count-')
      expect(failed, tab).not.toContain('data-testid="research-filter-bar"')
    }
    press('research-analysis-retry')
    expect(shared.reloads).toEqual(['research.analysis'])

    window.location.hash = '#/research/s/questions'
    const questions = screen()
    expect(questions).toContain('Research question draft')
    expect(questions).toContain('data-testid="research-replies-panel"')
    expect(questions).toContain('data-testid="research-analysis-failed"')
    expect(questions).not.toContain('data-testid="research-question-versions"')
    expect(questions).not.toContain('Loading analysis')

    // With the analysis the numbers come back.
    shared.answers['research.analysis'] = { data: analysisOf([story('a'), story('b')]) }
    const ready = screen()
    expect(ready).toMatch(/data-testid="research-tab-count-answers">2</)
    expect(ready).toContain('data-testid="research-question-versions"')
    expect(ready).toContain('data-testid="research-filter-bar"')
  })

  it('says beside every action why it cannot start while the study is paused or ended (R140)', () => {
    for (const [stopped, reason] of [
      [{ paused: true }, 'Study paused: no new searches, reply reads or AI work will start. Press Resume to continue.'],
      [{ stage: 'ended' as const }, 'Study ended: no new searches, reply reads or AI work will start. To continue, set an earlier stage in Edit study.']
    ] as const) {
      const held = { ...study, ...stopped }
      answer([story('a')], {
        'research.get': { data: held },
        'research.search': { data: searchView({ runId: 'r', results: [{ status: 'unreachable', found: 0 }] }) }
      })
      shared.store.clear()

      window.location.hash = '#/research/s/conclusions'
      const conclusions = screen()
      expect(disabled('research-action-refresh')).toBe(true)
      expect(conclusions).toMatch(new RegExp(`data-testid="research-stopped-reason"[^>]*>${reason}`))
      expect(disabled('research-recalculate')).toBe(true)
      expect(conclusions).toMatch(new RegExp(`data-testid="research-recalculate-reason"[^>]*>${reason}`))

      window.location.hash = '#/research/s/questions'
      const questions = screen()
      expect(disabled('research-replies-refresh')).toBe(true)
      expect(questions).toMatch(new RegExp(`data-testid="research-replies-refresh-reason"[^>]*>${reason}`))
      expect(disabled('research-question-link-verify')).toBe(true)
      expect(questions).toMatch(new RegExp(`data-testid="research-question-link-reason"[^>]*>${reason}`))
      expect(disabled('research-manual-attach')).toBe(true)

      window.location.hash = '#/research/s/answers'
      screen()
      press('research-toggle-search')
      const answers = screen()
      expect(disabled('research-translate-story')).toBe(true)
      expect(disabled('research-run')).toBe(true)
      expect(answers).toMatch(new RegExp(`data-testid="research-run-reason"[^>]*>${reason}`))
      expect(disabled('research-retry')).toBe(true)
      expect(answers).toMatch(new RegExp(`data-testid="research-retry-reason"[^>]*>${reason}`))
      // Header, Translate, Search and Retry each carry the sentence.
      expect(count(answers, reason)).toBe(4)
      expect(translateText(reason, 'ru'), reason).not.toBe(reason)
    }
    expect(invoke).not.toHaveBeenCalled()
  })

  it('names what is missing beside the thread link, the plan save and a retry held back by unsaved plan edits (R140)', () => {
    answer([story('a')], { 'research.search': { data: searchView({ runId: 'r', results: [{ status: 'unreachable', found: 0 }] }) } })
    window.location.hash = '#/research/s/questions'
    const questions = screen()
    expect(disabled('research-question-link-verify')).toBe(true)
    expect(questions).toMatch(/data-testid="research-question-link-reason"[^>]*>Choose a community and account</)
    expect(questions).not.toContain('research-replies-refresh-reason')

    window.location.hash = '#/research/s/answers'
    screen()
    press('research-toggle-search')
    const plan = screen()
    expect(disabled('research-plan-save')).toBe(true)
    expect(plan).toContain('No changes to save.')
    expect(disabled('research-retry')).toBe(false)
    expect(plan).not.toContain('research-retry-reason')
    type('research-phrases', 'party cleanup\nvenue')
    const edited = screen()
    expect(disabled('research-plan-save')).toBe(false)
    expect(disabled('research-retry')).toBe(true)
    expect(edited).toMatch(/data-testid="research-retry-reason"[^>]*>Save or discard the plan edits before retrying a step\./)
  })

  it('asks before ending a study and ends it only on the confirming press (R141)', async () => {
    answer()
    window.location.hash = '#/research/s/conclusions'
    expect(screen()).not.toContain('End this study?')
    press('research-end-study')
    expect(invoke).not.toHaveBeenCalled()
    const asking = screen()
    expect(asking).toContain('End this study? New searches, reply reads and AI work will no longer start in it.')
    press('research-end-study-confirm')
    await settle()
    expect(callsOf('research.update')).toEqual([{ ...ref, version: 1, changes: { stage: 'ended' } }])
    expect(screen()).not.toContain('End this study?')
  })

  it('shows long lists a page at a time and keeps the chosen story when the list re-sorts (R142)', () => {
    const many = Array.from({ length: 30 }, (_, index) => story(`e${index}`))
    answer(many, { 'research.list': { data: Array.from({ length: 30 }, (_, index) => ({ ...study, id: `s${index}`, question: `Question ${index}` })) } })
    window.location.hash = '#/research'
    const list = screen()
    expect(count(list, 'class="link-btn"')).toBe(25)
    expect(list).toContain('Showing 25 of 30')
    press('research-list-more-button')
    expect(count(screen(), 'class="link-btn"')).toBe(30)

    shared.store.clear()
    window.location.hash = '#/research/s/answers'
    const first = screen()
    expect(count(first, 'data-testid="research-answer-row"')).toBe(25)
    expect(first).toContain('data-testid="research-found-more"')
    // Nothing chosen yet: the first row is shown beside the list.
    expect(first).toMatch(/class="research-answer-row selected"[^>]*data-evidence-id="e0"/)
    press('research-answer-select', 3)
    expect(screen()).toMatch(/class="research-answer-row selected"[^>]*data-evidence-id="e3"/)
    // A story that rises to the top does not take the pane away.
    shared.answers['research.analysis'] = { data: analysisOf([story('newer'), ...many]) }
    const resorted = screen()
    expect(resorted).toMatch(/class="research-answer-row selected"[^>]*data-evidence-id="e3"/)
    expect(count(resorted, 'class="research-answer-row selected"')).toBe(1)
    press('research-found-more-button')
    expect(count(screen(), 'data-testid="research-answer-row"')).toBe(31)
  })

  it('states what the screen and each optional study field are for, in both languages (R143)', () => {
    shared.answers = { 'research.list': { data: [] }, 'ai.activity': { data: [] } }
    window.location.hash = '#/research/new'
    const form = screen()
    expect(form).toContain('VIVAA · Ask a question about your buyers, collect their stories and record what you decide')
    const purposes = [...form.matchAll(/<span class="field-label">([^<]+)<\/span>(?:<input|<textarea)[^>]*>(?:[^<]*<\/textarea>)?<span class="hint">([^<]+)<\/span>/g)].map((match) => [match[1], match[2]])
    expect(purposes.map(([label]) => label)).toEqual(['Audience', 'Geography', 'Language', 'Period', 'Hypothesis', 'What would change your mind', 'Decision this should inform'])
    for (const [label, purpose] of purposes) expect(translateText(purpose!.replace(/&#x27;/g, "'"), 'ru'), label).not.toBe(purpose)
    expect(translateText('VIVAA · Ask a question about your buyers, collect their stories and record what you decide', 'ru')).toBe('VIVAA · Задайте вопрос о покупателях, соберите их истории и запишите своё решение')
  })

  it('leaves the affiliation sentence to the owner on a channel that is neither English nor Russian (R67)', () => {
    const spanish: ResearchDraftTarget = { ...target, disclosure: 'Aviso: trabajo con VIVAA.', disclosureRequired: true }
    answer([], { 'research.questions': { data: { questionVersion: 1, threads: [], suggestion: { title: '', text: '' },
      targets: [{ ...spanish, disclosure: '', suggestion: { title: '', text: '' } }],
      drafts: [{ id: 'd1', studyId: 's', version: 1, questionVersion: 1, target: spanish, title: '¿Qué fue difícil?', text: 'Cuéntanos tu experiencia.',
        createdAt: NOW, rejectedAt: null, review: null, targetCurrent: true }] } } })
    window.location.hash = '#/research/s/questions'
    const editor = screen()
    // The owner's own sentence is in a field they can edit; the application adds no English sentence to a Spanish question.
    expect(editor).toMatch(/<textarea[^>]*data-testid="research-disclosure"[^>]*>Aviso: trabajo con VIVAA\.<\/textarea>/)
    expect(editor).toContain('Cuéntanos tu experiencia.\n\nAviso: trabajo con VIVAA.')
    expect(editor).not.toContain('Disclosure: I am affiliated')
    type('research-disclosure', '')
    const empty = screen()
    expect(disabled('research-draft-save')).toBe(true)
    expect(empty).toContain('Write your affiliation disclosure in the channel language.')
  })
})

// ───────────── the actions that start the AI ─────────────

describe('the Research actions that start the AI', () => {
  const working = (markup: string, title: string): void => {
    expect(markup).toContain('data-testid="ai-progress-s"')
    expect(markup).toContain(`<strong>${title}</strong>`)
    expect(markup).toContain('Reading the stories')
    expect(markup).toContain('data-testid="ai-task-stop-t1"')
  }

  it('Search for stories: calls the search with the plan, shows the progress with Stop, and reloads when it ends', async () => {
    answer()
    shared.answers['ai.activity'] = { data: [task('Searching for buyer stories')] }
    window.location.hash = '#/research/s/statistics'
    screen()
    press('research-action-find')
    expect(window.location.hash).toBe('#/research/s/answers')
    expect(screen()).toContain('data-testid="research-phrases"')
    const finish = hold('research.search.run')
    void press('research-run')
    expect(callsOf('research.search.run')).toEqual([{ ...ref, version: 1, plan: searchView().plan }])
    const running = screen()
    expect(running).toContain('Searching…')
    working(running, 'Searching for buyer stories')
    expect(disabled('research-run')).toBe(true)
    press('ai-task-stop-t1')
    expect(callsOf('ai.stop')).toEqual([{ id: 't1' }])
    shared.answers['ai.activity'] = { data: [] }
    await finish(searchView())
    const done = screen()
    expect(done).not.toContain('Searching…')
    expect(done).not.toContain('ai-progress-s')
    expect(shared.reloads).toContain('research.search')
    expect(disabled('research-run')).toBe(false)
  })

  it('Retry this step: retries the failed read of the latest run', async () => {
    answer([story('a')], { 'research.search': { data: searchView({ runId: 'run7', results: [{ status: 'login', found: 0 }] }) } })
    window.location.hash = '#/research/s/answers'
    screen()
    press('research-toggle-search')
    screen()
    const finish = hold('research.search.retry')
    void press('research-retry')
    expect(callsOf('research.search.retry')).toEqual([{ ...ref, runId: 'run7', index: 0 }])
    shared.answers['ai.activity'] = { data: [task('Searching for buyer stories')] }
    working(screen(), 'Searching for buyer stories')
    await finish(searchView())
    expect(shared.reloads).toContain('research.search')
  })

  it('Refresh replies: from the study header and from a thread, with the progress while the replies are summarized', async () => {
    answer()
    shared.answers['ai.activity'] = { data: [task('Summarizing thread replies')] }
    window.location.hash = '#/research/s/conclusions'
    screen()
    const finish = hold('research.replies.refresh')
    void press('research-action-refresh')
    expect(callsOf('research.replies.refresh')).toEqual([ref])
    const running = screen()
    expect(running).toContain('Refreshing replies…')
    working(running, 'Summarizing thread replies')
    expect(disabled('research-action-refresh')).toBe(true)
    await finish({ threads: [thread], manualLinks: [], manualChannels: [], clarificationSuggestion: '' })
    expect(screen()).not.toContain('Refreshing replies…')
    expect(shared.reloads).toEqual(expect.arrayContaining(['research.get', 'research.analysis', 'research.evidence', 'research.replies']))

    shared.store.clear()
    invoke.mockClear()
    window.location.hash = '#/research/s/questions'
    screen()
    const finishThread = hold('research.replies.refresh')
    void press('research-replies-refresh')
    expect(callsOf('research.replies.refresh')).toEqual([{ ...ref, linkedThreadId: 'lt1' }])
    working(screen(), 'Summarizing thread replies')
    await finishThread({ threads: [thread], manualLinks: [], manualChannels: [], clarificationSuggestion: '' })
  })

  it('Calculate conclusion: also the retry of labelling that the screen asks for, with the progress and Stop', async () => {
    const labelIssue = 'Some stories still need AI labels. Recalculate when the AI engine chosen in Settings is available.'
    answer()
    shared.answers['research.analysis'] = { data: analysisOf([story('a', { labelled: false })], { labelIssue }) }
    shared.answers['ai.activity'] = { data: [task('Labelling research story')] }
    window.location.hash = '#/research/s/conclusions'
    const before = screen()
    expect(before).toContain(labelIssue)
    expect(before).toContain('Calculate conclusion')
    const finish = hold('research.analysis.recalculate')
    void press('research-recalculate')
    expect(callsOf('research.analysis.recalculate')).toEqual([{ ...ref, version: 1 }])
    const running = screen()
    expect(running).toContain('Calculating…')
    working(running, 'Labelling research story')
    expect(disabled('research-recalculate')).toBe(true)
    press('ai-task-stop-t1')
    expect(callsOf('ai.stop')).toEqual([{ id: 't1' }])
    await finish(analysisOf([story('a')]))
    expect(screen()).not.toContain('Calculating…')
    expect(shared.reloads).toContain('research.analysis')
  })

  // R144: the last of the actions that start the AI was only checked to be enabled or disabled; here it is submitted.
  it('Attach verifiable link: sends what was typed, shows the progress with Stop, and clears the form when it ends', async () => {
    answer()
    shared.answers['ai.activity'] = { data: [task('Labelling research story')] }
    window.location.hash = '#/research/s/questions'
    screen()
    expect(disabled('research-manual-attach')).toBe(true)
    type('research-manual-url', 'https://example.com/forum/thread-9')
    screen()
    expect(disabled('research-manual-attach')).toBe(true)
    type('research-manual-summary', 'A family paid a cleaner after the party.')
    type('research-manual-quote', 'paid a cleaner')
    type('research-manual-region', 'Miami')
    const filled = screen()
    expect(filled).toContain('https://example.com/forum/thread-9')
    expect(disabled('research-manual-attach')).toBe(false)
    const finish = hold('research.replies.attachManualLink')
    void submit('research-manual-form')
    expect(callsOf('research.replies.attachManualLink')).toEqual([{
      ...ref,
      input: { channelId: null, channel: '', url: 'https://example.com/forum/thread-9', summary: 'A family paid a cleaner after the party.', quote: 'paid a cleaner', region: 'Miami' }
    }])
    const running = screen()
    expect(running).toContain('Attaching link…')
    working(running, 'Labelling research story')
    expect(disabled('research-manual-attach')).toBe(true)
    press('ai-task-stop-t1')
    expect(callsOf('ai.stop')).toEqual([{ id: 't1' }])
    shared.answers['ai.activity'] = { data: [] }
    await finish({ threads: [thread], manualLinks: [], manualChannels: [], clarificationSuggestion: '' })
    const done = screen()
    expect(done).not.toContain('Attaching link…')
    expect(done).not.toContain('ai-progress-s')
    expect(done).not.toContain('https://example.com/forum/thread-9')
    expect(done).not.toContain('A family paid a cleaner after the party.')
    expect(shared.reloads).toContain('research.replies')
    expect(disabled('research-manual-attach')).toBe(true)
  })

  it('Translate: asks for the chosen story, shows the progress, then the translation with the way back', async () => {
    answer([story('a'), story('b')])
    shared.answers['ai.activity'] = { data: [task('Translating research story')] }
    window.location.hash = '#/research/s/answers'
    screen()
    const finish = hold('research.evidence.translate')
    void press('research-translate-story')
    expect(callsOf('research.evidence.translate')).toEqual([{ ...ref, evidenceId: 'a' }])
    const running = screen()
    working(running, 'Translating research story')
    expect(disabled('research-translate-story')).toBe(true)
    shared.answers['ai.activity'] = { data: [] }
    await finish({ summary: 'Пересказ истории', relevance: 'Описана оплата', situation: 'Праздник дома', difficulty: '', action: '', outcome: '', spending: 'Заплатили $150' })
    const translated = screen()
    expect(translated).toContain('Translated story')
    expect(translated).toContain('Пересказ истории')
    expect(translated).toContain('Заплатили $150')
    expect(translated).toContain('Show original')
    expect(translated).not.toContain('ai-progress-s')
  })

  it('shows the refusal of an AI action where the screen shows errors', async () => {
    answer()
    window.location.hash = '#/research/s/conclusions'
    screen()
    invoke.mockImplementationOnce(() => Promise.resolve({ ok: false, error: { code: 'invalid_state', message: 'Resume the study before starting new work.' } }))
    void press('research-recalculate')
    await settle()
    const refused = screen()
    expect(refused).toContain('Resume the study before starting new work.')
    expect(refused).not.toContain('Calculating…')
  })
})
