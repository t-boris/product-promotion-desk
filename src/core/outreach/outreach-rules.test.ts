// The rules of the work with companies that were once broken: each case here gave a wrong answer or wrote where it must not.
import { beforeEach, describe, expect, it } from 'vitest'
import type { ApiMethod } from '../../shared/api'
import { EMPTY_BRAND, EMPTY_OFFER, type Brand, type CampaignRef, type CampaignView, type Cost, type LetterProblem, type SentCandidate } from '../../shared/outreach'
import { letterProblems } from '../../shared/outreach-letters'
import { costOf } from '../../shared/outreach-metrics'
import { seedProduct } from '../pipeline/scheduler-seed'
import { FakeOutreachMail, type FakeMessage } from '../testing/fake-outreach-mail'
import { FakeClock, makeTestCore, type TestCore } from '../testing/fakes'
import { labelsOf } from './reading'
import { checkSite, type SiteProbe } from './site'

const ME = 'boris@studio.test', PERSON = 'ann@alpha.test', SENT_AT = '2026-12-24T17:32:00.000Z', HOUR = 3_600_000
const LETTER = 'Hello,\n\nI looked at the selector you built and can build a prototype of one function for your next meeting, free of charge.\n\nWhich meeting comes next?'

let t: TestCore, mail: FakeOutreachMail, clock: FakeClock, ref: CampaignRef
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = (method: ApiMethod, args: object = {}): Promise<any> => t.core.router.call(method, { ...ref, ...args } as never) as Promise<any>
const view = (): Promise<CampaignView> => call('outreach.get')
const run = async (method: ApiMethod, args: object = {}): Promise<CampaignView> => {
  await call(method, args)
  for (let i = 0; i < 400; i += 1) { const v = await view(); if (!v.job) return v; await new Promise((r) => setTimeout(r, 1)) }
  throw new Error('still running')
}
const connect = (account = ME): Promise<unknown> => call('outreach.mailbox.connect', { input: { expected: account, account, password: 'abcd efgh ijkl mnop', alias: false } })
const sent = (to: string, at = SENT_AT, more: object = {}): FakeMessage => mail.put('sent', { from: ME, to: [to], subject: `To ${to}`, at, text: 'Hello', ...more })
async function link(domains: string[], from = '2026-12-24', to = from): Promise<CampaignView> {
  const found: SentCandidate[] = await call('outreach.sent.find', { input: { from, to, domains, words: '' } })
  await call('outreach.sent.link', { choices: found.filter((f) => f.state !== 'linked').map((f) => ({ key: f.key, companyId: f.companyId, companyName: f.to, group: 'first', offerVersion: null })) })
  return view()
}
/** One letter that is linked, and the company it went to. */
async function alpha(): Promise<{ letter: FakeMessage; company: string }> {
  const letter = sent(PERSON)
  await connect()
  return { letter, company: (await link(['alpha.test'])).companies[0]!.id }
}
const campaign = async (title = 'Pilot'): Promise<void> => {
  const made: CampaignView = await call('outreach.create', { input: { title, question: 'Will an agency give a task?', decision: 'Whether to go on', criterion: { event: 'task_and_meeting', threshold: 1, windowDays: 14 } } })
  ref = { ...ref, campaignId: made.campaign.id }
}
async function card(): Promise<string> {
  let v: CampaignView = await call('outreach.company.save', { id: null, input: { name: 'Alpha Studio', domain: 'alpha.test' } })
  const { id } = v.companies.at(-1)!
  v = await call('outreach.contact.save', { companyId: id, input: { name: 'Ann Bee', role: '', email: PERSON, kind: 'personal', source: 'https://alpha.test/team' } })
  await call('outreach.contact', { companyId: id, contactId: v.companies.at(-1)!.contactId, action: 'confirm' })
  return id
}
/** One letter written, approved and standing in Gmail as a draft. */
async function draft(): Promise<{ id: string; company: string }> {
  t.engine.on('outreach.letters', () => JSON.stringify({ subject: 'A prototype', body: LETTER, facts: [], reasons: {} }))
  t.engine.on('outreach.tone', () => JSON.stringify({ subject: 'A prototype', body: LETTER, statements: [] }))
  await connect()
  await call('outreach.offer', { input: { promise: 'A prototype', action: 'Name the meeting' } })
  await call('outreach.brand', { input: { signature: 'Boris', sender: ME, site: 'https://studio.test', postal: '100 Example Street' } })
  const company = await card()
  const { id } = (await run('outreach.letters.write', { companyIds: [company] })).letters[0]!
  await call('outreach.letters.approve', { letterIds: [id] })
  await call('outreach.mailbox.drafts', { enabled: true })
  await run('outreach.drafts.save', { letterIds: [id] })
  return { id, company }
}

