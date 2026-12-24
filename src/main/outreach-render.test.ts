// The screen of the work with companies, drawn from what the core really gives: every tab in the states a person meets, and no word left in English.
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiMethod } from '../shared/api'
import type { CampaignView, SentCandidate } from '../shared/outreach'
import { translateText } from '../shared/i18n'
import { seedProduct } from '../core/pipeline/scheduler-seed'
import { FakeOutreachMail, type FakeMessage } from '../core/testing/fake-outreach-mail'
import { FakeClock, makeTestCore, type TestCore } from '../core/testing/fakes'
import { CompaniesTab } from '../renderer/src/pages/outreach/CompaniesTab'
import { LettersTab } from '../renderer/src/pages/outreach/LettersTab'
import { MailboxCard } from '../renderer/src/pages/outreach/MailboxCard'
import { MarketTab } from '../renderer/src/pages/outreach/MarketTab'
import { OfferTab } from '../renderer/src/pages/outreach/OfferTab'
import { DeskContext } from '../renderer/src/pages/outreach/parts'
import { RepliesTab } from '../renderer/src/pages/outreach/RepliesTab'
import { ResultTab } from '../renderer/src/pages/outreach/ResultTab'
import { startTab } from '../renderer/src/pages/outreach/Workspace'

vi.hoisted(() => {
  vi.stubGlobal('window', { ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} }, location: { search: '', hash: '#/outreach' }, addEventListener: () => undefined, removeEventListener: () => undefined })
})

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
const TABS = { MarketTab, OfferTab, CompaniesTab, LettersTab, RepliesTab, ResultTab, MailboxCard }

/** The words the screen would leave in English: text outside of `translate="no"` the dictionaries do not know. */
function english(html: string): string[] {
  const left: string[] = [], open: boolean[] = []
  for (const [, close, tag, attributes, text] of html.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi)) {
    if (text !== undefined) {
      const words = text.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim()
      if (!open.includes(true) && /[A-Za-z]{2}/.test(words) && translateText(words, 'ru') === words) left.push(words)
    } else if (close) open.pop()
    else if (!/^(input|br|img|path|circle|rect|line|hr)$/i.test(tag!) && !attributes!.endsWith('/')) open.push(attributes!.includes('translate="no"'))
  }
  // Dates are written by the language of the interface, not by a dictionary.
  return left.filter((w) => !/^[A-Z][a-z]{2} \d{1,2}, \d{4}/.test(w) && !['Gmail', 'MX', 'SPF', 'DKIM', 'DMARC', 'USD'].includes(w))
}

async function linkThree(): Promise<FakeMessage[]> {
  const sent = ['alpha', 'bravo', 'charlie'].map((n) => mail.put('sent', { from: ME, to: [`person@${n}.test`], toNames: ['A Person'], subject: 'Prototype', text: 'Hello' }))
  await call('outreach.mailbox.connect', { input: { expected: ME, account: ME, password: 'abcd efgh ijkl mnop', alias: false } })
  const found: SentCandidate[] = await call('outreach.sent.find', { input: { from: '2026-12-24', to: '2026-12-24', domains: ['alpha.test', 'bravo.test', 'charlie.test'], words: '' } })
  await call('outreach.sent.link', { choices: found.map((f, i) => ({ key: f.key, companyId: null, companyName: `Company ${i}`, group: 'first', offerVersion: null })) })
  return sent
}

beforeEach(async () => {
  clock = new FakeClock(new Date('2026-12-24T17:58:00.000Z'))
  mail = new FakeOutreachMail(() => clock.now().toISOString())
  t = makeTestCore({ clock, outreachMail: mail })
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
    const html = draw(await call('outreach.snapshot', { decision: { kind: 'change', factor: 'The offer', grounds: 'g', next: 'n' } }), ResultTab)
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
})
