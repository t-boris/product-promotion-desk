import { beforeEach, describe, expect, it } from 'vitest'
import type { CampaignRef, CampaignView, SentCandidate } from '../../shared/outreach'
import { seedProduct } from '../pipeline/scheduler-seed'
import { call, clock, mail, ME, ref, run, SENT_AT, settled, t, told, view, HOUR, DAY } from './outreach-fixture'
import { AGENCIES, connect, importEight, productId, SEARCH, startCampaign } from './outreach-eight-fixture'

beforeEach(startCampaign)

describe('letters that were sent before', () => {
  it('links eight letters to eight companies, three and five, without a draft or a model', async () => {
    await importEight()
    const v = await view()
    expect(v.companies.map((c) => c.name)).toEqual(AGENCIES.map((a) => a.name))
    expect(v.companies.filter((c) => c.group === 'first')).toHaveLength(3)
    expect(v.companies.filter((c) => c.group === 'reserve')).toHaveLength(5)
    expect(v.numbers).toMatchObject({ letters: 8, humanMessages: 0, bounced: 0 })
    expect(v.sends[0]).toMatchObject({ confirmedBy: 'provider', from: ME, to: 'person@alpha.test', offerVersion: null, sentAt: SENT_AT })
    expect(mail.calls.addDraft + mail.calls.removeDraft).toBe(0)
    expect(t.engine.calls).toHaveLength(0)
    // Nothing of the text of a letter read in the mailbox is kept.
    expect(JSON.stringify(t.core.db.prepare('SELECT * FROM outreach_sends').all())).not.toContain('selector')
  })

  it('gives the same eight when they are imported again', async () => {
    await importEight()
    const again: SentCandidate[] = await call('outreach.sent.find', { input: SEARCH })
    expect(again.every((c) => c.state === 'linked')).toBe(true)
    expect(await call('outreach.sent.link', { choices: again.map((f) => ({ key: f.key, companyId: null, companyName: '', group: 'first', offerVersion: null })) })).toEqual({ linked: 0 })
    expect((await view()).numbers).toMatchObject({ letters: 8, companies: 8 })
  })

  it('counts two letters to one company twice as letters and once as a company', async () => {
    const sent = await importEight()
    mail.put('sent', { from: ME, to: ['person@alpha.test'], threadId: sent[0]!.threadId, subject: 'A second word', at: '2026-12-24T17:50:00.000Z' })
    const found: SentCandidate[] = await call('outreach.sent.find', { input: SEARCH })
    const fresh = found.find((f) => f.state !== 'linked')!
    expect(fresh).toMatchObject({ state: 'match' })
    await call('outreach.sent.link', { choices: [{ key: fresh.key, companyId: fresh.companyId, companyName: '', group: 'first', offerVersion: null }] })
    const { numbers } = await view()
    expect(numbers.letters).toBe(9)
    expect(numbers.repliedOf.sent).toHaveLength(8)
  })

  it('keeps the word of the owner apart from what the mailbox confirms', async () => {
    await call('outreach.company.save', { id: null, input: { name: 'By hand', domain: 'hand.test' } })
    const { companies } = await view()
    await call('outreach.sent.owner', { input: { companyId: companies[0]!.id, at: '2026-12-20', basis: 'I called them' } })
    expect((await view()).numbers).toMatchObject({ letters: 0, ownerSaid: 1 })
  })
})