beforeEach(async () => {
  clock = new FakeClock(new Date('2026-12-24T17:58:00.000Z'))
  mail = new FakeOutreachMail(() => clock.now().toISOString())
  t = makeTestCore({ clock, outreachMail: mail })
  ref = { productId: seedProduct(t.core, { name: 'FairBuild' }), campaignId: '' }
  await campaign()
})

describe('the criterion', () => {
  it('takes a trial the company agreed on for its task, without a second record of the same', async () => {
    const { company } = await alpha()
    const v: CampaignView = await call('outreach.record.save', { kind: 'trial', id: null, companyId: company, input: { action: 'Change two values', meetingAt: '2026-12-30', confirmed: true } })
    expect(v.criterionResult).toMatchObject({ state: 'met', companies: [company] })
    expect(v.numbers.tasks).toBe(1)
    // The event about the same task does not make it two.
    const w: CampaignView = await call('outreach.record.save', { kind: 'step', id: null, companyId: company, input: { kind: 'task', at: '2026-12-24', source: 'mail' } })
    expect(w.numbers.tasks).toBe(1)
  })

  it('does not take a plan of the owner for a task of the company', async () => {
    const { company } = await alpha()
    const v: CampaignView = await call('outreach.record.save', { kind: 'trial', id: null, companyId: company, input: { action: 'Change two values', meetingAt: '2026-12-30' } })
    expect(v.criterionResult.state).toBe('open')
    expect(v.numbers.tasks).toBe(0)
  })

  it('counts the day the company said it, not the day it was written down', async () => {
    const { company } = await alpha()
    clock.set('2027-01-20T12:00:00.000Z')
    const input = { action: 'Change two values', meetingAt: '2027-01-22', confirmed: true }
    let v: CampaignView = await call('outreach.record.save', { kind: 'trial', id: null, companyId: company, input })
    expect(v.criterionResult.state).not.toBe('met')
    v = await call('outreach.record.save', { kind: 'trial', id: v.trials[0]!.id, companyId: company, input: { ...input, givenAt: '2027-01-05', datedAt: '2027-01-05' } })
    expect(v.criterionResult.state).toBe('met')
    await expect(call('outreach.record.save', { kind: 'trial', id: v.trials[0]!.id, companyId: company, input: { ...input, givenAt: '2027-01-25' } })).rejects.toMatchObject({ code: 'invalid_input' })
  })

  it('is not met by a date that was first given after the window', async () => {
    const { company } = await alpha()
    await call('outreach.record.save', { kind: 'step', id: null, companyId: company, input: { kind: 'task', at: '2026-12-24', source: 'mail' } })
    let v: CampaignView = await call('outreach.record.save', { kind: 'trial', id: null, companyId: company, input: { action: 'Change two values', meetingAt: '', confirmed: true } })
    clock.set('2027-02-20T12:00:00.000Z')
    v = await call('outreach.record.save', { kind: 'trial', id: v.trials[0]!.id, companyId: company, input: { action: 'Change two values', meetingAt: '2027-03-01', confirmed: true } })
    expect(v.criterionResult.companies).toEqual([])
  })

  it('is a look back when a letter linked later had gone out before it was set', async () => {
    expect((await view()).campaign.criterion!.afterSending).toBe(false)
    await alpha()
    let v = await view()
    expect(v.campaign.criterion!.afterSending).toBe(true)
    v = await call('outreach.sent.unlink', { id: v.sends[0]!.id })
    expect(v.campaign.criterion!.afterSending).toBe(false)
  })

  it('leaves what is left of a task as the study counted it: 4 before the time, −12.67 after', () => {
    const fact = (value: number): Cost['revenue'] => ({ value, basis: 'fact' }), none = fact(0)
    const cost: Cost = { task: 'A selector', currency: 'USD', revenue: fact(6), machine: fact(2), fixes: none, minutes: { acquisition: none, onboarding: none, clarification: none, review: fact(10), rework: none }, hourRate: 100, human: true }
    expect(costOf(cost)).toMatchObject({ before: 4, after: -12.67 })
    expect(costOf({ ...cost, revenue: none })).toMatchObject({ before: -2 })
    expect(costOf({ ...cost, machine: { value: null, basis: 'unknown' } })).toMatchObject({ before: null, after: null })
  })
})

