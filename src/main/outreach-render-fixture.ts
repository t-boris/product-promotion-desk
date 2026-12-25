// What the drawings of the work with companies stand on: the stand-ins for React and for the application's hooks, a new core with a campaign before each
// test, and the hands of the owner: going to a tab, pressing a button, typing in a field.
// A test imports it before anything else: the stand-ins hold for what is loaded after them.

import { createElement } from 'react'
import type * as React from 'react'
import type * as JSXRuntime from 'react/jsx-runtime'
import type * as JSXDevRuntime from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, vi } from 'vitest'
import type { ApiMethod } from '../shared/api'
import type { CampaignView, OutreachTab, SentCandidate } from '../shared/outreach'
import { translateText } from '../shared/i18n'
import { seedProduct } from '../core/pipeline/scheduler-seed'
import { FakeOutreachMail, type FakeMessage } from '../core/testing/fake-outreach-mail'
import { FakeClock, makeTestCore, type TestCore } from '../core/testing/fakes'
import type * as Hooks from '../renderer/src/hooks'
import { Workspace } from '../renderer/src/pages/outreach/Workspace'
import { parseOutreachHash } from '../renderer/src/route'

// Server rendering keeps no state between two drawings, so `useState` is kept in a store here: a form opened by a press is there in the next drawing.
type Press = { act: (event: unknown) => unknown; disabled: boolean }
const shared = vi.hoisted(() => {
  const kept = {
  seen: new Map<string, number>(), store: new Map<string, unknown>(),
  buttons: new Map<string, { act: (event: unknown) => unknown; disabled: boolean }[]>(), fields: new Map<string, ((value: string) => void)[]>(), forms: [] as ((event: unknown) => unknown)[],
  view: undefined as unknown,
  invoke: (_method: string, _args: object): Promise<unknown> => new Promise(() => undefined)
  }
  vi.stubGlobal('window', { ppd: { invoke: (method: string, args: object) => kept.invoke(method, args), onEvent: () => () => {} }, location: { search: '', hash: '#/outreach' }, addEventListener: () => undefined, removeEventListener: () => undefined })
  return kept
})
const wordsOf = (node: unknown): string => (typeof node === 'string' || typeof node === 'number' ? String(node) : Array.isArray(node) ? node.map(wordsOf).join('') : '')
/** A button is known by its words, a field by its label, as the owner knows them. */
function capture(type: unknown, props: Record<string, unknown> | null): void {
  if (!props) return
  if (type === 'form' && typeof props.onSubmit === 'function') shared.forms.push(props.onSubmit as (event: unknown) => unknown)
  if (type === 'button' && typeof props.onClick === 'function') {
    const words = wordsOf(props.children)
    shared.buttons.set(words, [...(shared.buttons.get(words) ?? []), { act: props.onClick as Press['act'], disabled: props.disabled === true }])
  }
  if (typeof type === 'function' && (type.name === 'Text' || type.name === 'Choice')) {
    const label = String(props.label)
    shared.fields.set(label, [...(shared.fields.get(label) ?? []), props.onChange as (value: string) => void])
  }
}
vi.mock('react', async (original) => {
  const real = await original<typeof React>()
  return {
    ...real,
    useState: (initial: unknown) => {
      const state = real.useState(initial)
      const site = (new Error().stack ?? '').split('\n').slice(2, 4).join('|'), nth = (shared.seen.get(site) ?? 0) + 1
      shared.seen.set(site, nth)
      const slot = `${site}#${nth}`, read = (): unknown => (shared.store.has(slot) ? shared.store.get(slot) : state[0])
      return [read(), (next: unknown) => shared.store.set(slot, typeof next === 'function' ? (next as (value: unknown) => unknown)(read()) : next)]
    }
  }
})
vi.mock('react/jsx-runtime', async (original) => {
  const real = await original<typeof JSXRuntime>()
  const wrap = (render: typeof real.jsx) => (type: Parameters<typeof real.jsx>[0], props: Record<string, unknown>, key?: React.Key) => { capture(type, props); return render(type, props, key) }
  return { ...real, jsx: wrap(real.jsx), jsxs: wrap(real.jsxs) }
})
vi.mock('react/jsx-dev-runtime', async (original) => {
  const real = await original<typeof JSXDevRuntime>()
  return { ...real, jsxDEV: (...args: Parameters<typeof real.jsxDEV>) => { capture(args[0], args[1] as Record<string, unknown>); return real.jsxDEV(...args) } }
})
vi.mock('../renderer/src/hooks', async (original) => ({ ...(await original<typeof Hooks>()), useQuery: (method: string) => ({ data: method === 'outreach.get' ? shared.view : undefined, error: null, loading: method !== 'outreach.get', reload: () => undefined }) }))
// Drawing on the server has no address bar; the hash is read as the screen reads it.
vi.mock('../renderer/src/use-hash', () => ({ useHash: () => window.location.hash }))
export { shared }