describe('the mailbox', () => {
  it('stops before reading when another account is open, and keeps no password', async () => {
    mail.letsIn = 'personal@example.com'
    await expect(connect()).rejects.toMatchObject({ code: 'wrong_account' })
    expect(mail.calls.find).toBe(0)
    expect([...t.secrets.values.keys()]).toEqual([])
    expect((await view()).mailbox).toMatchObject({ state: 'wrong', connected: 'personal@example.com', expected: ME })
    await expect(call('outreach.sent.find', { input: SEARCH })).rejects.toMatchObject({ code: 'not_connected' })
  })

  it('does not even sign in to a personal account unless the expected address is named as its alias', async () => {
    await expect(connect({ account: 'personal@example.com' })).rejects.toMatchObject({ code: 'wrong_account' })
    expect(mail.calls.open).toBe(0)
    await connect({ account: 'personal@example.com', alias: true })
    expect((await view()).mailbox).toMatchObject({ state: 'connected', connected: 'personal@example.com', alias: ME })
  })

  it('stops in the middle of reading when the account answers as another one', async () => {
    await importEight()
    mail.letsIn = 'personal@example.com'
    const before = mail.calls.find
    const v = await run('outreach.check')
    expect(mail.calls.find).toBe(before)
    expect(v.campaign.watch).toMatchObject({ checkedTo: null })
    expect(v.jobError).toContain('changed')
  })

  it('turns on reading alone, and disconnecting deletes the password and stops the checks', async () => {
    await importEight()
    expect((await view()).mailbox.drafts).toBe(false)
    await call('outreach.watch', { input: { enabled: true } })
    await call('outreach.mailbox.disconnect')
    expect([...t.secrets.values.keys()]).toEqual([])
    const opened = mail.calls.open
    clock.advance(DAY)
    expect(await t.core.services.outreach!.checkDue()).toBe(0)
    expect(mail.calls.open).toBe(opened)
  })
})