describe('reading the mail', () => {
  it('goes back for the answers to a letter that was linked after the last check', async () => {
    sent(PERSON, '2026-12-20T10:00:00.000Z')
    const second = sent('bo@bravo.test', '2026-12-21T10:00:00.000Z')
    mail.reply(second, 'We need a selector for our client.', { at: '2026-12-22T10:00:00.000Z' })
    await connect()
    await link(['alpha.test'], '2026-12-20')
    await run('outreach.check')
    expect((await link(['bravo.test'], '2026-12-21')).campaign.watch.checkedTo).toBe('2026-12-21T10:00:00.000Z')
    clock.advance(2 * HOUR)
    const v = await run('outreach.check')
    expect(v.events).toHaveLength(1)
    expect(v.campaign.watch.checkedTo).toBe(clock.now().toISOString())
  })

  it('starts from nothing in another mailbox, and keeps what it knew in the same one', async () => {
    await alpha()
    const read = (await run('outreach.check')).campaign.watch.checkedTo
    await connect()
    expect((await view()).campaign.watch.checkedTo).toBe(read)
    await connect('other@studio.test')
    expect((await view()).campaign.watch).toMatchObject({ checkedTo: null, checkedFrom: null, lastSuccessAt: null })
  })

  it('makes one company of two letters to one address at a shared provider', async () => {
    sent('studio@gmail.com')
    sent('studio@gmail.com', '2026-12-24T17:40:00.000Z')
    await connect()
    const v = await link(['studio@gmail.com'])
    expect(v.companies).toHaveLength(1)
    expect(v.numbers.letters).toBe(2)
  })

  it('takes "Out of Office" in the subject for an absence, and waits with the reminder until the owner has looked', async () => {
    const { letter } = await alpha()
    await call('outreach.watch', { input: { enabled: true, remind: true, remindDays: 4 } })
    mail.reply(letter, 'I am not here these days.', { subject: 'Out of Office: your letter' })
    clock.set('2027-01-08T18:00:00.000Z')
    let v = await run('outreach.check')
    expect(v.events.map((e) => [e.source, e.kind])).toEqual([['mail', 'away']])
    expect(v.numbers.repliedOf.replied).toEqual([])
    await call('outreach.event.seen', { id: v.events[0]!.id })
    clock.advance(HOUR)
    v = await run('outreach.check')
    expect(v.events.filter((e) => e.source === 'reminder')).toHaveLength(1)
  })
})

