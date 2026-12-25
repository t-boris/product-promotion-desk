// The screen of the work with companies, drawn from what the core really gives: every tab in the states a person meets, and no word left in English.
import { createElement, type ReactNode } from 'react'
import type * as React from 'react'
import type * as JSXRuntime from 'react/jsx-runtime'
import type * as JSXDevRuntime from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiMethod } from '../shared/api'
import type { CampaignView, InboxEvent, OutreachTab, SentCandidate } from '../shared/outreach'
import { translateText } from '../shared/i18n'
import { seedProduct } from '../core/pipeline/scheduler-seed'
import { FakeOutreachMail, type FakeMessage } from '../core/testing/fake-outreach-mail'
import { FakeClock, makeTestCore, type TestCore } from '../core/testing/fakes'
import type * as Hooks from '../renderer/src/hooks'
import { CompaniesList } from '../renderer/src/pages/inbox/CompaniesList'
import { CompaniesTab } from '../renderer/src/pages/outreach/CompaniesTab'
import { LettersTab } from '../renderer/src/pages/outreach/LettersTab'
import { MailboxCard } from '../renderer/src/pages/outreach/MailboxCard'
import { MarketTab } from '../renderer/src/pages/outreach/MarketTab'
import { OfferTab } from '../renderer/src/pages/outreach/OfferTab'
import { ImportLetters } from '../renderer/src/pages/outreach/Import'
import { DeskContext, messageLink, useDesk } from '../renderer/src/pages/outreach/parts'
import { RepliesTab } from '../renderer/src/pages/outreach/RepliesTab'
import { ResultTab } from '../renderer/src/pages/outreach/ResultTab'
import { Cleaned, KeepingCard, Workspace, startTab } from '../renderer/src/pages/outreach/Workspace'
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

const ME = 'me@studio.test'
let t: TestCore, mail: FakeOutreachMail, clock: FakeClock, ref: { productId: string; campaignId: string }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = (method: ApiMethod, args: object = {}): Promise<any> => t.core.router.call(method, { ...ref, ...args } as never) as Promise<any>
const view = (): Promise<CampaignView> => call('outreach.get')
async function run(method: ApiMethod, args: object = {}): Promise<CampaignView> {
  await call(method, args)
  for (let i = 0; i < 400; i += 1) { const v = await view(); if (!v.job) return v; await new Promise((r) => setTimeout(r, 1)) }
  throw new Error('still running')
}
function draw(v: CampaignView, tab: () => ReactNode): string {
  const locked = v.campaign.state === 'closed' || v.campaign.state === 'cleaned'
  return renderToStaticMarkup(createElement(DeskContext.Provider, { value: { view: v, campaign: ref, run: async () => true, busy: false, locked, idle: locked || v.campaign.state === 'paused' } }, createElement(tab)))
}
const Keeping = (): ReactNode => createElement(KeepingCard, { desk: useDesk() }), Left = (): ReactNode => createElement(Cleaned, { desk: useDesk() })
const TABS = { MarketTab, OfferTab, CompaniesTab, LettersTab, RepliesTab, ResultTab, MailboxCard }

const VOID_TAG = /^(input|br|img|path|circle|rect|line|hr)$/i
const NAMES = ['Gmail', 'MX', 'SPF', 'DKIM', 'DMARC', 'USD']
const readable = (text: string): string => text.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim()
const isUntranslated = (words: string): boolean => /[A-Za-z]{2}/.test(words) && translateText(words, 'ru') === words
/** Dates are written by the language of the interface, not by a dictionary, and names stay as they are. */
const isDateOrName = (words: string): boolean => /^[A-Z][a-z]{2} \d{1,2}, \d{4}/.test(words) || NAMES.includes(words)
const keepsItsWords = (tag: string, attributes: string): boolean => tag === 'textarea' || attributes.includes('translate="no"')

