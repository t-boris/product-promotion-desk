// What the drawing of the assistant's screens stands on: the window, the state the stand-ins for React and for the application's hooks share with the
// tests, those stand-ins, and the given answers. It imports types only: it is loaded while React itself is being replaced.

import type * as React from 'react'
import type * as JSXRuntime from 'react/jsx-runtime'
import type * as JSXDevRuntime from 'react/jsx-dev-runtime'
import type { TestCore } from '../core/testing/fakes'
import type { AssistantMessage, AssistantView, SearchSummary, StudyCard } from '../shared/assistant'
import type { Product } from '../shared/types'

export interface Props { [name: string]: unknown; onClick?: () => void; onChange?: (event: { target: { value: string } }) => void }

const location = { hash: '#/overview' }
Object.assign(globalThis, { window: {
  location, history: { replaceState: (_state: unknown, _title: string, hash: string) => { location.hash = hash } }, addEventListener: () => undefined, removeEventListener: () => undefined,
  localStorage: { getItem: () => 'open', setItem: () => undefined }
} })

export const shared = {
  answers: {} as Record<string, unknown>,
  /** Without it a screen gets `answers`, and a press does nothing. */
  core: null as TestCore | null,
  current: null as Product | null,
  /** What the screens asked the core for, by method and arguments; a question without an answer yet is asked before the next drawing. */
  known: new Map<string, unknown>(), wanted: new Map<string, () => Promise<unknown>>(),
  called: [] as string[], running: [] as Promise<unknown>[],
  /** The controls of the last drawing by their test id or name; a form is `form`. */
  controls: new Map<string, Props>(),
  /** The state of the drawn components by the order of their hooks, kept between two drawings of the same screen. */
  slots: null as unknown[] | null, slot: 0
}
const noted = (type: unknown, props: Props): void => {
  if (typeof type === 'string') for (const id of [props['data-testid'], props.name, type === 'form' ? 'form' : null]) if (typeof id === 'string') shared.controls.set(id, props)
}

/** React whose `useState` keeps its state in `shared.slots` when a test asks for that. */
export function reactStandIn(real: typeof React): object {
  type Store = typeof real.useSyncExternalStore
  const useSyncExternalStore = ((subscribe, snapshot) => real.useSyncExternalStore(subscribe, snapshot, snapshot)) as Store
  const useState = (initial: unknown): unknown => {
    const state = real.useState(initial)
    if (!shared.slots) return state
    const { slots } = shared
    const at = shared.slot++
    if (!(at in slots)) slots[at] = state[0]
    return [slots[at], (next: unknown) => { slots[at] = typeof next === 'function' ? (next as (value: unknown) => unknown)(slots[at]) : next }]
  }
  return { ...real, useSyncExternalStore, useState }
}
export function jsxStandIn(real: typeof JSXRuntime): object {
  const wrap = (render: typeof real.jsx): typeof real.jsx => (type, props, key) => { noted(type, props as Props); return render(type, props, key) }
  return { ...real, jsx: wrap(real.jsx), jsxs: wrap(real.jsxs) }
}
export function jsxDevStandIn(real: typeof JSXDevRuntime): object {
  return { ...real, jsxDEV: (...args: Parameters<typeof real.jsxDEV>) => { noted(args[0], args[1] as Props); return real.jsxDEV(...args) } }
}

const ask = (method: string, args: unknown): Promise<unknown> => shared.core!.core.router.call(method as 'assistant.view', args as { productId: string })
const answer = (data: unknown) => ({ data, error: null, loading: false, reload: () => undefined })
function useQuery(method: string, args: unknown, _scopes: unknown, options?: { skip?: boolean }): object {
  if (options?.skip) return answer(undefined)
  if (!shared.core || method in shared.answers) return answer(shared.answers[method])
  const key = `${method} ${JSON.stringify(args)}`
  if (!shared.known.has(key)) shared.wanted.set(key, () => ask(method, args))
  return answer(shared.known.get(key))
}
const useAction = (work: (...args: unknown[]) => Promise<unknown>) => [(...args: unknown[]) => {
  if (!shared.core) return undefined
  const done = work(...args)
  shared.running.push(done)
  return done
}, { busy: false, error: null }]
/** The hooks of the application, answered by `shared.answers` or by the core of the test. */
export const hooksStandIn = (real: object): object => ({ ...real, call: (method: string, args: unknown) => { shared.called.push(method); return ask(method, args) }, useQuery, useAction })

export const product = { id: 'p', name: 'VIVAA', websiteUrl: 'https://vivaa.test', description: 'x' } as Product
export const message = (fields: Partial<AssistantMessage>): AssistantMessage => ({
  id: 'm', role: 'assistant', kind: 'text', body: '', status: 'done', error: null, program: false, forgotten: false, createdAt: '2026-12-24T10:00:00.000Z', question: '', picks: [], where: null,
  proposal: null, setAside: false, summary: null, terms: [], check: null, checked: null, card: null, improvement: null, ...fields
})
export const first = message({ id: 'f', kind: 'first', question: 'Кто?', picks: ['Мамы'], proposal: { step: 'who', title: 'Узнать, кто платит', reason: 'Пока неизвестно.', question: 'Кто?', picks: ['Мамы'], where: 'research' } })
export const view = (fields: Partial<AssistantView> = {}): AssistantView => ({ productId: 'p', proposalState: 'ready', proposal: first, proposalError: null, messages: [first], memory: [], terms: [], unseen: true, ...fields })
export const card: StudyCard = { question: 'За что платят?', assumptions: ['Уборка'], preferred: [{ place: 'Отзывы', why: 'там заплатившие' }], excluded: ['reddit.com'], condition: 'Три семьи против', audience: '', geography: 'Майами', language: '', period: '', phrases: [] }
export const summary: SearchSummary = {
  studyId: 's', question: 'За что платят?', end: 'read', added: 3, stories: 8, customers: 2, assumptions: [{ statement: 'Уборка', state: 'supported', support: 5, counter: 1 }],
  learned: [{ text: 'Утомляет уборка', stories: ['a', 'b', 'c'] }], early: [{ text: 'Про декор мало', stories: ['d'] }], judgement: { condition: 'Три семьи против', value: 'not_met', text: 'Так сказала одна семья', stories: ['d'] },
  recommendation: 'Спросить клиентов.', reason: 'Они знают.', next: 'customers', where: 'research', detail: null
}