describe('a request not to be written to', () => {
  it.each(['I would prefer not to hear from you again.', 'Stop', 'Please dont reach out again', 'Please don’t contact me.', 'Kindly stop emailing us.', 'Unsubscribe', 'Больше не пишите мне.'])('is seen in "%s"', (text) => {
    expect(labelsOf(text).labels).toContain('stop')
  })
  it.each(['Please do not send a quote yet, tell me more about the prototype first.', 'We do not write code ourselves.', 'Do not contact me until January, I am travelling.', 'We could not stop looking at it!'])('is not read into "%s"', (text) => {
    expect(labelsOf(text).labels).not.toContain('stop')
  })

  it('stays when another message asks the same and only one was corrected', async () => {
    const { letter } = await alpha()
    clock.advance(HOUR)
    mail.reply(letter, 'Please do not contact me again.')
    mail.reply(letter, 'I said: stop emailing me.')
    let v = await run('outreach.check')
    for (const [index, e] of v.events.entries()) {
      v = await call('outreach.event.label', { id: e.id, input: { kind: 'human', labels: ['question'], returnAt: null, reason: 'It was about another letter' } })
      expect(v.noContact).toHaveLength(index === 0 ? 1 : 0)
    }
    expect(v.events[0]!.corrections.at(-1)!.reason).toBe('It was about another letter')
  })

  it('holds for the whole company when the message says so, and the owner’s own ban outlives a correction', async () => {
    const { letter } = await alpha()
    clock.advance(HOUR)
    mail.reply(letter, 'Please do not contact anyone at our company again.')
    let v = await run('outreach.check')
    expect(v.noContact.map((n) => n.address).sort()).toEqual(['@alpha.test', PERSON])
    await call('outreach.block', { address: PERSON })
    v = await call('outreach.event.label', { id: v.events[0]!.id, input: { kind: 'human', labels: ['question'], returnAt: null } })
    expect(v.noContact.map((n) => n.address)).toEqual([PERSON])
  })
})

describe('writing into the mailbox', () => {
  it.each([
    ['a ban', () => call('outreach.block', { address: PERSON })],
    ['a missing postal address', () => call('outreach.brand', { input: { postal: '' } })]
  ])('replaces no draft against %s, and the draft keeps its state', async (_name, change) => {
    const { id } = await draft()
    mail.drafts()[0]!.text += ' An edit.'
    await run('outreach.drafts.check')
    await change()
    const written = mail.calls.addDraft
    await expect(call('outreach.drafts.resolve', { id, decision: 'mine' })).rejects.toMatchObject({ code: 'invalid_state' })
    expect(mail.calls.addDraft).toBe(written)
    expect((await view()).letters[0]!.draft!.state).toBe('conflict')
  })

  it('asks for the ban again when it came while the mailbox was being opened', async () => {
    const { id } = await draft()
    mail.drafts()[0]!.text += ' An edit.'
    await run('outreach.drafts.check')
    const written = mail.calls.addDraft
    mail.onFind = async () => { mail.onFind = null; await call('outreach.block', { address: PERSON }) }
    await expect(call('outreach.drafts.resolve', { id, decision: 'mine' })).rejects.toThrow('asked not to be written to')
    expect(mail.calls.addDraft).toBe(written)
    expect(mail.drafts()[0]!.text).toContain('An edit.')
  })

  it('leaves a letter the owner began in the same thread alone', async () => {
    const { id } = await draft()
    const ours = mail.drafts()[0]!
    const own = mail.put('drafts', { from: ME, to: [PERSON], subject: ours.subject, threadId: ours.threadId, text: 'Ann, one more thought about the price list we spoke of.\n\nBoris\n\n100 Example Street' })
    ours.area = 'trash'
    const v = await run('outreach.drafts.check')
    expect(v.letters[0]!.draft!.state).toBe('missing')
    expect(await call('outreach.drafts.compare', { id })).toMatchObject({ found: false })
    await expect(call('outreach.drafts.resolve', { id, decision: 'mine' })).rejects.toThrow()
    expect(own.area).toBe('drafts')
  })

  it('rewords nothing for a person who asked not to be written to', async () => {
    const { id } = await draft()
    await call('outreach.block', { address: PERSON })
    const asked = t.engine.calls.length
    await expect(call('outreach.letters.rewrite', { letterIds: [id], how: 'formal' })).rejects.toThrow('asked not to be written to')
    expect(t.engine.calls).toHaveLength(asked)
  })

  it('says that another campaign wrote to the company, and writes only with the owner’s reason', async () => {
    await draft()
    mail.sendDraft(mail.drafts()[0]!)
    await link(['alpha.test'])
    await campaign('Second')
    await call('outreach.offer', { input: { promise: 'A prototype', action: 'Name the meeting' } })
    const company = await card()
    const v = await view()
    expect(v.earlier).toMatchObject([{ companyId: company, campaign: 'Pilot', refused: false }])
    expect(v.notNow[0]!.reason).toContain('Another campaign')
    await expect(call('outreach.letters.write', { companyIds: [company] })).rejects.toThrow('Another campaign')
    await expect(call('outreach.company.decide', { id: company, group: 'first', reason: '' })).rejects.toThrow('Say why')
    await call('outreach.company.decide', { id: company, group: 'first', reason: 'A new function they asked about' })
    expect((await run('outreach.letters.write', { companyIds: [company] })).letters).toHaveLength(1)
  })
})