describe('answers', () => {
  const alphaIs = async (): Promise<string> => (await view()).companies[0]!.id

  it('counts two messages of one person as one company, and an automatic reply and a bounce apart', async () => {
    const sent = await importEight()
    clock.advance(DAY)
    mail.reply(sent[0]!, `Sounds interesting.\n\nOn Thu, Dec 24, 2026 at 11:32 AM Boris <${ME}> wrote:\n> If you would prefer not to hear from me again, please reply and let me know.`)
    mail.reply(sent[0]!, 'Could you share an example?')
    mail.reply(sent[6]!, 'I am out of the office until January 4.', { headers: { 'auto-submitted': 'auto-replied' }, subject: 'Automatic reply: Prototype' })
    mail.bounce(sent[5]!, 'delayed')
    mail.bounce(sent[5]!, 'failed')
    mail.bounce(sent[5]!, 'failed')
    const v = await run('outreach.check')
    expect(v.jobError).toBeNull()
    expect(v.numbers).toMatchObject({ humanMessages: 2, autoReplies: 1, bounced: 1, delayed: 1, tasks: 0 })
    expect(v.numbers.repliedOf.replied).toEqual([await alphaIs()])
    expect(v.events.find((e) => e.kind === 'away')).toMatchObject({ returnAt: '2027-01-04' })
    expect(v.events.filter((e) => e.kind === 'human').flatMap((e) => e.labels).sort()).toEqual(['example', 'interest'])
    // Our own wording of refusal, quoted in the answer, is not a request to stop.
    expect(v.noContact).toEqual([])
    expect(v.next).toBe('agree_example')
    // Asking for an example is no task, and reading the same mail again adds nothing.
    clock.advance(HOUR)
    const again = await run('outreach.check')
    expect(again.numbers).toEqual(v.numbers)
    expect(again.events).toHaveLength(v.events.length)
    expect(told.map((n) => n.body)).toEqual(expect.arrayContaining(['A company answered.', 'A letter was not delivered.']))
    expect(JSON.stringify(told)).not.toMatch(/alpha|foxtrot|Prototype for Alpha/i)
    const count = told.length
    clock.advance(HOUR)
    await run('outreach.check')
    expect(told).toHaveLength(count)
    // No word of a message is stored or logged.
    const everything = JSON.stringify([t.core.db.prepare('SELECT * FROM outreach_events').all(), t.core.db.prepare('SELECT * FROM log_events').all()])
    expect(everything).not.toContain('Sounds interesting')
    expect(everything).not.toContain('share an example')
    expect(t.engine.calls).toHaveLength(0)
  })

  it('brings a colleague and an unknown thread to the owner and counts them only after the decision', async () => {
    const sent = await importEight()
    clock.advance(HOUR)
    mail.reply(sent[1]!, 'We have a client meeting in January.', { from: 'boss@bravo.test' })
    mail.put('all', { from: 'someone@charlie.test', to: [ME], subject: `Prototype for ${AGENCIES[2]!.name}`, text: 'Hello' })
    let v = await run('outreach.check')
    expect(v.events.map((e) => [e.link, e.basis]).sort()).toEqual([['review', 'colleague'], ['review', 'domain']])
    expect(v.numbers).toMatchObject({ humanMessages: 0 })
    // A meeting alone is no task: it says nothing about what to build.
    expect(v.events.find((e) => e.basis === 'colleague')!.labels).not.toContain('task')
    expect(v.next).toBe('review_reply')
    const colleague = v.events.find((e) => e.basis === 'colleague')!
    v = await call('outreach.event.link', { id: colleague.id, companyId: colleague.companyId })
    expect(v.numbers.repliedOf.replied).toHaveLength(1)
    v = await call('outreach.event.link', { id: colleague.id, companyId: null })
    expect(v.numbers.repliedOf.replied).toHaveLength(0)
    expect(v.events.find((e) => e.id === colleague.id)!.corrections).toHaveLength(2)
  })

  it('never says "no answers" for a check that broke off, and goes on from the last boundary', async () => {
    const sent = await importEight()
    const ok = await run('outreach.check')
    const boundary = ok.campaign.watch.checkedTo
    clock.advance(2 * HOUR)
    mail.reply(sent[0]!, 'Interested, tell me more.')
    mail.breakAt = { call: 'find', n: mail.calls.find + 3 }
    const broken = await run('outreach.check')
    expect(broken.campaign.watch).toMatchObject({ checkedTo: boundary, failures: 1 })
    expect(broken.campaign.watch.error).toContain('could not be reached')
    // What was read before the break is there already.
    expect(broken.numbers.humanMessages).toBe(1)
    clock.advance(HOUR)
    const later = await run('outreach.check')
    expect(later.campaign.watch).toMatchObject({ error: null, failures: 0, checkedTo: clock.now().toISOString() })
    expect(later.numbers.humanMessages).toBe(1)
  })

  it('warns once about lost access and reads nothing until the owner signs in again', async () => {
    await importEight()
    await call('outreach.watch', { input: { enabled: true } })
    mail.refusesPassword = true
    await t.core.services.outreach!.checkDue()
    clock.advance(DAY)
    await t.core.services.outreach!.checkDue()
    expect(told.filter((n) => n.id.startsWith('outreach-access'))).toHaveLength(1)
    expect((await view()).mailbox.state).toBe('lost')
    mail.refusesPassword = false
    await connect()
    expect(await t.core.services.outreach!.checkDue()).toBe(1)
    expect((await view()).campaign.watch.error).toBeNull()
  })

  it('makes up for a pause and for sleep with one check, and never runs two at once', async () => {
    await importEight()
    await call('outreach.watch', { input: { enabled: true, intervalHours: 2 } })
    expect(await t.core.services.outreach!.checkDue()).toBe(1)
    expect(await t.core.services.outreach!.checkDue()).toBe(0)
    await call('outreach.pause', { paused: true })
    clock.advance(3 * DAY)
    expect(await t.core.services.outreach!.checkDue()).toBe(0)
    await expect(call('outreach.check')).rejects.toMatchObject({ code: 'invalid_state' })
    await call('outreach.pause', { paused: false })
    expect(await t.core.services.outreach!.checkDue()).toBe(1)
    expect(await t.core.services.outreach!.checkDue()).toBe(0)
    await call('outreach.check')
    await expect(call('outreach.check')).rejects.toMatchObject({ code: 'busy' })
    await settled()
  })

  it('a request to stop blocks the address in every campaign of the product, not a colleague and not another product', async () => {
    const sent = await importEight()
    clock.advance(HOUR)
    mail.reply(sent[4]!, 'Please do not contact me again.')
    const v = await run('outreach.check')
    expect(v.noContact.map((n) => n.address)).toEqual(['person@echo.test'])
    const add = async (email: string, at: CampaignRef): Promise<CampaignView> => {
      const made: CampaignView = await t.core.router.call('outreach.company.save', { ...at, id: null, input: { name: 'Echo', domain: 'echo.test' } as never })
      return t.core.router.call('outreach.contact.save', { ...at, companyId: made.companies[0]!.id, input: { name: 'P', role: '', email, kind: 'personal', source: 'site' } })
    }
    const make = async (id: string): Promise<CampaignRef> => ({ productId: id, campaignId: ((await t.core.router.call('outreach.create', { productId: id, input: { title: 'Next', question: 'Q', decision: 'D' } })) as CampaignView).campaign.id })
    const next = await make(productId), card = (await add('person@echo.test', next)).companies[0]!
    expect(card.contactId).toBeNull()
    await expect(t.core.router.call('outreach.contact', { ...next, companyId: card.id, contactId: card.contacts[0]!.id, action: 'choose' })).rejects.toMatchObject({ code: 'invalid_state' })
    await expect(t.core.router.call('outreach.letters.write', { ...next, companyIds: [card.id] })).rejects.toThrow()
    const colleague = await t.core.router.call('outreach.contact.save', { ...next, companyId: card.id, input: { name: 'C', role: '', email: 'other@echo.test', kind: 'personal', source: 'site' } }) as CampaignView
    expect(colleague.companies[0]!.contactId).toBe(colleague.companies[0]!.contacts[1]!.id)
    const other = await make(seedProduct(t.core, { name: 'Other' })), free = await add('person@echo.test', other)
    expect(free.companies[0]!.contactId).not.toBeNull()
    expect(free.noContact).toEqual([])
  })

  it('reminds once after the working days of silence, and never about a company that answered', async () => {
    const sent = await importEight()
    await call('outreach.watch', { input: { enabled: true, remind: true, remindDays: 4, daysOff: ['2026-12-25'] } })
    mail.reply(sent[0]!, 'Thank you, interesting.')
    clock.set('2026-12-30T18:00:00.000Z')
    expect((await run('outreach.check')).events.filter((e) => e.source === 'reminder')).toHaveLength(0)
    clock.set('2026-12-31T18:00:00.000Z')
    const v = await run('outreach.check')
    expect(v.events.filter((e) => e.source === 'reminder')).toHaveLength(7)
    expect(told.filter((n) => n.body.includes('quiet'))).toHaveLength(1)
    clock.advance(DAY)
    expect((await run('outreach.check')).events.filter((e) => e.source === 'reminder')).toHaveLength(7)
    expect(mail.calls.addDraft).toBe(0)
  })

  it('belongs to its product alone', async () => {
    await importEight()
    const other = seedProduct(t.core, { name: 'Other' })
    for (const method of ['outreach.get', 'outreach.export', 'outreach.check'] as const) await expect(t.core.router.call(method, { productId: other, campaignId: ref.campaignId })).rejects.toMatchObject({ code: 'not_found' })
    expect(await t.core.router.call('outreach.inbox', { productId: other })).toEqual([])
  })
})