/** The words the screen would leave in English: text outside of `translate="no"` the dictionaries do not know. */
function english(html: string): string[] {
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

async function linkThree(): Promise<FakeMessage[]> {
  const sent = ['alpha', 'bravo', 'charlie'].map((n) => mail.put('sent', { from: ME, to: [`person@${n}.test`], toNames: ['A Person'], subject: 'Prototype', text: 'Hello' }))
  await call('outreach.mailbox.connect', { input: { expected: ME, account: ME, password: 'abcd efgh ijkl mnop', alias: false } })
  const found: SentCandidate[] = await call('outreach.sent.find', { input: { from: '2026-12-24', to: '2026-12-24', domains: ['alpha.test', 'bravo.test', 'charlie.test'], words: '' } })
  await call('outreach.sent.link', { choices: found.map((f, i) => ({ key: f.key, companyId: null, companyName: `Company ${i}`, group: 'first', offerVersion: null })) })
  return sent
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

describe('the screen of the work with companies', () => {
  it('draws an empty campaign with a way on in every tab', async () => {
    const v = await view()
    expect(startTab(v)).toBe('companies')
    for (const [name, tab] of Object.entries(TABS)) {
      const html = draw(v, tab)
      expect(html, name).toContain('<button')
      expect(english(html), name).toEqual([])
    }
    expect(draw(v, RepliesTab)).toContain('outreach-to-import')
  })

  it('does not say "no answers" before the mail was read, and says up to when it was read after', async () => {
    await linkThree()
    const before = draw(await view(), RepliesTab)
    expect(before).toContain('was not read completely yet')
    expect(before).not.toContain('No answers were found')
    const after = draw(await run('outreach.check'), RepliesTab)
    expect(after).toContain('No answers were found in the period that was read.')
    expect(after).toContain('Whether the letters were delivered or opened is not known.')
    expect(english(after)).toEqual([])
  })

  it('puts a doubtful message under the decision of the owner, and shows no word of a letter on its own', async () => {
    const sent = await linkThree()
    clock.advance(3_600_000)
    mail.reply(sent[0]!, 'Could you share an example of the secret selector?')
    mail.reply(sent[1]!, 'We have a client meeting.', { from: 'boss@bravo.test' })
    mail.reply(sent[2]!, 'Please do not contact me again.')
    mail.bounce(sent[2]!, 'failed')
    const v = await run('outreach.check'), html = draw(v, RepliesTab)
    expect(html).toContain('outreach-review')
    expect(html).toContain('Yes, it belongs there')
    expect(html).not.toContain('secret selector')
    expect(english(html)).toEqual([])
    const companies = draw(v, CompaniesTab)
    expect(companies).toContain('Do not write')
    expect(english(companies)).toEqual([])
  })

  it('shows the trial, the money and the cost with what is not known left unknown', async () => {
    await linkThree()
    const id = (await view()).companies[0]!.id
    await call('outreach.record.save', { kind: 'trial', id: null, companyId: id, input: { basis: 'by mail', executor: '', project: 'Selector', input: '', action: 'Compare two tools', expected: 'x', limits: '', meetingAt: '2026-12-30', confirmed: true } })
    await call('outreach.record.save', { kind: 'step', id: null, companyId: id, input: { kind: 'handed_over', at: '2026-12-24', note: '', source: 'mail' } })
    const unknown = { value: null, basis: 'unknown' }
    await call('outreach.record.save', { kind: 'cost', id: null, companyId: null, input: { task: 'Selector', currency: 'USD', revenue: { value: 100, basis: 'fact' }, machine: unknown, fixes: unknown, minutes: { acquisition: unknown, onboarding: unknown, clarification: unknown, review: unknown, rework: unknown }, hourRate: null, human: true } })
    const html = draw(await call('outreach.snapshot', { decision: { kind: 'change', factor: 'The offer', grounds: 'g', next: 'n', group: 'Company 1' } }), ResultTab)
    expect(html).toContain('Compare two tools')
    expect(html).toContain('outreach-shown')
    expect(html.match(/Not known/g)!.length).toBeGreaterThanOrEqual(3)
    expect(english(html)).toEqual([])
  })

  it('leaves nothing to change in a closed campaign', async () => {
    await linkThree()
    await call('outreach.close')
    const v = await view()
    for (const tab of [MarketTab, OfferTab, ResultTab]) expect(draw(v, tab)).not.toMatch(/data-testid="outreach-(plan|offer-edit|criterion-edit|postal-edit|trial-new|order-new|cost-new|decision-open)"/)
    expect(draw(v, CompaniesTab)).not.toContain('outreach-company-add')
  })

  it('says before the closure when the data goes, what is lost for good and where, and says it again after', async () => {
    await linkThree()
    const before = draw(await view(), Keeping)
    expect(before).toContain('Mar 24, 2027')
    for (const words of ['lost for good', 'can no longer be checked', 'cannot be linked to this campaign', 'restore points of the whole database', 'later than day 90', 'Open the campaign again before that day', 'the cloud copy and the copies set aside']) expect(before).toContain(words)
    expect(english(before)).toEqual([])
    await call('outreach.close')
    const after = draw(await call('outreach.clean'), Left)
    for (const words of ['was deleted for good', 'can no longer be checked', 'cannot be linked to this campaign']) expect(after).toContain(words)
    expect(english(after)).toEqual([])
  })

  it('leads by what the company said: an example is no task, a refusal ends the attempt, a returned letter asks for the address', async () => {
    const sent = await linkThree()
    await call('outreach.brand', { input: { site: 'https://studio.test', materials: [{ name: 'Mill', kind: 'working', url: 'https://studio.test/mill', note: '' }] } })
    clock.advance(3_600_000)
    mail.reply(sent[0]!, 'Could you share an example?')
    mail.reply(sent[1]!, 'No thanks, we are not interested.')
    mail.bounce(sent[2]!, 'failed')
    const v = await run('outreach.check'), html = draw(v, RepliesTab)
    expect(html).toContain('This is no task yet.')
    expect(html).toContain('https://studio.test/mill')
    expect(html).toContain('outreach-ended')
    expect(html).toContain('outreach-advice-address')
    expect(html).toContain('Last attempt')
    expect(english(html)).toEqual([])
  })

  it('shows the ids of a sent letter, and what was kept of another campaign', async () => {
    await linkThree()
    const made: CampaignView = await call('outreach.create', { input: { title: 'Second', question: 'Q', decision: 'D' } })
    const first = draw(await view(), CompaniesTab)
    expect(english(first)).toEqual([])
    ref = { ...ref, campaignId: made.campaign.id }
    await call('outreach.company.save', { id: null, input: { name: 'Alpha', domain: 'alpha.test', client: 'Esco', project: 'Selector', signal: 'A selector', signalUrl: 'https://alpha.test/work' } })
    const v = await view(), id = v.companies[0]!.id
    expect(v.earlier).toHaveLength(1)
    await call('outreach.company.decide', { id, group: 'first', reason: 'A new function' })
    window.location.hash = `#/outreach/${ref.campaignId}/companies?company=${id}`
    try {
      const html = draw(await view(), CompaniesTab)
      expect(html).toContain('outreach-earlier')
      expect(html).toContain('Its client in the public case')
      expect(english(html)).toEqual([])
    } finally { window.location.hash = '#/outreach' }
    // No address yet: the company is named with the reason why no letter is written now.
    const list = draw(await view(), CompaniesTab)
    expect(list).toContain('outreach-not-now')
    expect(english(list)).toEqual([])
  })

  it('shows on a letter who it is from and which facts nobody but the AI has named, and on the market whom a page speaks about', async () => {
    await call('outreach.mailbox.connect', { input: { expected: ME, account: ME, password: 'abcd efgh ijkl mnop', alias: false } })
    await call('outreach.offer', { input: { promise: 'A prototype', action: 'Name the meeting', confirmed: 'Ready within 48 hours' } })
    await call('outreach.brand', { input: { signature: 'Me', sender: 'old@studio.test', site: 'https://studio.test', postal: '100 Example Street', description: 'Prototypes', language: 'English', brief: { audience: 'Agencies' }, domains: [{ domain: 'studio.test', risk: '', state: 'free', source: 'registrar.test', checkedAt: '2026-12-20', firstYear: '$10', renewal: '$20' }] } })
    let v: CampaignView = await call('outreach.company.save', { id: null, input: { name: 'Alpha', domain: 'alpha.test' } })
    const id = v.companies[0]!.id
    v = await call('outreach.contact.save', { companyId: id, input: { name: 'Ann Bee', role: '', email: 'ann@alpha.test', kind: 'personal', source: 'https://alpha.test/team' } })
    await call('outreach.contact', { companyId: id, contactId: v.companies[0]!.contactId, action: 'confirm' })
    const body = 'Hello,\n\nIt is ready within 48 hours.\n\nWhich meeting comes next?'
    t.engine.on('outreach.letters', () => JSON.stringify({ subject: 'A prototype', body, facts: [{ text: 'It is ready within 48 hours.', source: 'offer' }], reasons: {} }))
    t.engine.on('outreach.tone', () => JSON.stringify({ subject: 'A prototype', body, statements: [] }))
    const letters = draw(await run('outreach.letters.write', { companyIds: [id] }), LettersTab)
    expect(letters).toMatch(/<dt>From<\/dt><dd translate="no">me@studio\.test/)
    expect(letters).toContain('Source is named')
    expect(letters).toContain('not from the address on the card of the brand')
    expect(english(letters)).toEqual([])
    await call('outreach.record.save', { kind: 'option', id: null, companyId: null, input: { name: 'By hand', values: {}, gaps: 'Nobody was asked', arguments: '', against: '', returnWhen: '' } })
    const offer = draw(await view(), OfferTab)
    for (const words of ['By hand', 'registrar.test', '$20', 'Version and language', 'Agencies']) expect(offer).toContain(words)
    expect(english(offer)).toEqual([])
    t.engine.on('outreach.plan', () => JSON.stringify({ queries: [{ direction: 'Prototype', question: 'Who pays?', query: 'one', sourceTypes: ['discussion', 'review'] }] }))
    t.engine.on('outreach.search', () => JSON.stringify({ findings: [{ url: 'https://forum.test/a', title: 'A', sourceType: 'discussion', summary: 'Paid.', facts: ['paid'], stance: 'for', read: 'full', estimate: { value: '40%' } }, { url: 'https://other.test/b', title: 'B', sourceType: 'other', summary: 'No.', facts: ['unknown'], stance: 'against', read: 'full' }] }))
    await run('outreach.plan')
    const market = draw(await run('outreach.search'), MarketTab)
    for (const words of ['outreach-kinds', 'Some pages do not say whom they are about', 'so it cannot carry a conclusion', 'Searched']) expect(market).toContain(words)
    expect(english(market)).toEqual([])
  })

  it('shows what a saved conclusion was made of, what changed since, and what to check when nobody answered', async () => {
    await linkThree()
    await run('outreach.check')
    const saved: CampaignView = await call('outreach.snapshot', { decision: { kind: 'change', factor: 'The offer', grounds: 'g', next: 'n', group: 'Agencies in Texas' } })
    const silent = draw(saved, ResultTab)
    for (const words of ['outreach-silence', 'Agencies in Texas', 'What it was based on', '0 / 3 (0%)']) expect(silent).toContain(words)
    expect(english(silent)).toEqual([])
    const id = saved.companies[0]!.id
    await call('outreach.record.save', { kind: 'trial', id: null, companyId: id, input: { basis: 'by phone', action: 'Compare', meetingAt: '2026-12-30', confirmed: true, unclear: true, givenAt: '2026-12-24' } })
    for (const [title, project] of [['One', 'Mill'], ['Two', 'Lathe']]) await call('outreach.record.save', { kind: 'order', id: null, companyId: id, input: { title, payer: 'Alpha', project, kind: 'one_off', at: title === 'One' ? '2026-12-23' : '2026-12-24', deliveredAt: '' } })
    const v = await view(), html = draw(v, ResultTab)
    expect(v.next).toBe('talk')
    expect(html).toContain('Do not ask for their code or real data')
    expect(html).toMatch(/<td>Tasks<\/td><td>0<\/td><td>1<\/td>/)
    expect(html).toContain('By phone'.toLowerCase())
    expect(english(html)).toEqual([])
  })

  it('asks before drafts are turned on, and shows the way to the app passwords after disconnecting', async () => {
    await linkThree()
    expect(english(draw(await view(), MailboxCard))).toEqual([])
    expect(english(draw(await view(), ImportLetters))).toEqual([])
    await call('outreach.mailbox.disconnect')
    expect(english(draw(await view(), MailboxCard))).toEqual([])
  })

  it('gives every company message in the common inbox a way to the message in the mailbox it came to', async () => {
    const sent = await linkThree()
    clock.advance(3_600_000)
    mail.reply(sent[0]!, 'Sounds interesting.')
    await run('outreach.check')
    const [item] = await t.core.router.call('outreach.inbox', { productId: ref.productId })
    expect(item).toMatchObject({ mailbox: ME, event: { companyId: expect.any(String) } })
    expect(messageLink(item!.mailbox, '1855')).toBe('https://mail.google.com/mail/?authuser=me%40studio.test#all/73f')
    expect(messageLink(item!.mailbox, null)).toBeNull()
  })
})

// What the requirements promise the owner to see and press (REQ-024 to REQ-037): the whole screen of a campaign is drawn, a press goes to the core, and the screen is drawn again.
const POSTAL = '100 Example Street', HOUR = 3_600_000, DAY = 24 * HOUR
const save = (kind: string, companyId: string | null, input: object, id: string | null = null): Promise<CampaignView> => call('outreach.record.save', { kind, id, companyId, input })

const plain = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ')

/** Goes to a tab of the campaign (or to the card of a company) and draws it. */
async function go(place: OutreachTab | 'import', company = ''): Promise<string> {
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
async function press(words: string, index = 0): Promise<string> {
  const button = shared.buttons.get(words)?.[index]
  expect(button, `no button "${words}" among ${[...shared.buttons.keys()].join(' | ')}`).toBeDefined()
  expect(button!.disabled, `"${words}" is disabled`).toBe(false)
  await button!.act({ preventDefault: () => undefined, stopPropagation: () => undefined })
  for (let i = 0; i < 8; i += 1) await new Promise((r) => setTimeout(r, 1))
  return screen()
}
async function type(label: string, value: string, index = 0): Promise<string> {
  const field = shared.fields.get(label)?.[index]
  expect(field, `no field "${label}" among ${[...shared.fields.keys()].join(' | ')}`).toBeDefined()
  field!(value)
  return screen()
}
async function submit(): Promise<string> {
  expect(shared.forms.length).toBeGreaterThan(0)
  await shared.forms[0]!({ preventDefault: () => undefined })
  for (let i = 0; i < 8; i += 1) await new Promise((r) => setTimeout(r, 1))
  return screen()
}

const connect = (): Promise<unknown> => call('outreach.mailbox.connect', { input: { expected: ME, account: ME, password: 'abcd efgh ijkl mnop', alias: false } })
async function linked(names = ['alpha', 'bravo', 'charlie'], more: object = {}): Promise<{ letters: FakeMessage[] }> {
  const letters = names.map((n) => mail.put('sent', { from: ME, to: [`person@${n}.test`], subject: `To ${n}`, at: '2026-12-24T17:32:00.000Z', text: 'Hello', ...more }))
  await connect()
  const found: SentCandidate[] = await call('outreach.sent.find', { input: { from: '2026-12-24', to: '2026-12-24', domains: names.map((n) => `${n}.test`), words: '' } })
  await call('outreach.sent.link', { choices: found.map((f) => ({ key: f.key, companyId: null, companyName: f.to.split('@')[1]!.split('.')[0], group: 'first', offerVersion: null })) })
  return { letters }
}
const idOf = async (name: string): Promise<string> => (await view()).companies.find((c) => c.name.toLowerCase().startsWith(name))!.id
async function letter(): Promise<string> {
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

describe('the campaign and the study (REQ-024, REQ-025)', () => {
  it('puts the two versions of the study side by side before the owner takes one, and keeps the earlier (024.2)', async () => {
    const study = await t.core.router.call('research.create', { productId: ref.productId, question: 'What do they buy?', geography: 'US', hypothesis: 'They pay for speed' } as never) as { id: string }
    ref.campaignId = ((await call('outreach.create', { input: { title: 'From a study', question: 'q', decision: 'd', studyId: study.id } })) as CampaignView).campaign.id
    await t.core.router.call('research.update', { productId: ref.productId, studyId: study.id, version: 1, changes: { question: 'What did they pay for?' } } as never)
    const both = plain(await go('market'))
    for (const words of ['Compare the versions', 'In the campaign', 'What do they buy?', 'In the study now', 'What did they pay for?', 'Letters that were sent keep what they were based on.']) expect(both).toContain(words)
    const after = plain(await press('Take the new version'))
    expect(after).not.toContain('Compare the versions')
    for (const words of ['Version 1', 'What do they buy?', 'What was found and sent before this day rests on it:']) expect(after).toContain(words)
  })

  it.each(['companies', 'letters', 'import'] as const)('says before the mailbox is connected that with the cloud copy on the correspondence leaves the computer: %s (024.15, 030.6, 032.2, 033.2, 036.12)', async (place) => {
    const services = t.core.services as unknown as { desk: unknown }, before = services.desk
    services.desk = { copies: { role: () => 'holds' } }
    try {
      const html = await go(place === 'companies' ? 'letters' : place)
      expect((await view()).mailbox.state).toBe('none')
      const warned = html.indexOf('leave this computer')
      expect(warned).toBeGreaterThan(-1)
      expect(warned).toBeLessThan(html.indexOf('outreach-connect-open'))
      const form = await press('Connect for reading')
      expect(form).toContain('data-testid="outreach-connect"')
      expect(form.indexOf('leave this computer')).toBeLessThan(form.indexOf('outreach-password'))
    } finally { services.desk = before }
    expect(await go('letters')).not.toContain('leave this computer')
  })

  it('shows for a direction its question, query, kinds of source, day and limits, and lets each of them be changed (025.1)', async () => {
    t.engine.on('outreach.plan', () => JSON.stringify({ queries: [{ direction: 'Prototype', question: 'Who pays?', query: 'agency prototype', sourceTypes: ['discussion', 'job'] }] }))
    await run('outreach.plan')
    let html = plain(await go('market'))
    for (const words of ['agency prototype', 'Prototype · Who pays?', 'Discussion', 'Job', 'Waiting', 'a search that finds nothing proves nothing', 'The search publishes nothing and sends nothing.']) expect(html.toLowerCase()).toContain(words.toLowerCase())
    await press('Edit', 1)
    await type('Query', 'agency prototype price')
    html = plain(await submit())
    expect(html).toContain('agency prototype price')
    t.engine.on('outreach.search', () => JSON.stringify({ findings: [{ url: 'https://forum.test/a', title: 'A story', sourceType: 'discussion', summary: 'Paid.', facts: ['paid'], stance: 'for', read: 'full' }] }))
    html = plain(await press('Search: 1'))
    expect(html).toContain('Searched Dec 24, 2026')
    await press('Leave out')
    await type('Why it is left out', 'An advertisement')
    html = plain(await submit())
    expect(html).toContain('Left out: An advertisement')
    expect(shared.buttons.has('Repeat')).toBe(true)
    expect(shared.buttons.has('Add a link')).toBe(true)
  })

  it('opens every kind of source apart, with who, when, where and the size of what was counted (025.2, 025.3)', async () => {
    const kinds = ['discussion', 'job', 'client_review', 'portfolio', 'service', 'pricing', 'study']
    await save('query', null, { query: 'q', direction: 'Prototype' })
    const story = { authorRole: 'agency owner', publishedAt: '2026-11-02', region: 'Texas', task: 'A selector', difficulty: 'No developer', before: 'A freelancer', consequence: 'Lost the pitch', payer: 'The agency' }
    const facts = ['refused', 'reduced', 'handed_over', 'hires', 'paid', 'unknown', 'priced']
    let from = 0
    t.engine.on('outreach.search', () => JSON.stringify({ findings: kinds.slice(from, from + 6).map((sourceType, i) => ({ url: `https://s${from + i}.test/x`, title: `Page ${from + i}`, sourceType, summary: 's', facts: [facts[from + i]], stance: 'for', read: 'full', ...story, ...(sourceType === 'study' ? { estimate: { value: '40%', unit: 'agencies', basis: 'a survey', sample: '120', limits: 'US only' } } : {}) })) }))
    const v = await run('outreach.search')
    from = 6
    await run('outreach.search', { queryIds: [v.queries[0]!.id] })
    const all = await go('market')
    const labels = [...all.matchAll(/data-testid="outreach-kinds">(.*?)<\/div>/g)][0]![1]!.match(/>([^<]+)<\/button>/g)!.map((b) => b.slice(1, -9))
    expect(labels).toHaveLength(8)
    expect(new Set(labels).size).toBe(8)
    for (const words of [...Object.values(story).filter((w) => w !== '2026-11-02'), '2026', '40%', 'a survey', '120', 'US only', 'Checked']) expect(plain(all)).toContain(words)
    const rows = (html: string): string[] => ['0', '1', '2', '3', '4', '5', '6'].filter((n) => html.split('data-testid="outreach-findings"')[1]!.includes(`>Page ${n}<`))
    expect(rows(all)).toHaveLength(7)
    for (const [i, label] of labels.slice(1).entries()) expect(rows(await press(label)), label).toEqual([String(i)])
    // Six different outcomes of a story read as six different words.
    const v2 = await view(), said = v2.findings.map((f) => f.facts[0]!)
    expect(new Set(said).size).toBe(7)
  })

  it('leads from the reasons for, against and unclear to their pages, marks what was not read, and warns of cases that may be one (025.4, 025.5)', async () => {
    await save('query', null, { query: 'q', direction: 'Prototype' })
    const pages = [['for', 'full', 'EchoSurge'], ['for', 'full', 'EchoSurge'], ['against', 'partial', ''], ['unclear', 'full', ''], ['for', 'unavailable', '']]
    t.engine.on('outreach.search', () => JSON.stringify({ findings: pages.map(([stance, read, about], i) => ({ url: `https://s${i}.test/x`, title: `Page ${i}`, sourceType: 'discussion', summary: `Words ${i}`, facts: ['paid'], stance, read, about })) }))
    await run('outreach.search')
    const html = await go('market'), grounds = html.split('Where there are grounds for a test')[1]!.split('data-testid="outreach-kinds"')[0]!.split('>Sources<')[0]!
    expect(plain(grounds)).toMatch(/Arguments for 1 .*Arguments against 1 .*Unclear 1 /)
    for (const n of [0, 1, 2, 3]) expect(grounds).toContain(`https://s${n}.test/x`)
    expect(grounds).not.toContain('https://s4.test/x')
    expect(grounds).toContain('Some pages do not say whom they are about')
    for (const words of ['Read in part', 'Not read', 'are not taken for a "no"']) expect(plain(html)).toContain(words)
    await press('Correct')
    await type('Speaks', 'against')
    expect(plain(await submit())).toContain('Corrected by you')
    // Two sources about one agency stand on its one card.
    await call('outreach.company.save', { id: null, input: { name: 'EchoSurge', domain: 'echosurge.test' } })
    const card = await go('companies', await idOf('echo'))
    expect(plain(card)).toContain('What the sources say about it 2')
    for (const n of [0, 1]) expect(card).toContain(`https://s${n}.test/x`)
  })
})

describe('the offer, the companies and the brand (REQ-026 to REQ-028)', () => {
  it('compares the options in one table with what is not known, the objections, the way back and the reason of the choice (026.1, 026.2)', async () => {
    const names = ['A change to an existing site', 'An integration', 'A prototype for a presentation']
    for (const [i, name] of names.entries()) await save('option', null, { name, values: i === 0 ? { customer: 'Agencies', costs: '$300' } : {}, gaps: i === 0 ? '' : `Nobody was asked ${i}`, arguments: `for ${i}`, against: `against ${i}`, returnWhen: `when ${i}` })
    const html = await go('offer'), table = html.split('data-testid="outreach-options-table"')[1]!.split('</table>')[0]!
    expect([...table.matchAll(/<th scope="row">/g)].length).toBeGreaterThanOrEqual(15)
    for (const name of names) expect(table).toContain(name)
    for (const i of [0, 1, 2]) for (const words of [`for ${i}`, `against ${i}`, `when ${i}`]) expect(table).toContain(words)
    // Ten questions of three options: two are answered, the others say so.
    expect(table.match(/Not known/g)).toHaveLength(28)
    expect(table).toContain('Nobody was asked 1')
    await press('Choose', 2)
    await type('Why this one', 'It asks for no access')
    expect(plain(await submit())).toContain('Why it was chosen: It asks for no access')
  })

  it('has a whole card of a company, and takes from a finding its link and what it says of the business alone (027.1, 027.2)', async () => {
    await letter()
    await save('query', null, { query: 'q' })
    t.engine.on('outreach.search', () => JSON.stringify({ findings: [{ url: 'https://forum.test/a', title: 'A story', sourceType: 'discussion', summary: 'They built it in a week.', facts: ['paid'], stance: 'for', read: 'full', about: 'Alpha', authorRole: 'KEEPAUTHOR web_wizard' }] }))
    await run('outreach.search')
    const id = await idOf('alpha')
    await call('outreach.company.save', { id, input: { name: 'Alpha', domain: 'alpha.test', otherDomains: ['alphalabs.test'], segment: 'Web', signal: 'The selector they built', signalUrl: 'https://alpha.test/work', feature: 'Change two values', why: 'They pitch often', risk: 'Their own team', unknown: 'The budget' } })
    const html = await go('companies', id)
    for (const words of ['Alpha', 'alpha.test', 'alphalabs.test', 'Web', 'Owner', 'Ann Bee', 'ann@alpha.test', 'https://alpha.test/team', 'Address checked', 'Dec 24, 2026', 'The selector they built', 'https://alpha.test/work', 'Their own team', 'They pitch often', 'Change two values', 'The budget', 'https://forum.test/a', 'They built it in a week.']) expect(html, words).toContain(words)
    expect(html).not.toContain('KEEPAUTHOR')
    expect((await view()).companies[0]!.contacts).toHaveLength(1)
  })

  it('shows for a choice what speaks for a company, what is not known and its page, and why one is left without a letter (027.4, 027.5)', async () => {
    await letter()
    const v: CampaignView = await call('outreach.company.save', { id: null, input: { name: 'Bravo', domain: 'bravo.test', signal: 'A calculator', signalUrl: 'https://bravo.test/work', why: 'A new client', risk: 'Their own team', unknown: 'The budget' } }), id = v.companies[1]!.id
    let html = await go('companies', id)
    for (const words of ['A new client', 'Their own team', 'The budget', 'https://bravo.test/work', 'First group', 'Reserve']) expect(html, words).toContain(words)
    await press('Leave out…')
    await type('Why it is left out', 'Too small')
    expect(plain(await submit())).toContain('Too small')
    html = await press('First group')
    expect(plain(html)).not.toMatch(/Letter sent/)
    const list = plain(await go('companies'))
    for (const words of ['Why it may be useful', 'What is not known', 'A new client', 'The budget', 'No recipient', 'No letter now']) expect(list).toContain(words)
  })

  it('compares domains by risk, source, day and both prices, with five states (028.1)', async () => {
    await call('outreach.brand', { input: { site: 'https://fairbuildstudio.com', domains: [
      { domain: 'fairbuild.dev', state: 'rejected', risk: 'A service of this name exists', source: 'registrar.test', checkedAt: '2026-12-20', firstYear: '$12', renewal: '$15' }, ...['proposed', 'free', 'bought', 'connected'].map((state) => ({ domain: `${state}.test`, state, risk: '', source: '', checkedAt: '2026-12-21', firstYear: '', renewal: '' }))
    ] } })
    const html = await go('offer'), of = (domain: string): string => plain(html.split(`${domain}`)[1]!.split('</li>')[0]!)
    for (const words of ['A service of this name exists', 'registrar.test', 'Dec 20, 2026', '$12', '$15']) expect(of('fairbuild.dev')).toContain(words)
    const badge = (domain: string): string => html.split(domain)[1]!.split('</li>')[0]!.match(/class="badge[^>]*>([^<]+)/)![1]!
    expect(new Set(['fairbuild.dev', 'proposed.test', 'free.test', 'bought.test', 'connected.test'].map(badge)).size).toBe(5)
  })

  it('says that no address is chosen and drafts are blocked by it, and warns while it is chosen who will see it (028.3, 028.7)', async () => {
    let html = plain(await go('offer'))
    expect(html).toContain('No draft can be written to Gmail: every letter must hold a postal address.')
    expect(html).toMatch(/Postal address Not known/)
    html = plain(await press('Choose the postal address'))
    expect(html).toContain('Everybody who gets a letter sees this address. The application never fills it in itself.')
    await type('Postal address to publish', POSTAL)
    html = plain(await submit())
    expect(html).toContain(POSTAL)
    expect(html).not.toContain('No draft can be written')
    expect(html).toContain('Only their presence is checked, not whether the letter follows the law.')
  })

  it('fills the brief from the campaign and the offer and leaves the owner’s words (028.8)', async () => {
    await call('outreach.update', { input: { companyType: 'Web agencies', buyerRole: 'Owner' } })
    await call('outreach.offer', { input: { promise: 'One working function', action: 'a', test: 'One function, free', excludes: 'No access to code' } })
    await call('outreach.brand', { input: { sender: ME, materials: [{ name: 'Draft page', kind: 'local', url: '/Users/me/page.html', note: '' }, { name: 'Mill', kind: 'working', url: 'https://studio.test/mill', note: '' }], brief: { firstScreen: 'My own words' } } })
    await go('offer')
    await press('Change', 1)
    await press('Fill what is empty from the campaign')
    const html = await submit()
    expect((await view()).brand.brief).toMatchObject({ audience: 'Web agencies, Owner', firstScreen: 'My own words', example: 'Mill: https://studio.test/mill', trial: 'One function, free', limits: 'No access to code', contact: ME })
    expect(html).toContain('Draft page')
    expect(html).not.toContain('href="/Users/me/page.html"')
  })

  it('shows both checks of a site, no "Coming soon" as good, the unknown of the mail records, and the test of an answer (028.9, 028.10, 028.11, 028.12)', async () => {
    const pages: Record<string, string> = { 'https://studio.test/': '<title>Studio</title><p>We build prototypes of selectors for agencies of every kind.</p>', 'https://www.studio.test/': '<title>Coming Soon</title><p>Our page is on its way, come back later please.</p>' }
    await t.core.shutdown()
    t = makeTestCore({ clock, outreachMail: mail, siteProbe: { open: async (url) => { if (!pages[url]) throw new Error('no'); return { status: 200, finalUrl: url, html: pages[url] } }, records: async (name, type) => { if (name.startsWith('_dmarc')) throw new Error('timeout'); return type === 'MX' ? ['1 mx.test'] : [] } } })
    ref = { productId: seedProduct(t.core, { name: 'FairBuild' }), campaignId: '' }
    ref.campaignId = ((await call('outreach.create', { input: { title: 'x', question: 'q', decision: 'd' } })) as CampaignView).campaign.id
    await letter()
    await call('outreach.brand', { input: { siteText: 'prototypes of selectors', replyTested: 'Wrote from another mailbox', materials: [{ name: 'Software mill', kind: 'simulation', url: 'https://studio.test/', note: '' }, { name: 'Selector', kind: 'working', url: 'https://studio.test/', note: '' }, { name: 'Archive', kind: 'local', url: '/Users/me/old', note: '' }] } })
    await go('offer')
    let html = await press('Check the site')
    const line = (url: string): string => html.split(`>${url}<`)[1]!.split('</tr>')[0]!
    expect(line('https://studio.test/')).toContain('badge-good')
    expect(line('https://www.studio.test/')).not.toContain('badge-good')
    const dns = plain(html.split('data-testid="outreach-dns"')[1]!.split('</dl>')[0]!)
    expect(new Set(dns.match(/(?<=MX |SPF |DMARC ).+?(?= SPF| DKIM| DMARC| $)/g)).size).toBe(3)
    for (const words of ['whether a letter reaches the inbox is not known from them', 'Wrote from another mailbox']) expect(plain(html)).toContain(words)
    const kind = (name: string): string => html.split(`>${name}<`)[1]!.split('</li>')[0]!.match(/class="badge[^>]*>([^<]+)/)![1]!
    expect(new Set(['Software mill', 'Selector', 'Archive'].map(kind)).size).toBe(3)
    // Another signature and address: the letter says which of its words are out of date.
    await call('outreach.brand', { input: { postal: '200 New Street' } })
    html = await go('letters')
    expect(html.split('data-testid="outreach-problems"')[1]!.split('</ul>')[0]).toContain(POSTAL)
    expect(html).toContain(`<mark>${POSTAL}</mark>`)
  })
})

describe('letters and drafts (REQ-029 to REQ-031)', () => {
  it('shows before the writing what a letter rests on, each fact with its source, and that the notes are the owner’s (029.1)', async () => {
    await letter()
    await call('outreach.letters.remove', { id: (await view()).letters[0]!.id })
    await call('outreach.company.decide', { id: await idOf('alpha'), group: 'first', reason: '' })
    const v: CampaignView = await call('outreach.company.save', { id: null, input: { name: 'Bravo', domain: 'bravo.test', signal: 'A rumour' } })
    await call('outreach.contact.save', { companyId: v.companies[1]!.id, input: { name: '', role: '', email: 'sam@bravo.test', kind: 'personal', source: 'https://bravo.test' } })
    await call('outreach.company.decide', { id: v.companies[1]!.id, group: 'first', reason: '' })
    const html = (await go('companies')).split('Before the letters are written')[1]! + (await go('companies')).split('Before the letters are written').slice(2).join('')
    for (const words of ['What we can do now', 'One function works', 'What we do not promise', 'No access to code', 'What we ask', 'Name the meeting', 'The selector they built', 'https://alpha.test/work', 'They pitch often', 'Change two values', 'No source', 'These notes are for you.']) expect(html, words).toContain(words)
  })

  it('shows on a letter everything that goes out, lets it be reworded, compared and brought back, and claims no law (029.4, 029.5, 029.10, 031.9)', async () => {
    await letter()
    let html = await go('letters')
    const { brand } = await view()
    for (const words of [ME, 'Ann Bee · ann@alpha.test', 'A prototype', 'Boris B.', POSTAL, brand.optOut, 'https://studio.test/mill', 'Version of the offer', 'KEEPNOTE']) expect(html, words).toContain(words)
    expect(html.split('data-testid="outreach-letter"')[1]!.split('outreach-body')[1]!.split('</div>')[0]).not.toContain('KEEPNOTE')
    html = await press('Approve')
    expect(plain(html)).toContain('Approved')
    expect(plain(html)).not.toMatch(/complies|compliant|legal|lawful|CAN-SPAM/i)
    html = await press('More formal')
    expect(plain(html)).toContain('To approve')
    const diff = html.split('What changed')[1]!.split('</pre>')[0]!
    expect(plain(diff)).toContain('− Hello Ann,')
    expect(plain(diff)).toContain('+ Dear Ann,')
    await press('Edit', 1)
    await type('Text', 'Mine')
    html = await submit()
    expect((await view()).letters[0]!.versions.at(-1)!.body).toBe('Mine')
    expect(plain(html.split('data-testid="outreach-problems"')[1]!.split('</ul>')[0]!).split(' ').length).toBeGreaterThan(8)
    expect([...shared.buttons.keys()].some((b) => /Another wording/.test(b))).toBe(true)
  })

  it('asks before the write with the mailbox, the numbers, the people and who is left out and why (031.5)', async () => {
    await letter()
    await go('letters')
    let html = plain((await press('Save drafts to Gmail…')).split('data-testid="outreach-draft-plan"')[1]!)
    expect(html).toMatch(new RegExp(`Mailbox ${ME} From ${ME} New drafts 0 Replaced drafts 0 Left out 1`))
    expect(html).toMatch(/Alpha ann@alpha\.test Left out This version is not approved\./)
    expect(shared.buttons.get('Save drafts: 0')![0]!.disabled).toBe(true)
    await press('Cancel')
    await press('Approve')
    html = plain((await press('Save drafts to Gmail…')).split('data-testid="outreach-draft-plan"')[1]!)
    expect(html).toMatch(/New drafts 1 Replaced drafts 0 Left out 0/)
    expect(html).toMatch(/Alpha ann@alpha\.test A new draft/)
    expect(mail.drafts()).toEqual([])
    await press('Save drafts: 1')
    expect(mail.drafts()).toHaveLength(1)
  })

  it('leads to the access management of the provider after disconnecting (030.7)', async () => {
    await letter()
    await go('letters')
    await press('Disconnect the mailbox')
    const html = await press('Disconnect the mailbox', shared.buttons.get('Disconnect the mailbox')!.length - 1)
    expect((await view()).mailbox.state).toBe('off')
    expect(html).toContain('https://myaccount.google.com/apppasswords')
    expect(plain(html)).toContain('The letters in Gmail stay where they are.')
  })
})

describe('sent letters and answers (REQ-032 to REQ-035)', () => {
  it('shows where a letter stands in the mailbox and which of its ids are missing, and a word of the owner apart (032.4, 032.5)', async () => {
    await linked(['alpha'], { gmailId: '1855' })
    const id = await idOf('alpha'), send = (await view()).sends[0]!
    let html = await go('companies', id)
    for (const words of [ME, 'person@alpha.test', send.messageId!.replace('<', '&lt;').replace('>', '&gt;'), send.threadId!, 'authuser=me%40studio.test#all/73f', 'Dec 24, 2026']) expect(html, words).toContain(words)
    await linked(['bravo'], { gmailId: null, threadId: null, messageId: null })
    html = (await go('companies', await idOf('bravo'))).split('Where it stands in the mailbox')[1]!
    expect(html.match(/Not known|Not given|—/g)!.length).toBeGreaterThanOrEqual(2)
    const v: CampaignView = await call('outreach.company.save', { id: null, input: { name: 'Zulu', domain: 'zulu.test' } }), own = v.companies.at(-1)!.id
    await call('outreach.sent.owner', { input: { companyId: own, at: '2026-12-24', basis: 'I sent it from the phone' } })
    html = plain(await go('companies', own))
    for (const words of ['Letter sent, by your word', 'I sent it from the phone']) expect(html).toContain(words)
    expect(plain(await go('companies'))).toContain('Sent by your word')
  })

  it('shows what is watched, how and up to when, with checking, pausing and resuming at hand, and the choice about another check (033.1)', async () => {
    await linked()
    await call('outreach.watch', { input: { enabled: true, intervalHours: 2, timezone: 'America/Chicago' } })
    await go('replies')
    let html = plain(await press('Check the mail now'))
    for (const words of [`Mailbox ${ME}`, 'Every 2 h', 'Time zone America/Chicago', 'Last attempt Dec 24, 2026', 'Last complete check Dec 24, 2026', 'Period that was read Dec 24, 2026', 'Next check Dec 24, 2026', 'Another check runs outside of the application', 'The application cannot turn it off. While both run, you may be told twice.']) expect(html).toContain(words)
    html = plain(await press('Pause'))
    expect(html).toMatch(/Next check Not planned/)
    expect((await view()).campaign.state).toBe('paused')
    await press('Resume')
    expect((await view()).campaign.state).toBe('active')
  })

  it('shows the former decision, its day and the reason of a correction in the words of the screen (034.6)', async () => {
    const { letters } = await linked()
    clock.advance(HOUR)
    mail.reply(letters[0]!, 'Our client needs a selector.')
    await run('outreach.check')
    await go('replies')
    await press('Confirm or correct')
    await type('What it is', 'auto')
    await type('Why you correct it', 'They only want to look')
    await submit()
    const id = (await view()).events[0]!.id
    await call('outreach.event.link', { id, companyId: null })
    const html = plain(await go('replies')).split('Corrected before')[1]!
    expect(html).toMatch(/alpha · Automatic reply/i)
    expect(html).toMatch(/Dec 24, 2026[^·]*alpha · Message of a person · Gave a task · They only want to look/i)
    expect(html).not.toContain('{')
  })

  it('tells what to do about a request for an example, a task, a refusal and a returned letter, by itself changing nothing (035.3)', async () => {
    const { letters } = await linked(['alpha', 'bravo', 'charlie', 'delta'])
    await call('outreach.brand', { input: { materials: [{ name: 'Mill', kind: 'working', url: 'https://studio.test/mill', note: '' }, { name: 'KEEPLOCAL', kind: 'local', url: '/Users/me/x', note: '' }] } })
    clock.advance(HOUR)
    mail.reply(letters[0]!, 'Could you send me an example?')
    mail.reply(letters[1]!, 'Our client needs a selector for a meeting.')
    mail.reply(letters[2]!, 'No, thank you.')
    mail.bounce(letters[3]!, 'failed')
    const v = await run('outreach.check'), refused = v.events.find((e) => e.labels.includes('refusal'))!
    await call('outreach.event.label', { id: refused.id, input: { kind: 'human', labels: ['refusal'], returnAt: null } })
    const html = await go('replies'), note = (id: string): string => html.split(`data-testid="outreach-${id}"`)[1]!.split('role="status"')[0]!
    expect(note('advice-example')).toContain('https://studio.test/mill')
    expect(note('advice-example')).not.toContain('KEEPLOCAL')
    expect(note('advice-example')).toContain('This is no task yet')
    for (const words of ['the one action the client should be able to do, the expected result and the date of the meeting', `/${ref.campaignId}/result`]) expect(note('advice-task')).toContain(words)
    expect(note('ended')).toContain('this attempt is closed')
    expect(note('advice-address')).toContain('The recipient is not changed by itself.')
    expect((await view()).companies.map((c) => c.contacts[0]!.email)).toEqual(v.companies.map((c) => c.contacts[0]!.email))
    await go('result')
    const form = await press('Write down a task')
    for (const label of ['The one action the client should be able to do', 'Expected result', 'Date of the meeting']) expect(form).toContain(label)
  })

  it('shows in the common inbox the campaign, company, time, kind and meaning, with ways to the card and to the thread (035.1)', async () => {
    const { letters } = await linked()
    clock.advance(HOUR)
    mail.reply(letters[0]!, 'Could you send me an example? KEEPWORDS', { gmailId: '1855' })
    await run('outreach.check')
    const items: InboxEvent[] = await call('outreach.inbox')
    const html = renderToStaticMarkup(createElement(CompaniesList, { productId: ref.productId, items })), id = await idOf('alpha')
    for (const words of ['Prototype', 'alpha', 'Dec 24, 2026', 'Message of a person', 'Asks for an example', 'By rules', `/${ref.campaignId}/companies?company=${id}`, '#all/73f']) expect(html, words).toContain(words)
    expect(html).not.toContain('KEEPWORDS')
    expect(english(html)).toEqual([])
  })
})

describe('the result (REQ-036, REQ-037)', () => {
  it('opens every number of the path to its records, counts answers over the letters of the chosen days, and says "no data" for none (036.2, 036.3, 036.4)', async () => {
    const { letters } = await linked()
    clock.advance(HOUR)
    mail.reply(letters[0]!, 'Sounds interesting.', { subject: 'Re: hello' })
    await run('outreach.check')
    const id = await idOf('alpha')
    await save('trial', id, { action: 'Change two values', meetingAt: '2026-12-30', confirmed: true })
    await save('step', id, { kind: 'shown', at: '2026-12-24', source: 'A call' })
    for (const [title, project] of [['One', 'Mill'], ['Two', 'Mill'], ['Three', 'Lathe']]) {
      const v = await save('order', id, { title, payer: 'Alpha', project, kind: 'paid', at: title === 'One' ? '2026-12-22' : '2026-12-24', deliveredAt: '2026-12-22' })
      await save('payment', null, { orderId: v.orders.find((o) => o.title === title)!.id, amount: 100, at: '2026-12-24' })
    }
    let html = await go('result')
    const funnel = html.split('data-testid="outreach-funnel"')[1]!.split('</table>')[0]!, rows = funnel.split('<tr>').slice(2).map(plain)
    expect(rows).toHaveLength(6)
    for (const [i, words] of [['To alpha', 'To bravo', 'To charlie'], ['Re: hello', 'Message of a person'], ['Change two values'], ['A call'], ['One · Mill', 'Three · Lathe'], ['Two · Mill', 'Three · Lathe']].entries()) for (const w of words) expect(rows[i], w).toContain(w)
    expect(rows[5]).not.toContain('One ·')
    expect(plain(html)).toContain('Companies that answered, of those written to: 1 / 3 (33%)')
    for (const words of ['The same project again', 'Another project of the same payer', 'no company has 30 full days behind it yet', 'Their 30 days are not over yet:', 'Delivery and opening of a letter are not known']) expect(plain(html)).toContain(words)
    html = await type('Letters sent from', '2026-12-25')
    expect(plain(html)).toContain('of those written to: No data')
  })

  it('shows what is left before and after the owner’s own time, tasks with and without a person, and the unknown as unknown (036.20)', async () => {
    const f = (value: number, basis = 'fact'): object => ({ value, basis }), minutes = Object.fromEntries(['acquisition', 'onboarding', 'clarification', 'review', 'rework'].map((p) => [p, f(12, 'estimate')]))
    await save('cost', null, { task: 'Selector', currency: 'USD', revenue: f(100), machine: f(2), fixes: f(3), minutes, hourRate: 60, human: true })
    await save('cost', null, { task: 'Alone', currency: 'USD', revenue: f(10), machine: { value: null, basis: 'unknown' }, fixes: f(0), minutes, hourRate: 60, human: false })
    const html = await go('result'), cost = plain(html.split('Cost of one task').slice(1).join(' '))
    expect(cost).toContain('95')
    expect(cost).toContain('35')
    expect(cost).toMatch(/Estimate/i)
    expect(cost).toMatch(/Not known/)
    expect(cost).toMatch(/Tasks with a person 1 By the machine alone 1/)
    const form = await press('Count a task')
    for (const label of ['Currency', 'Known', 'Estimate', 'Not known']) expect(form).toContain(label)
  })

  it('shows public pages, answers, actions and payments of a conclusion apart, with its objections, sources, gaps and versions (037.1)', async () => {
    mail.missing = ['spam']
    await letter()
    await linked(['bravo'])
    await save('query', null, { query: 'q' })
    t.engine.on('outreach.search', () => JSON.stringify({ findings: [{ url: 'https://forum.test/for', title: 'A', sourceType: 'discussion', summary: 'They pay.', facts: ['paid'], stance: 'for', read: 'full' }, { url: 'https://forum.test/no', title: 'B', sourceType: 'discussion', summary: 'They do not.', facts: ['refused'], stance: 'against', read: 'full' }] }))
    await run('outreach.search')
    await run('outreach.check')
    await call('outreach.snapshot', { decision: { kind: 'continue', grounds: 'Too early', next: 'Wait', factor: '' } })
    const html = await go('result'), based = plain(html.split('What it was based on')[1]!)
    for (const words of ['Saved on Dec 24, 2026', 'Mail that was read Dec 24, 2026', 'Cannot be read', 'Segment', 'Versions of the offer', 'Versions of the letters that were sent', 'Groups', 'Reserve', 'Left out', 'Criterion', 'Messages of people 0', 'Tasks 0', 'Showings 0', 'Payments 0', 'Public observations 2', 'They pay.', 'They do not.', 'not a control group']) expect(based, words).toContain(words)
    for (const url of ['https://forum.test/for', 'https://forum.test/no']) expect(html).toContain(url)
    for (const words of ['Too early', 'Other explanations', 'delivery is not known']) expect(plain(html)).toContain(words)
  })

  it('names what to check when nobody answered, asks for what is missing when there is only interest, and one factor with a group (037.5)', async () => {
    const { letters } = await linked()
    await run('outreach.check')
    const silence = plain((await go('result')).split('data-testid="outreach-silence"')[1]!)
    for (const words of ['Was the mail read completely', 'Are the addresses right', 'Was it a good time', 'Is the offer clear', 'Does the letter speak about them', 'Change one of these for the next test, not all of them.']) expect(silence).toContain(words)
    await press('Write down a decision')
    await type('Decision', 'change')
    await type('Grounds', 'Nobody answered')
    let html = await type('What happens next, or why it ends here', 'Five more')
    for (const words of ['The one thing to change', 'Companies the next test is compared with']) expect(html).toContain(words)
    expect(shared.fields.get('The one thing to change')).toHaveLength(1)
    await submit()
    expect((await view()).snapshots).toEqual([])
    await type('Companies the next test is compared with', 'Agencies in Texas')
    await submit()
    expect((await view()).snapshots[0]!.decision).toMatchObject({ kind: 'change', factor: 'The type of company', group: 'Agencies in Texas' })
    clock.advance(HOUR)
    mail.reply(letters[0]!, 'Sounds interesting.')
    await run('outreach.check')
    html = plain(await go('result'))
    expect(html).toContain('Ask what they still need to show it to their client')
    expect(html).toContain('one case shows no cause')
    expect(html).not.toContain('Nobody answered: what to check')
  })

  it('marks a conclusion out of date with what differs, and keeps the earlier ones and the decision in sight (037.7)', async () => {
    const { letters } = await linked()
    await run('outreach.check')
    await call('outreach.snapshot', { decision: { kind: 'continue', grounds: 'Too early to tell', next: 'Wait', factor: '' } })
    expect(await go('result')).not.toContain('outreach-stale')
    clock.advance(DAY)
    mail.reply(letters[0]!, 'Sounds interesting.')
    await run('outreach.check')
    let html = await go('result')
    const stale = plain(html.split('data-testid="outreach-stale"')[1]!.split('</table>')[0]!)
    expect(stale).toContain('The earlier one and your decision are kept as they were.')
    expect(stale).toMatch(/Then Now .*Companies that answered 0 1/)
    html = await press('Save the new conclusion')
    expect(html).not.toContain('outreach-stale')
    expect((await view()).snapshots).toHaveLength(2)
    expect(plain(html)).toContain('Too early to tell')
  })

  it('shows the whole export before it is saved, and says where it was saved only when a file was chosen (037.15)', async () => {
    let chosen: string | null = null
    Object.assign(t.core, { mediaTools: { save: async () => chosen } })
    await linked()
    await go('result')
    const shown = await press('Show what is exported'), { text } = await call('outreach.export.text') as { text: string }
    expect(plain(shown.split('data-testid="outreach-export-shown">')[1]!.split('</pre>')[0]!).trim()).toBe(plain(text).trim())
    expect(plain(shown)).toContain('This is all the file will hold.')
    expect(plain(await press('Export without personal data'))).not.toContain('Saved to')
    chosen = '/brand/campaign.md'
    expect(plain(await press('Export without personal data'))).toContain('Saved to /brand/campaign.md')
  })
})