describe('the check of a letter', () => {
  const brand = { ...EMPTY_BRAND, postal: '100 Example Street', site: 'https://studio.test', materials: [{ name: 'Mill', kind: 'simulation' as const, url: 'https://studio.test/mill', note: '' }, { name: 'Works', kind: 'working' as const, url: 'https://works.test/x', note: '' }] }
  const checked = (url: string, result: 'ok' | 'unavailable', at: string): (typeof EMPTY_BRAND)['checks'][number] => ({ url, finalUrl: url, https: true, status: 200, title: '', result, addresses: [], at })
  const problems = (text: string, checks: (typeof EMPTY_BRAND)['checks'] = []): LetterProblem['code'][] => letterProblems({ subject: 'S', body: `Hello,\n\n${text}\n\n100 Example Street\n\n${EMPTY_BRAND.optOut}`, offerVersion: 1 }, {
    brand: { ...brand, checks }, offer: { ...EMPTY_OFFER, id: 'o', companyId: null, createdAt: '', version: 1, confirmed: 'Ready within 48 hours', paid: 'Later $300 per function' } as never, company: { id: 'a', name: 'Alpha Studio', domain: 'alpha.test', otherDomains: [], contacts: [], signal: '' } as never,
    contact: { name: 'Ann Bee', email: PERSON, confirmedAt: 'x' } as never, others: [], facts: [], noContact: false, kind: 'first'
  }).map((p) => p.code)

  it.each(['It costs $300.', 'It costs 300 USD.', 'It is a 48-hour build.', 'I have been doing this for 25 years.', 'We could build a working prototype for you.'])('lets "%s" through', (text) => { expect(problems(text)).toEqual([]) })
  it.each([
    ['It costs $30.', 'price'], ['It costs $3000.', 'price'], ['It costs USD 500.', 'price'], ['We offer a 24-hour turnaround.', 'term'], ['It is ready by January 10.', 'term'], ['You get it in a week.', 'term'], ['It is ready overnight.', 'term'], ['Готово за неделю.', 'term'],
    ['It cuts costs by 40%.', 'fact'], ['See our working example: https://studio.test/mill', 'demo'], ['Работающее демо: https://studio.test/mill', 'demo'], ['Look: http://localhost:3000/x', 'link'], ['Look: https://docs.google.com/document/d/abc', 'link']
  ])('stops "%s"', (text, code) => { expect(problems(text, [checked('https://studio.test/mill', 'ok', '1')])).toContain(code) })

  it('needs a check of the very example, and believes the newest one', () => {
    const text = 'Try it: https://works.test/x'
    expect(problems(text)).toContain('link')
    expect(problems(text, [checked('https://works.test/x', 'ok', '1')])).toEqual([])
    expect(problems(text, [checked('https://works.test/x', 'ok', '1'), checked('https://works.test/x', 'unavailable', '2')])).toContain('link')
    expect(problems(text, [checked('https://works.test/x', 'unavailable', '1'), checked('https://works.test/x', 'ok', '2')])).toEqual([])
  })
})

