// What the requirements promise about the result (REQ-036, REQ-037). The mailbox is one in memory: these
// cases prove what the application does with what a mailbox answers, never how the real Gmail answers.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CampaignView } from '../../shared/outreach'
import { costOf } from '../../shared/outreach-metrics'
import { call, clock, mail, run, sent, t, view, HOUR, DAY, save } from './outreach-fixture'
import { label, link, linked, prepared, startCampaign } from './outreach-mail-criteria-fixture'

beforeEach(startCampaign)
afterEach(async () => { await t.core.shutdown().catch(() => undefined) })

describe('the result (REQ-036, REQ-037)', () => {
  it('keeps every event with its day and source, and takes a link that was sent for no showing (036.2)', async () => {
    const { ids } = await linked(1), kinds = ['asked_example', 'task', 'agreed', 'handed_over', 'rule_changed', 'estimate_asked', 'cancelled', 'moved', 'refused', 'unknown']
    for (const kind of kinds) await save('step', ids[0]!, { kind, at: '2026-12-24', source: `source of ${kind}`, note: `note of ${kind}` })
    let v = await view()
    expect(v.steps.map((s) => [s.kind, s.at, s.source, s.note])).toEqual(kinds.map((k) => [k, '2026-12-24', `source of ${k}`, `note of ${k}`]))
    expect(v.numbers.shown).toBe(0)
    for (const input of [{ kind: 'task', at: '', source: 'x' }, { kind: 'task', at: '2026-12-24', source: '' }]) await expect(save('step', ids[0]!, input)).rejects.toMatchObject({ code: 'invalid_input' })
    v = await save('step', ids[0]!, { kind: 'shown', at: '2026-12-24', source: 'They told me on a call', note: '' })
    expect(v.numbers.shown).toBe(1)
    v = await save('order', ids[0]!, { title: 'Work', payer: 'Alpha', kind: 'paid', at: '2026-12-24' })
    expect([v.numbers.orders, v.numbers.payments]).toEqual([0, 0])
    v = await save('payment', null, { orderId: v.orders[0]!.id, amount: 300, currency: 'usd', at: '2026-12-24' })
    expect([v.numbers.orders, v.numbers.payments]).toEqual([1, 1])
    await call('outreach.close')
    clock.advance(89 * DAY)
    expect((await view()).steps).toHaveLength(11)
  })

  it('counts companies once in every stage and their records apart, over the companies that were written to (036.3)', async () => {
    const { letters, ids } = await linked(4)
    sent('person@alpha.test', { at: '2026-12-24T17:40:00.000Z' })
    await link(['alpha.test'])
    clock.advance(HOUR)
    mail.reply(letters[0]!, 'Interesting.')
    mail.reply(letters[0]!, 'And one more thing?')
    mail.reply(letters[1]!, 'Automatic.', { headers: { 'auto-submitted': 'auto-replied' } })
    mail.bounce(letters[2]!, 'failed')
    await run('outreach.check')
    await save('trial', ids[0]!, { action: 'One', project: 'Mill', meetingAt: '2026-12-30', confirmed: true })
    const v = await save('trial', ids[0]!, { action: 'Two', project: 'Lathe', meetingAt: '2026-12-31', confirmed: true })
    expect(v.numbers).toMatchObject({ letters: 5, humanMessages: 2, autoReplies: 1, bounced: 1, tasks: 2 })
    expect(v.numbers.repliedOf.replied).toEqual([ids[0]])
    expect(v.numbers.repliedOf.sent.sort()).toEqual([...ids].sort())
    expect(v.numbers.funnel.map((r) => [r.stage, r.companies.length, r.records])).toEqual([['sent', 4, 5], ['replied', 1, 2], ['task', 1, 2], ['shown', 0, 0], ['paid', 0, 0], ['repeat', 0, 0]])
  })

  it('calls only another paid order of the same payer a return, and counts the share of 30 days over whole windows alone (036.4)', async () => {
    const { ids } = await linked(3)
    const order = async (i: number, input: object, ...paid: string[]): Promise<CampaignView> => {
      let v = await save('order', ids[i]!, { title: 'Work', payer: `Payer ${i}`, project: 'Site', kind: 'paid', at: '2026-12-01', deliveredAt: '', ...input })
      const orderId = v.orders.at(-1)!.id
      for (const kind of paid) v = await save('payment', null, { orderId, amount: 100, at: '2026-12-01', kind })
      return v
    }
    const back = (v: CampaignView): [number, number] => { const r = v.numbers.funnel.find((x) => x.stage === 'repeat')!; return [r.companies.length, r.records] }
    expect(back(await order(0, { deliveredAt: '2026-12-02' }, 'payment', 'payment'))).toEqual([0, 0])
    expect(back(await order(0, { kind: 'own_fix' }, 'payment'))).toEqual([0, 0])
    expect(back(await order(0, { kind: 'trial' }, 'trial_charge'))).toEqual([0, 0])
    expect(back(await order(0, { kind: 'estimate' }))).toEqual([0, 0])
    expect(back(await order(0, { at: '2026-12-10' }))).toEqual([0, 0])
    const v = await order(0, { at: '2026-12-15', project: 'Another project' }, 'payment')
    expect(back(v)).toEqual([1, 1])
    expect(v.orders.map((o) => o.project)).toEqual([...Array(5).fill('Site'), 'Another project'])
    await order(1, { deliveredAt: '2026-12-02' }, 'payment')
    await order(2, { deliveredAt: '2026-12-20' }, 'payment')
    expect((await view()).numbers.repeat30).toEqual({ eligible: [], repeated: [], waiting: ids })
    clock.set('2027-01-05T12:00:00.000Z')
    expect((await view()).numbers.repeat30).toEqual({ eligible: [ids[0], ids[1]], repeated: [ids[0]], waiting: [ids[2]] })
  })

  it('tells a fact, an estimate and the unknown of every cost apart, and never takes the unknown for nothing (036.20)', async () => {
    const f = (value: number, basis = 'fact'): object => ({ value, basis }), parts = ['acquisition', 'onboarding', 'clarification', 'review', 'rework']
    const minutes = Object.fromEntries(parts.map((p, i) => [p, i === 0 ? f(30, 'estimate') : f(6)]))
    let v = await save('cost', null, { task: 'Selector', currency: 'eur', revenue: f(100), machine: f(2), fixes: f(3), minutes, hourRate: 60, human: true })
    expect(v.costs[0]).toMatchObject({ currency: 'EUR', minutes: { acquisition: { value: 30, basis: 'estimate' }, review: { value: 6, basis: 'fact' } }, human: true })
    expect(costOf(v.costs[0]!)).toEqual({ before: 95, time: 54, after: 41, minutes: 54, estimated: true })
    v = await save('cost', null, { task: 'Machine alone', revenue: f(10), machine: f(1), fixes: { value: 5, basis: 'unknown' }, minutes: {}, hourRate: 60, human: false })
    expect(v.costs[1]).toMatchObject({ human: false, fixes: { value: null, basis: 'unknown' }, minutes: { review: { value: null, basis: 'unknown' } } })
    expect(costOf(v.costs[1]!)).toMatchObject({ before: null, time: null, after: null })
    // A real payment and a trial charge are two kinds of record.
    await linked(1)
    v = await save('order', (await view()).companies[0]!.id, { title: 'Work', payer: 'A', kind: 'trial', at: '2026-12-24' })
    v = await save('payment', null, { orderId: v.orders[0]!.id, amount: 6, at: '2026-12-24', kind: 'trial_charge' })
    expect([v.payments[0]!.kind, v.numbers.payments, v.numbers.orders]).toEqual(['trial_charge', 0, 0])
  })

  it('freezes in a conclusion when and what was read, whom it is about, the versions, the groups, the gaps and the criterion (037.1)', async () => {
    mail.missing = ['spam']
    await call('outreach.update', { input: { companyType: 'Web agencies', buyerRole: 'Owner', geography: 'Texas' } })
    const [one] = await prepared(1)
    await run('outreach.drafts.save', { letterIds: [one!.id] })
    mail.sendDraft(mail.drafts()[0]!)
    sent('person@bravo.test')
    await link(['alpha.test', 'bravo.test'])
    await call('outreach.company.save', { id: null, input: { name: 'Left out', domain: 'out.test' } })
    await call('outreach.company.decide', { id: (await view()).companies.at(-1)!.id, group: 'excluded', reason: 'Too small' })
    t.engine.on('outreach.search', () => JSON.stringify({ findings: [{ url: 'https://forum.test/a', title: 'A', sourceType: 'discussion', summary: 'They pay.', facts: ['paid'], stance: 'for', read: 'full' }, { url: 'https://forum.test/b', title: 'B', sourceType: 'discussion', summary: 'They do not.', facts: ['refused'], stance: 'against', read: 'full' }] }))
    await save('query', null, { query: 'q' })
    await run('outreach.search')
    clock.advance(HOUR)
    const v = await run('outreach.check'), s = ((await call('outreach.snapshot')) as CampaignView).snapshots[0]!
    expect(s).toMatchObject({
      createdAt: clock.now().toISOString(), checkedFrom: v.campaign.watch.checkedFrom, checkedTo: clock.now().toISOString(), missing: v.mailbox.missing, segment: 'Web agencies, Owner, Texas', offerVersions: [1], letters: { versions: [1], changed: 0, none: 1 },
      groups: { first: 2, excluded: 1 }, criterion: { event: 'task_and_meeting', windowDays: 14 }, observations: [{ url: 'https://forum.test/a', stance: 'for' }, { url: 'https://forum.test/b', stance: 'against' }], numbers: { humanMessages: 0, payments: 0, tasks: 0 }
    })
    expect(s.missing).toHaveLength(1)
    await call('outreach.close')
    clock.advance(91 * DAY)
    expect((await view()).snapshots).toEqual([])
  })

  it('proposes the next step by what is known, and one factor with a group to compare for the next test (037.5)', async () => {
    const { letters, ids } = await linked(2)
    clock.advance(HOUR)
    mail.reply(letters[0]!, 'Sounds interesting.')
    let v = await run('outreach.check')
    expect([v.answer, v.next]).toEqual(['interest', 'ask_rule'])
    v = await save('trial', ids[0]!, { action: 'Change two values', meetingAt: '2026-12-26', confirmed: true })
    expect(v.next).toBe('confirm_shown')
    clock.set('2026-12-27T12:00:00.000Z')
    expect((await save('step', ids[0]!, { kind: 'shown', at: '2026-12-26', source: 'A call' })).next).toBe('next_task')
    for (const more of [{ factor: '', group: 'Agencies in Texas' }, { factor: 'The offer', group: '' }]) await expect(call('outreach.snapshot', { decision: { kind: 'change', grounds: 'g', next: 'n', ...more } })).rejects.toMatchObject({ code: 'invalid_input' })
    expect(((await call('outreach.export.text')) as { text: string }).text).toContain('One case shows no cause')
  })

  it('goes out of date after a late answer, a corrected label and a payment, keeps every conclusion, and changes neither the brand, the letters nor the schedule (037.7)', async () => {
    const { letters, ids } = await linked(2)
    await call('outreach.brand', { input: { description: 'Prototypes', site: 'https://studio.test' } })
    await call('outreach.watch', { input: { enabled: true } })
    await run('outreach.check')
    const decision = { kind: 'continue', grounds: 'It is early', next: 'Wait', factor: '' }, same = (w: CampaignView): unknown => [w.brand, w.letters, w.sends, w.campaign.watch.intervalHours, w.campaign.watch.enabled]
    let v: CampaignView = await call('outreach.snapshot', { decision })
    const kept = structuredClone(v.snapshots[0]), before = same(v)
    const late: (() => Promise<CampaignView>)[] = [
      async () => { clock.advance(20 * DAY); mail.reply(letters[0]!, 'Interesting.'); return run('outreach.check') },
      async () => label((await view()).events[0]!.id, ['refusal']),
      async () => { const w = await save('order', ids[0]!, { title: 'Work', payer: 'A', kind: 'paid', at: '2027-01-02' }); await call('outreach.snapshot'); return save('payment', null, { orderId: w.orders[0]!.id, amount: 1, at: '2027-01-02' }) }
    ]
    for (const [i, change] of late.entries()) {
      v = await change()
      expect(v.stale, String(i)).toBe(true)
      expect(v.snapshots[0]).toEqual(kept)
      expect(same(v)).toEqual(before)
      v = await call('outreach.snapshot')
      expect(v.stale).toBe(false)
    }
    expect(v.snapshots).toHaveLength(5)
    expect(v.snapshots[0]!.decision).toMatchObject(decision)
    expect(t.engine.calls).toHaveLength(0)
  })

  /** A campaign with something of every kind that must not leave it, typed by the owner, told by the AI or received by mail. */
  async function full(): Promise<void> {
    const [one] = await prepared(1), { companyId } = one!
    await call('outreach.brand', { input: { founder: 'Boris Founder' } })
    await run('outreach.drafts.save', { letterIds: [one!.id] })
    mail.sendDraft(mail.drafts()[0]!)
    await link(['alpha.test'])
    const { contacts } = (await view()).companies[0]!
    await call('outreach.company.save', { id: companyId, input: { name: 'Alpha Studio', domain: 'alpha.test', client: 'Esco Tools', project: 'Millhog', signal: 'KEEPNOTE signal', risk: 'KEEPNOTE risk', unknown: 'KEEPNOTE unknown' } })
    await call('outreach.contact.save', { companyId, input: { id: contacts[0]!.id, name: 'Ann Weeks', role: 'KEEPNOTE role', email: 'person@alpha.test', kind: 'personal', source: 'https://alpha.test/team' } })
    clock.advance(HOUR)
    mail.reply(mail.messages.find((m) => m.area === 'sent')!, 'KEEPMAIL words of the answer', { subject: 'KEEPMAIL subject' })
    await run('outreach.check')
    await save('step', companyId, { kind: 'shown', at: '2026-12-24', source: 'KEEPNOTE source', note: 'KEEPNOTE note' })
    await save('trial', companyId, { action: 'KEEPNOTE action', project: 'Drill line', meetingAt: '2026-12-30', confirmed: true })
    await save('order', companyId, { title: 'KEEPNOTE order', payer: 'Payer House', project: 'Lathe shop', kind: 'paid', at: '2026-12-24' })
    const page = (url: string, summary = 'They pay for prototypes.', more: object = {}): object => ({ url, title: 'KEEPNOTE title', sourceType: 'discussion', summary, facts: ['paid'], stance: 'for', read: 'full', authorRole: 'KEEPNOTE author', ...more })
    const pages = [
      page('https://forum.test/a', 'Ann Weeks of Alpha Studio did it for Esco Tools.'), page('https://magazine.test/b', 'They do not pay.', { stance: 'against', read: 'partial' }), page('https://alpha.test/work'), page('https://docs.google.com/document/d/KEEPLINK'),
      page('https://share.test/x?token=KEEPLINK'), page('http://localhost:3000/KEEPLINK'), page('https://catalog.test/profile/alpha-studio'), page('https://catalog.test/case/esco_tools'), page('https://catalog.test/people/Ann%20Weeks'), page('https://catalog.test/find?mail=someone@else.test')
    ]
    let from = 0
    t.engine.on('outreach.search', () => JSON.stringify({ findings: pages.slice(from, (from += 5)) }))
    await save('query', null, { query: 'KEEPNOTE query' })
    const { queries } = await run('outreach.search')
    await run('outreach.search', { queryIds: [queries[0]!.id] })
    // The ones the name of a company, a client or a person stands in are kept as findings: the export has to leave them out itself.
    const kept = (await view()).findings.map((f) => f.url).join(' ')
    for (const part of ['forum.test', 'magazine.test', 'alpha.test/work', 'profile/alpha-studio', 'case/esco_tools', 'Weeks']) expect(kept).toContain(part)
  }
  const HIDDEN = /KEEP|alpha|ann\b|weeks|person@|someone@|boris|founder|esco|millhog|drill line|payer house|lathe|100 example|google|localhost|token|18c2f0aa|abcd efgh|sk-/i

  it('exports the method, the day, the figures, the public links, the limits and the decision, and nothing of a person, a mail, an end client or a secret (037.15)', async () => {
    mail.missing = ['spam']
    await full()
    const { messageId } = (await view()).sends[0]!
    const grounds = `Ann of Alpha Studio, person@alpha.test, 100 Example Street, liked it for Esco Tools and Millhog. Mail 18c2f0aa11bb22cc ${messageId}, see https://mail.google.com/mail/u/0/#all/18c2f0aa11bb22cc. Payer House pays for the Lathe shop, the Drill line waits.`
    await call('outreach.snapshot', { decision: { kind: 'change', grounds, next: 'The password: sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789', factor: 'The offer', group: 'Agencies like Alpha Studio' } })
    const { text } = await call('outreach.export.text') as { text: string }
    for (const words of [
      '# Pilot', 'Date: 2026-12-24', 'Will an agency give a task?', '## Method', 'Mail read from 2026-12-24 to 2026-12-24; not read: Spam', 'Criterion: task and meeting, at least 1 in 14 days', '## Figures', 'Sent, confirmed by the mailbox: 1 companies, 1 records', 'Answered: 1 companies, 1 records', 'delivery of the rest is not known',
      '## Public observations', '- (for) [person] of Company 1 did it for [client]. [forum.test](https://forum.test/a)', '- (against) They do not pay. [magazine.test](https://magazine.test/b) (read in part)', 'One case shows no cause', '## Decision', 'change, 2026-12-24', 'The one change: The offer; compared with: Agencies like Company 1', 'Next: [removed]'
    ]) expect(text).toContain(words)
    expect(text).not.toMatch(HIDDEN)
    expect(text).not.toContain(messageId!.replace(/[<>]/g, ''))
  })

  it('exports of a cleaned campaign only what it still holds (037.15)', async () => {
    await full()
    await call('outreach.update', { input: { title: 'Pilot with Alpha Studio' } })
    await call('outreach.snapshot', { decision: { kind: 'stop', grounds: 'KEEPNOTE grounds', next: 'n', factor: '' } })
    await call('outreach.close')
    await call('outreach.clean')
    const { text } = await call('outreach.export.text') as { text: string }, { aggregate } = (await view()).campaign
    for (const words of ['# Pilot with Company 1', 'Date: 2026-12-24', `- Letters sent: ${aggregate!.letters}`, `- Companies that answered: ${aggregate!.replied}`, `- Showings: ${aggregate!.shown}`, '- Decision: stop', 'can no longer be checked against their sources']) expect(text).toContain(words)
    expect(text).not.toMatch(HIDDEN)
    expect(text).not.toMatch(/https?:|## Public observations|## Decision/)
  })

  it('writes a file only where the owner chose one, with what was shown, and none when the choice is called off (037.15)', async () => {
    const asked: { text: string; name: string }[] = []
    let chosen: string | null = null
    Object.assign(t.core, { mediaTools: { save: async (source: { bytes: Buffer }, name: string) => { asked.push({ text: source.bytes.toString('utf8'), name }); return chosen } } })
    await linked(1)
    await call('outreach.snapshot', { decision: { kind: 'continue', grounds: 'g', next: 'n', factor: '' } })
    const { text } = await call('outreach.export.text') as { text: string }
    expect(asked).toEqual([])
    expect(await call('outreach.export')).toEqual({ path: null })
    chosen = '/brand/campaign.md'
    expect(await call('outreach.export')).toEqual({ path: chosen })
    expect(asked).toEqual([{ text, name: 'campaign-2026-12-24.md' }, { text, name: 'campaign-2026-12-24.md' }])
  })
})