export const ME = 'me@studio.test'
export let t: TestCore, mail: FakeOutreachMail, clock: FakeClock, ref: { productId: string; campaignId: string }
/** Asks the core of the test about the campaign of the test; the caller names what the method answers. */
export const call = <T = CampaignView>(method: ApiMethod, args: object = {}): Promise<T> => t.core.router.call(method, { ...ref, ...args } as never) as Promise<T>
export const view = (): Promise<CampaignView> => call('outreach.get')
export async function run(method: ApiMethod, args: object = {}): Promise<CampaignView> {
  await call(method, args)
  for (let i = 0; i < 400; i += 1) { const v = await view(); if (!v.job) return v; await new Promise((r) => setTimeout(r, 1)) }
  throw new Error('still running')
}
/** Another core in place of the one every test starts with. */
export function setCore(next: TestCore): void { t = next }
/** Another campaign for `call` and the drawn screen. */
export function setRef(next: { productId: string; campaignId: string }): void { ref = next }

const VOID_TAG = /^(input|br|img|path|circle|rect|line|hr)$/i
const NAMES = ['Gmail', 'MX', 'SPF', 'DKIM', 'DMARC', 'USD']
const readable = (text: string): string => text.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim()
const isUntranslated = (words: string): boolean => /[A-Za-z]{2}/.test(words) && translateText(words, 'ru') === words
/** Dates are written by the language of the interface, not by a dictionary, and names stay as they are. */
const isDateOrName = (words: string): boolean => /^[A-Z][a-z]{2} \d{1,2}, \d{4}/.test(words) || NAMES.includes(words)
const keepsItsWords = (tag: string, attributes: string): boolean => tag === 'textarea' || attributes.includes('translate="no"')

/** The words the screen would leave in English: text outside of `translate="no"` the dictionaries do not know. */
export function english(html: string): string[] {
  const left: string[] = [], open: boolean[] = []
  for (const [, close, tag, attributes, text] of html.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi)) {
    if (text !== undefined) {
      const words = readable(text)
      if (!open.includes(true) && isUntranslated(words)) left.push(words)
    } else if (close) open.pop()
    else if (!VOID_TAG.test(tag!) && !attributes!.endsWith('/')) open.push(keepsItsWords(tag!, attributes!))
  }
  return left.filter((words) => !isDateOrName(words))
}

beforeEach(async () => {
  for (const map of [shared.seen, shared.store, shared.buttons, shared.fields]) map.clear()
  clock = new FakeClock(new Date('2026-12-24T17:58:00.000Z'))
  mail = new FakeOutreachMail(() => clock.now().toISOString())
  t = makeTestCore({ clock, outreachMail: mail, siteProbe: { open: async (url) => ({ status: 200, finalUrl: url, html: '<p>We build prototypes of selectors for agencies of every kind.</p>' }), records: async () => [] } })
  shared.invoke = async (method, args) => { try { return { ok: true, result: await t.core.router.call(method as ApiMethod, args as never) } } catch (e) { return { ok: false, error: { code: 'x', message: (e as Error).message } } } }
  ref = { productId: seedProduct(t.core, { name: 'FairBuild' }), campaignId: '' }
  const made: CampaignView = await call('outreach.create', { input: { title: 'Prototype', question: 'Will they?', decision: 'Go on?', criterion: { event: 'task_and_meeting', threshold: 1, windowDays: 14 } } })
  ref.campaignId = made.campaign.id
})

// What the requirements promise the owner to see and press (REQ-024 to REQ-037): the whole screen of a campaign is drawn, a press goes to the core, and the screen is drawn again.
export const POSTAL = '100 Example Street', HOUR = 3_600_000, DAY = 24 * HOUR
export const save = (kind: string, companyId: string | null, input: object, id: string | null = null): Promise<CampaignView> => call('outreach.record.save', { kind, id, companyId, input })

export const plain = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ')