describe('what leaves the campaign or outlives it', () => {
  it('exports no first name, private link, id of the mail or end client', async () => {
    const { company } = await alpha()
    const { contacts } = (await view()).companies[0]!
    await call('outreach.contact.save', { companyId: company, input: { id: contacts[0]!.id, name: 'Jay Weeks', role: '', email: PERSON, kind: 'personal', source: 'x' } })
    await call('outreach.record.save', { kind: 'trial', id: null, companyId: company, input: { action: 'Change two values', project: 'Esco Tools' } })
    await call('outreach.snapshot', { decision: { kind: 'continue', grounds: 'Jay liked it for Esco Tools, see https://mail.google.com/mail/u/0/#all/18c2f0aa11bb22cc and docs https://docs.google.com/document/d/abc id 18c2f0aa11bb22cc', next: 'Ask Weeks', factor: '' } })
    const { text } = await call('outreach.export.text') as { text: string }
    expect(text).toContain('[person] liked it for [client]')
    expect(text).not.toMatch(/jay|weeks|esco|google|18c2f0aa/i)
  })

  it('keeps no company in the name of a cleaned campaign', async () => {
    await call('outreach.update', { input: { title: 'Alpha Studio pilot', question: 'Will Ann of Alpha Studio pay?' } })
    await card()
    await call('outreach.close')
    const v: CampaignView = await call('outreach.clean')
    expect(v.campaign).toMatchObject({ state: 'cleaned', title: 'Company 1 pilot', question: 'Will [person] of Company 1 pay?' })
  })
})

