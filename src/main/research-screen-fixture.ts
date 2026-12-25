// What the test of the Research screen stands on (research-screen-render.test.ts): the record of the controls on the screen, the bridge to the
// core, and a study with the answers of the core about it. Nothing of the application uses it, and it does not load React: the test replaces it.
import { vi } from 'vitest'
import type { AnalysisStory, AnalysisView, Evidence, ResearchDraftTarget, ResearchLinkedThreadStatus, ResearchSample, SearchView, StudyDetail } from '../shared/research'
import type { AiTaskState } from '../shared/types'

export type Handler = { onClick?: (event: unknown) => unknown; onChange?: (event: unknown) => unknown; onSubmit?: (event: unknown) => unknown; disabled: boolean }

export const shared = {
  seen: new Map<string, number>(),
  store: new Map<string, unknown>(),
  handlers: new Map<string, Handler[]>(),
  forms: [] as ((event: unknown) => unknown)[],
  answers: {} as Record<string, { data?: unknown; error?: string }>,
  reloads: [] as string[]
}

export function capture(type: unknown, props: Record<string, unknown> | null): void {
  if (typeof type !== 'string' || !props) return
  if (type === 'form' && typeof props.onSubmit === 'function') shared.forms.push(props.onSubmit as (event: unknown) => unknown)
  const id = props['data-testid']
  if (typeof id !== 'string') return
  const handler: Handler = { disabled: props.disabled === true }
  for (const name of ['onClick', 'onChange', 'onSubmit'] as const) if (typeof props[name] === 'function') handler[name] = props[name] as (event: unknown) => unknown
  shared.handlers.set(id, [...(shared.handlers.get(id) ?? []), handler])
}

// ───────────── the bridge to the core: every call is recorded; an action that starts the AI can be held open ─────────────

type Reply = { ok: true; result: unknown } | { ok: false; error: { code: string; message: string } }
export const held = new Map<string, (reply: Reply) => void>()
export const results = new Map<string, unknown>()
export const invoke = vi.fn((method: string, _args: unknown): Promise<Reply> => {
  if (held.has(method)) return new Promise((resolve) => held.set(method, resolve))
  return Promise.resolve({ ok: true, result: results.get(method) })
})
/** Keeps the next call of `method` unanswered until the returned function is called with its result. */
export function hold(method: string): (result: unknown) => Promise<void> {
  held.set(method, () => undefined)
  return async (result) => {
    held.get(method)!({ ok: true, result })
    held.delete(method)
    await settle()
  }
}
export const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}
export const callsOf = (method: string): unknown[] => invoke.mock.calls.filter(([name]) => name === method).map(([, args]) => args)

// ───────────── a study and the answers of the core about it ─────────────

export const NOW = '2026-12-17T10:00:00.000Z'
export const study: StudyDetail = {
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
export const story = (id: string, over: Partial<AnalysisStory> = {}, evidence: Partial<Evidence> = {}): AnalysisStory => ({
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
export const analysisOf = (stories: AnalysisStory[], over: Partial<AnalysisView> = {}): AnalysisView => ({
  current: { questionVersion: 1, stories, sample: sampleOf(stories), themes: [], assumptions: [], collectionIssues: [] },
  snapshots: [], decisions: [], metrics: { correctedLabels: 0, labelCorrectionEvents: 0, decisionCorrections: 0, correctedConclusions: 0 }, ...over
})
export const target: ResearchDraftTarget = {
  channelId: 'c1', platform: 'reddit', target: 'r/Miami', destination: 'https://www.reddit.com/r/Miami/',
  accountId: 'a1', author: 'maria', identity: 'maria', role: 'Founder', profileKind: 'personal',
  disclosure: 'Disclosure: I am affiliated with VIVAA.', key: 'k1'
}
export const thread: ResearchLinkedThreadStatus = {
  id: 'lt1', questionVersion: 1, target, externalId: 't3_abc', url: 'https://reddit.com/comments/abc',
  provenance: 'owner_link', originalAuthorMatches: true, verifiedAt: NOW, threadState: 'verifiable', removedAt: null,
  lastRunAt: null, lastSuccessAt: null, lastError: null, lastErrorKind: null, incompleteLastRead: false, newReplies: 0, uniqueMessages: 0,
  activeMessages: 0, deletedMessages: 0, ownMessages: 0, storyCount: 0, authorCurrent: true, canClarify: true, canClarifyReason: null, stories: []
}
export const searchView = (over: Partial<SearchView> = {}): SearchView => ({
  version: 1, running: false, runId: null, channels: [],
  plan: { phrases: ['party cleanup'], period: '', language: '', web: true, channelIds: [], links: [] }, results: [], ...over
})
export const task = (title: string): AiTaskState => ({
  id: 't1', title, engineLabel: 'Claude Code', subject: 's', startedAt: new Date().toISOString(), finishedAt: null, status: 'running', lines: ['Reading the stories'], error: null
})
const questions = { questionVersion: 1, targets: [target], drafts: [], threads: [], suggestion: { title: 'Title', text: 'Text' } }
export function answer(stories: AnalysisStory[] = [story('a'), story('b')], over: Record<string, { data?: unknown; error?: string }> = {}): void {
  shared.answers = {
    'research.list': { data: [study] },
    'research.get': { data: study },
    'research.analysis': { data: analysisOf(stories) },
    'research.evidence': { data: { items: stories.map((item) => item.evidence), conclusions: [] } },
    'research.replies': { data: { threads: [thread], manualLinks: [], manualChannels: [], clarificationSuggestion: '' } },
    'research.questions': { data: questions },
    'research.search': { data: searchView() },
    'ai.activity': { data: [] },
    ...over
  }
}
export const ref = { productId: 'p', studyId: 's' }