/** Goes to a tab of the campaign (or to the card of a company) and draws it. */
export async function go(place: OutreachTab | 'import', company = ''): Promise<string> {
  window.location.hash = `#/outreach/${ref.campaignId}/${place}${company ? `?company=${company}` : ''}`
  shared.store.clear()
  return screen()
}
async function screen(): Promise<string> {
  shared.view = await view()
  for (const map of [shared.seen, shared.buttons, shared.fields]) map.clear()
  shared.forms.length = 0
  const html = renderToStaticMarkup(createElement(Workspace, { ...ref, route: parseOutreachHash(window.location.hash) }))
  expect(english(html)).toEqual([])
  return html
}
/** Presses the button with these words as the owner would, and draws what follows. */
export async function press(words: string, index = 0): Promise<string> {
  const button = shared.buttons.get(words)?.[index]
  expect(button, `no button "${words}" among ${[...shared.buttons.keys()].join(' | ')}`).toBeDefined()
  expect(button!.disabled, `"${words}" is disabled`).toBe(false)
  await button!.act({ preventDefault: () => undefined, stopPropagation: () => undefined })
  for (let i = 0; i < 8; i += 1) await new Promise((r) => setTimeout(r, 1))
  return screen()
}
export async function type(label: string, value: string, index = 0): Promise<string> {
  const field = shared.fields.get(label)?.[index]
  expect(field, `no field "${label}" among ${[...shared.fields.keys()].join(' | ')}`).toBeDefined()
  field!(value)
  return screen()
}
export async function submit(): Promise<string> {
  expect(shared.forms.length).toBeGreaterThan(0)
  await shared.forms[0]!({ preventDefault: () => undefined })
  for (let i = 0; i < 8; i += 1) await new Promise((r) => setTimeout(r, 1))
  return screen()
}

const connect = (): Promise<unknown> => call('outreach.mailbox.connect', { input: { expected: ME, account: ME, password: 'abcd efgh ijkl mnop', alias: false } })
export async function linked(names = ['alpha', 'bravo', 'charlie'], more: object = {}): Promise<{ letters: FakeMessage[] }> {
  const letters = names.map((n) => mail.put('sent', { from: ME, to: [`person@${n}.test`], subject: `To ${n}`, at: '2026-12-24T17:32:00.000Z', text: 'Hello', ...more }))
  await connect()
  const found: SentCandidate[] = await call('outreach.sent.find', { input: { from: '2026-12-24', to: '2026-12-24', domains: names.map((n) => `${n}.test`), words: '' } })
  await call('outreach.sent.link', { choices: found.map((f) => ({ key: f.key, companyId: null, companyName: f.to.split('@')[1]!.split('.')[0], group: 'first', offerVersion: null })) })
  return { letters }
}
export const idOf = async (name: string): Promise<string> => (await view()).companies.find((c) => c.name.toLowerCase().startsWith(name))!.id
export async function letter(): Promise<string> {
  await connect()
  await call('outreach.offer', { input: { promise: 'One function works', action: 'Name the meeting', test: 'One function, free', excludes: 'No access to code' } })
  await call('outreach.brand', { input: { signature: 'Boris B.', sender: ME, site: 'https://studio.test', postal: POSTAL, materials: [{ name: 'Mill', kind: 'working', url: 'https://studio.test/mill', note: '' }] } })
  await call('outreach.site')
  let v: CampaignView = await call('outreach.company.save', { id: null, input: { name: 'Alpha', domain: 'alpha.test', signal: 'The selector they built', signalUrl: 'https://alpha.test/work', why: 'They pitch often', feature: 'Change two values' } })
  const id = v.companies[0]!.id
  v = await call('outreach.contact.save', { companyId: id, input: { name: 'Ann Bee', role: 'Owner', email: 'ann@alpha.test', kind: 'personal', source: 'https://alpha.test/team' } })
  await call('outreach.contact', { companyId: id, contactId: v.companies[0]!.contactId, action: 'confirm' })
  const text = (hello: string): string => `${hello}\n\nI looked at the selector they built, see https://studio.test/mill for ours.\n\nWhich meeting comes next?`
  t.engine.on('outreach.letters', () => JSON.stringify({ subject: 'A prototype', body: text('Hello Ann,'), facts: [], reasons: { useful: 'KEEPNOTE', now: 'n', never: 'v', ask: 'a' } }))
  t.engine.on('outreach.tone', () => JSON.stringify({ subject: 'A prototype', body: text('Dear Ann,'), statements: [] }))
  await run('outreach.letters.write', { companyIds: [id] })
  await call('outreach.mailbox.drafts', { enabled: true })
  return id
}