describe('what the campaign keeps of its grounds', () => {
  it('takes a fact with a number its source does not hold for unconfirmed, and one the owner names for confirmed by the owner', async () => {
    await connect()
    await call('outreach.offer', { input: { promise: 'A prototype', action: 'Name the meeting', confirmed: 'Ready within 48 hours' } })
    const company = await card(), body = `${LETTER}\n\nIt is ready within 48 hours. We built 37 selectors.`
    t.engine.on('outreach.letters', () => JSON.stringify({ subject: 'A prototype', body, facts: [{ text: 'It is ready within 48 hours.', source: 'offer' }, { text: 'We built 37 selectors.', source: 'offer' }], reasons: {} }))
    t.engine.on('outreach.tone', () => JSON.stringify({ subject: 'A prototype', body, statements: [] }))
    const letter = (await run('outreach.letters.write', { companyIds: [company] })).letters[0]!
    expect(letter.facts.map((f) => f.confirmed)).toEqual([true, false])
    const v: CampaignView = await call('outreach.letters.fact', { id: letter.id, index: 1, source: 'I counted them' })
    expect(v.letters[0]!.facts[1]).toMatchObject({ confirmed: true, by: 'owner' })
  })

  it('keeps one page found for two directions as one finding of both', async () => {
    t.engine.on('outreach.plan', () => JSON.stringify({ queries: [{ direction: 'Prototype', question: 'Who pays?', query: 'one', sourceTypes: ['discussion'] }, { direction: 'Audit', question: 'Who pays?', query: 'two', sourceTypes: ['discussion'] }] }))
    let n = 0
    t.engine.on('outreach.search', () => { n += 1; return JSON.stringify({ findings: [{ url: 'https://forum.test/a', title: 'A', sourceType: 'discussion', summary: 'An agency paid for it.', facts: ['paid'], stance: n === 1 ? 'for' : 'against', read: 'full' }] }) })
    await run('outreach.plan')
    const v = await run('outreach.search')
    expect(v.findings).toHaveLength(1)
    expect(v.findings[0]).toMatchObject({ direction: 'Prototype', stance: 'for', also: [{ direction: 'Audit', stance: 'against' }] })
  })

  it('keeps the version of the study that was there before', async () => {
    const study = await t.core.router.call('research.create', { productId: ref.productId, question: 'What do agencies buy?', geography: 'US', hypothesis: 'They pay for speed' })
    const made: CampaignView = await call('outreach.create', { input: { title: 'From a study', question: 'Will they?', decision: 'Go on?', studyId: study.id } })
    ref = { ...ref, campaignId: made.campaign.id }
    await t.core.router.call('research.update', { productId: ref.productId, studyId: study.id, version: 1, changes: { question: 'What did agencies pay for?' } })
    expect((await view()).researchNow).toMatchObject({ version: 2 })
    const v: CampaignView = await call('outreach.research', { choice: 'accept' })
    expect(v.campaign.research).toMatchObject({ version: 2, question: 'What did agencies pay for?' })
    expect(v.campaign.researchHistory).toMatchObject([{ version: 1, question: 'What do agencies buy?', replacedAt: expect.any(String) }])
  })

  it('takes no mere mark for the wording of refusal', async () => {
    await expect(call('outreach.brand', { input: { optOut: '.' } })).rejects.toMatchObject({ code: 'invalid_input' })
  })

  it('counts a new version of the description only when its words change, and drops nothing else from the brief', async () => {
    const brand = (input: object): Promise<Brand> => call('outreach.brand', { input })
    expect((await brand({ description: 'Prototypes', language: 'English', brief: { audience: 'Agencies' } })).descriptionVersion).toBe(1)
    expect((await brand({ founder: 'Boris' })).descriptionVersion).toBe(1)
    expect(await brand({ description: 'Prototypes for agencies' })).toMatchObject({ descriptionVersion: 2, language: 'English', brief: { audience: 'Agencies' } })
  })

  it('keeps the client of a company and the project for it apart from the company', async () => {
    const v: CampaignView = await call('outreach.company.save', { id: null, input: { name: 'Alpha Studio', domain: 'alpha.test', client: 'Esco Tools', project: 'Selector' } })
    expect(v.companies[0]).toMatchObject({ name: 'Alpha Studio', client: 'Esco Tools', project: 'Selector' })
  })

  it('saves with a conclusion the versions of the letters, and asks for the group a change is compared with', async () => {
    await alpha()
    await expect(call('outreach.snapshot', { decision: { kind: 'change', grounds: 'g', next: 'n', factor: 'The offer' } })).rejects.toMatchObject({ code: 'invalid_input' })
    const v: CampaignView = await call('outreach.snapshot', { decision: { kind: 'change', grounds: 'g', next: 'n', factor: 'The offer', group: 'Agencies in Texas' } })
    expect(v.snapshots.at(-1)).toMatchObject({ letters: { versions: [], none: 1 }, study: null, decision: { group: 'Agencies in Texas' } })
  })

  it('opens the public examples as well, and says where a form sends', async () => {
    const page = '<title>Studio</title><p>We build prototypes of selectors for agencies of every size.</p><form action="mailto:hello@studio.test"></form>'
    const probe: SiteProbe = { open: async (url) => { if (url.includes('gone')) throw new Error('no'); return { status: 200, finalUrl: url, html: page } }, records: async () => [] }
    const { checks } = await checkSite(probe, { ...EMPTY_BRAND, site: 'https://studio.test', materials: [{ name: 'Mill', kind: 'working', url: 'https://gone.test/mill', note: '' }, { name: 'Local', kind: 'local', url: 'http://localhost:3000', note: '' }] }, SENT_AT)
    expect(checks.map((c) => [c.url, c.result])).toEqual(expect.arrayContaining([['https://gone.test/mill', 'unavailable']]))
    expect(checks.some((c) => c.url.includes('localhost'))).toBe(false)
    expect(checks[0]!.forms).toEqual(['hello@studio.test'])
  })
})