describe('the result', () => {
  const step = (companyId: string, kind: string, at: string): Promise<unknown> => call('outreach.record.save', { kind: 'step', id: null, companyId, input: { kind, at, source: 'A letter' } })
  const trial = (companyId: string, id: string | null, meetingAt: string, reason = ''): Promise<CampaignView> => call('outreach.record.save', { kind: 'trial', id, companyId, input: { action: 'Change two values', meetingAt, reason } })

  it('needs the task and the date together, and a moved meeting is no showing', async () => {
    await importEight()
    const company = (await view()).companies[0]!.id
    clock.set('2027-01-05T15:00:00.000Z')
    await step(company, 'task', '2027-01-05')
    expect((await view()).criterionResult.state).toBe('open')
    let v = await trial(company, null, '2027-01-12')
    expect(v.criterionResult).toMatchObject({ state: 'met', companies: [company] })
    expect(v.answer).toBe('met')
    clock.set('2027-01-12T20:00:00.000Z')
    await expect(trial(company, v.trials[0]!.id, '2027-01-19')).rejects.toThrow('Say why the meeting moved')
    v = await trial(company, v.trials[0]!.id, '2027-01-19', 'The client asked for another day')
    expect(v.numbers.shown).toBe(0)
    expect(v.trials[0]!.moved).toMatchObject([{ from: '2027-01-12', reason: 'The client asked for another day' }])
    expect(v.criterionResult.state).toBe('met')
    expect(v.next).toBe('confirm_shown')
    await expect(step(company, 'shown', '2027-01-19')).rejects.toThrow('has not come yet')
    clock.set('2027-01-19T20:00:00.000Z')
    await step(company, 'shown', '2027-01-19')
    expect((await view()).answer).toBe('shown')
  })

  it('says "not enough data" when the window was not read to its end, and "not met" when it was', async () => {
    await importEight()
    await run('outreach.check')
    clock.set('2027-01-10T12:00:00.000Z')
    expect((await view()).criterionResult.state).toBe('insufficient')
    const v = await run('outreach.check')
    expect(v.criterionResult.state).toBe('not_met')
    expect(v.next).toBe('decide')
  })

  it('counts two payments of one invoice as one order, and only a second paid order as a return', async () => {
    await importEight()
    const company = (await view()).companies[0]!.id
    const order = (input: object): Promise<CampaignView> => call('outreach.record.save', { kind: 'order', id: null, companyId: company, input: { title: 'Work', payer: 'Alpha', at: '2027-01-20', kind: 'paid', ...input } })
    let v = await order({ deliveredAt: '2027-01-25' })
    const pay = (orderId: string): Promise<CampaignView> => call('outreach.record.save', { kind: 'payment', id: null, companyId: null, input: { orderId, amount: 300, currency: 'usd', at: '2027-01-21' } })
    await pay(v.orders[0]!.id)
    v = await pay(v.orders[0]!.id)
    expect(v.numbers).toMatchObject({ orders: 1, payments: 2 })
    expect(v.numbers.funnel.find((r) => r.stage === 'repeat')).toMatchObject({ companies: [], records: 0 })
    await order({ title: 'A repair of ours', kind: 'own_fix' })
    v = await order({ title: 'Another project', at: '2027-02-02' })
    await pay(v.orders.at(-1)!.id)
    clock.set('2027-02-10T00:00:00.000Z')
    v = await view()
    expect(v.numbers.funnel.find((r) => r.stage === 'repeat')).toMatchObject({ companies: [company], records: 1 })
    expect(v.numbers.repeat30).toEqual({ eligible: [], repeated: [], waiting: [company] })
    clock.set('2027-03-01T00:00:00.000Z')
    expect((await view()).numbers.repeat30).toEqual({ eligible: [company], repeated: [company], waiting: [] })
  })

  it('keeps an earlier conclusion and says that it is out of date after a late answer', async () => {
    const sent = await importEight()
    await run('outreach.check')
    await expect(call('outreach.snapshot', { decision: { kind: 'continue', grounds: 'x', next: '', factor: '' } })).rejects.toThrow()
    let v: CampaignView = await call('outreach.snapshot', { decision: { kind: 'continue', grounds: 'It is early', next: 'Wait', factor: '' } })
    expect(v.stale).toBe(false)
    clock.advance(DAY)
    mail.reply(sent[2]!, 'Interested.')
    v = await run('outreach.check')
    expect(v.stale).toBe(true)
    expect(v.snapshots[0]!.numbers.repliedOf.replied).toEqual([])
    v = await call('outreach.snapshot')
    expect(v.stale).toBe(false)
    expect(v.snapshots).toHaveLength(2)
    expect(v.snapshots[0]!.decision).toMatchObject({ kind: 'continue', grounds: 'It is early' })
  })

  it('exports the campaign without a company, a person, an address or an id of the mail', async () => {
    let saved = ''
    Object.assign(t.core, { mediaTools: { save: async (source: { bytes: Buffer }) => { saved = source.bytes.toString('utf8'); return '/tmp/x.md' } } })
    await importEight()
    await run('outreach.check')
    await call('outreach.snapshot', { decision: { kind: 'change', grounds: 'Alpha Studio (person@alpha.test, Alpha Person) liked it, see alpha.test', next: 'Ask Bravo Studio', factor: 'the text', group: 'Bravo Studio' } })
    expect(await call('outreach.export')).toEqual({ path: '/tmp/x.md' })
    expect(saved).toContain('Sent, confirmed by the mailbox: 8 companies, 8 records')
    expect(saved).toContain('Company 1')
    expect(saved).not.toMatch(/alpha|bravo|person@|boris|<m\d|\bt1\b/i)
  })
})
