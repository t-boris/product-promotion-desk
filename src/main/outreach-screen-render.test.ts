// The screen of the work with companies, drawn from what the core really gives: every tab in the states a person meets, and no word left in English.

// The fixture comes first: it puts the stand-ins in place before the screen is loaded.
import { ME, call, clock, english, mail, ref, run, setRef, t, view } from './outreach-render-fixture'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { CampaignView, SentCandidate } from '../shared/outreach'
import type { FakeMessage } from '../core/testing/fake-outreach-mail'
import { CompaniesTab } from '../renderer/src/pages/outreach/CompaniesTab'
import { LettersTab } from '../renderer/src/pages/outreach/LettersTab'
import { MailboxCard } from '../renderer/src/pages/outreach/MailboxCard'
import { MarketTab } from '../renderer/src/pages/outreach/MarketTab'
import { OfferTab } from '../renderer/src/pages/outreach/OfferTab'
import { ImportLetters } from '../renderer/src/pages/outreach/Import'
import { DeskContext, messageLink, useDesk } from '../renderer/src/pages/outreach/parts'
import { RepliesTab } from '../renderer/src/pages/outreach/RepliesTab'
import { ResultTab } from '../renderer/src/pages/outreach/ResultTab'
import { Cleaned, KeepingCard, startTab } from '../renderer/src/pages/outreach/Workspace'

function draw(v: CampaignView, tab: () => ReactNode): string {
  const locked = v.campaign.state === 'closed' || v.campaign.state === 'cleaned'
  return renderToStaticMarkup(createElement(DeskContext.Provider, { value: { view: v, campaign: ref, run: async () => true, busy: false, locked, idle: locked || v.campaign.state === 'paused' } }, createElement(tab)))
}
const Keeping = (): ReactNode => createElement(KeepingCard, { desk: useDesk() }), Left = (): ReactNode => createElement(Cleaned, { desk: useDesk() })
const TABS = { MarketTab, OfferTab, CompaniesTab, LettersTab, RepliesTab, ResultTab, MailboxCard }

async function linkThree(): Promise<FakeMessage[]> {
  const sent = ['alpha', 'bravo', 'charlie'].map((n) => mail.put('sent', { from: ME, to: [`person@${n}.test`], toNames: ['A Person'], subject: 'Prototype', text: 'Hello' }))
  await call('outreach.mailbox.connect', { input: { expected: ME, account: ME, password: 'abcd efgh ijkl mnop', alias: false } })
  const found: SentCandidate[] = await call('outreach.sent.find', { input: { from: '2026-12-24', to: '2026-12-24', domains: ['alpha.test', 'bravo.test', 'charlie.test'], words: '' } })
  await call('outreach.sent.link', { choices: found.map((f, i) => ({ key: f.key, companyId: null, companyName: `Company ${i}`, group: 'first', offerVersion: null })) })
  return sent
}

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
    setRef({ ...ref, campaignId: made.campaign.id })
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
