// What the requirements promise about letters, drafts and the working mailbox (REQ-029 to REQ-032). The mailbox is one in memory: these
// cases prove what the application does with what a mailbox answers, never how the real Gmail answers.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiMethod } from '../../shared/api'
import type { CampaignView } from '../../shared/outreach'
import { seedProduct } from '../pipeline/scheduler-seed'
import { PASSWORD, at, call, clock, connect, mail, ME, ref, run, SENT_AT, sent, settled, t, told, view, workWith, HOUR, DAY } from './outreach-fixture'
import { BODY, last, link, look, make, NAMES, plan, POSTAL, prepared, restart, SAYS, startCampaign, writers } from './outreach-mail-criteria-fixture'

beforeEach(startCampaign)
afterEach(async () => { await t.core.shutdown().catch(() => undefined) })

describe('the letters (REQ-029)', () => {
  it('gives the writer no address of the mailbox, list of people, note for the owner or secret, and keeps every version to go back to (4)', async () => {
    const letters = await prepared(2), { id } = letters[0]!
    const prompts = t.engine.calls.map((c) => c.prompt)
    for (const prompt of prompts) expect(prompt).not.toMatch(/person@|boris@|KEEPNOTE the floor|abcd efgh|100 Example/)
    expect(prompts.filter((p) => p.includes('Alpha Studio') && p.includes('Bravo Studio'))).toEqual([])
    const first = last(letters[0]!)
    expect(first).toMatchObject({ subject: 'A prototype for Alpha Studio', offerVersion: 1, origin: 'ai' })
    for (const part of ['Boris', POSTAL, (await view()).brand.optOut]) expect(first.body).toContain(part)
    await call('outreach.letters.edit', { id, input: { subject: first.subject, body: `${first.body}\n\nMine.` } })
    await run('outreach.letters.rewrite', { letterIds: [id], how: 'another' })
    const v: CampaignView = await call('outreach.letters.restore', { id, version: 1 })
    expect(v.letters[0]!.versions.map((x) => [x.n, x.origin])).toEqual([[1, 'ai'], [2, 'owner'], [3, 'ai'], [4, 'restored']])
    expect(last(v.letters[0]!)).toMatchObject({ body: first.body, approvedAt: null })
  })

  it('makes seven of eight letters more formal: each keeps its own example, person, scope, condition and end, and asks for approval again (5)', async () => {
    const before = await prepared(8), chosen = before.slice(0, 7).map((l) => l.id)
    const v = await run('outreach.letters.rewrite', { letterIds: chosen, how: 'formal' })
    expect(v.jobError).toBeNull()
    for (const [i, name] of NAMES.entries()) {
      const l = v.letters[i]!, { body } = last(l)
      if (i === 7) { expect(l).toEqual(before[7]); continue }
      expect(l.contactId).toBe(before[i]!.contactId)
      for (const part of [...SAYS(name), POSTAL, v.brand.optOut]) expect(body).toContain(part)
      expect(NAMES.filter((n) => body.includes(`${n} Studio`))).toEqual([name])
      expect(body).toContain('Dear team,')
      expect([last(l).origin, last(l).approvedAt, l.problems]).toEqual(['tone', null, []])
      expect(l.versions[0]).toEqual(before[i]!.versions[0])
    }
    expect(mail.calls.addDraft).toBe(0)
  })

  it('does not take a new tone that lost the example, the scope or the condition (5)', async () => {
    const [before] = await prepared(1)
    for (const part of SAYS('Alpha')) {
      t.engine.on('outreach.tone', () => JSON.stringify({ subject: 'A prototype for Alpha Studio', body: BODY('Alpha', 'Dear team of Alpha Studio,').replace(part, ''), statements: [] }))
      const v = await run('outreach.letters.rewrite', { letterIds: [before!.id], how: 'formal' })
      expect(v.jobError, part).not.toBeNull()
      expect(v.letters[0]).toEqual(before)
    }
  })

  it('stops a promise, an invented result, a variable, a dead demo and another company’s name with their reason, in that letter alone (6)', async () => {
    const [one, two] = await prepared(2), { subject, body } = last(one!)
    for (const [words, code] of [['It is ready within 24 hours.', 'term'], ['It raises sales by 40%.', 'fact'], ['Hello {{first_name}}.', 'variable'], ['Try the working demo: https://studio.test/gone', 'link'], ['We did this for Bravo Studio.', 'company']]) {
      const v: CampaignView = await call('outreach.letters.edit', { id: one!.id, input: { subject, body: body.replace('Which meeting', `${words}\n\nWhich meeting`) } })
      expect(v.letters[0]!.problems.map((p) => p.code), words).toContain(code)
      const rows = await plan([one!.id, two!.id])
      expect(rows.map((r) => r.action), words).toEqual(['skip', 'new'])
      expect(rows[0]!.problems.map((p) => p.code)).toContain(code)
      expect(v.letters[1]).toEqual(two)
    }
    await expect(call('outreach.drafts.save', { letterIds: [one!.id] })).rejects.toMatchObject({ code: 'invalid_state' })
    expect(mail.calls.addDraft).toBe(0)
  })

  it('lifts the stop only when both the address and the wording are back (7, 9)', async () => {
    const [one] = await prepared(1), { subject, body } = last(one!), { optOut } = (await view()).brand
    const edit = async (text: string): Promise<string[]> => ((await call('outreach.letters.edit', { id: one!.id, input: { subject, body: text } })) as CampaignView).letters[0]!.problems.map((p) => p.code)
    const bare = body.replace(POSTAL, '').replace(optOut, '')
    expect(await edit(bare)).toEqual(['postal_missing', 'opt_out_missing'])
    expect(await edit(`${bare}\n${POSTAL}`)).toEqual(['opt_out_missing'])
    expect(await edit(`${bare}\n${optOut}`)).toEqual(['postal_missing'])
    await expect(call('outreach.letters.approve', { letterIds: [one!.id] })).rejects.toMatchObject({ code: 'invalid_state' })
    expect(await edit(`${bare}\n${POSTAL}\n${optOut}`)).toEqual([])
    await call('outreach.letters.approve', { letterIds: [one!.id] })
    expect((await run('outreach.drafts.save', { letterIds: [one!.id] })).letters[0]!.draft!.state).toBe('saved')
  })

  it('neither blocks nor mentions in one product what somebody asked of another, down to the draft in Gmail (029.14, 031.13)', async () => {
    await call('outreach.block', { address: 'person@alpha.test' })
    workWith(await make(seedProduct(t.core, { name: 'Other' }), 'Theirs'))
    const [one] = await prepared(1)
    expect(one!.problems).toEqual([])
    const v = await run('outreach.drafts.save', { letterIds: [one!.id] })
    expect(v.letters[0]!.draft!.state).toBe('saved')
    expect(mail.drafts().map((d) => d.to)).toEqual([['person@alpha.test']])
    expect([v.noContact, v.earlier, v.notNow]).toEqual([[], [], []])
    expect(JSON.stringify([v, await at({ productId: ref.productId }, 'outreach.inbox'), told])).not.toMatch(/asked not|no_contact/)
  })
})

describe('the working mailbox and its drafts (REQ-030, REQ-031)', () => {
  it('stops everything and forgets the password when it is disconnected, changes nothing in the mail, and logs no secret and no word of a letter (030.7)', async () => {
    const [one] = await prepared(1)
    await run('outreach.drafts.save', { letterIds: [one!.id] })
    const letter = sent('person@bravo.test')
    await link(['bravo.test'])
    clock.advance(HOUR)
    mail.reply(letter, 'KEEPWORDS of a private answer', { subject: 'KEEPSUBJECT' })
    await run('outreach.check')
    await call('outreach.watch', { input: { enabled: true } })
    const messages = JSON.stringify(mail.messages)
    await call('outreach.mailbox.disconnect')
    expect([...t.secrets.values.values()].join()).not.toContain(PASSWORD)
    const { open } = mail.calls
    clock.advance(DAY)
    expect(await t.core.services.outreach!.checkDue()).toBe(0)
    for (const [method, args] of [['outreach.check', {}], ['outreach.drafts.save', { letterIds: [one!.id] }], ['outreach.sent.find', { input: { from: '2026-12-24', to: '2026-12-24', domains: ['alpha.test'], words: '' } }]] as [ApiMethod, object][]) await call(method, args).then(settled, () => undefined)
    expect(mail.calls.open).toBe(open)
    expect(JSON.stringify(mail.messages)).toBe(messages)
    const log = JSON.stringify(t.core.db.prepare('SELECT * FROM log_events').all())
    expect(log).toContain('disconnected')
    expect(log).not.toMatch(/abcd|KEEPWORDS|KEEPSUBJECT|person@|boris@|100 Example/)
  })

  it('says before the write what is new, changed and left out and why, to one person each, and leaves out what is not agreed or out of date (031.5)', async () => {
    const letters = await prepared(5), ids = letters.map((l) => l.id)
    await run('outreach.drafts.save', { letterIds: [ids[0]!, ids[1]!] })
    const edit = (i: number): Promise<CampaignView> => call('outreach.letters.edit', { id: ids[i], input: { subject: last(letters[i]!).subject, body: last(letters[i]!).body.replace('comes next', 'is next') } })
    await edit(0)
    await call('outreach.letters.approve', { letterIds: [ids[0]] })
    await edit(2)
    await call('outreach.block', { address: 'person@delta.test' })
    sent('person@echo.test')
    await link(['echo.test'])
    expect((await plan(ids)).map((r) => [r.company, r.to, r.action, r.reason])).toEqual([
      ['Alpha Studio', 'person@alpha.test', 'update', ''], ['Bravo Studio', 'person@bravo.test', 'same', ''], ['Charlie Studio', 'person@charlie.test', 'skip', 'This version is not approved.'],
      ['Delta Studio', 'person@delta.test', 'skip', 'This person asked not to be written to.'], ['Echo Studio', 'person@echo.test', 'skip', 'A letter to this company was sent already.']
    ])
    await run('outreach.drafts.save', { letterIds: ids })
    expect(mail.drafts().map((d) => [d.to, d.cc]).sort()).toEqual([[['person@alpha.test'], []], [['person@bravo.test'], []]])
    await call('outreach.offer', { input: { excludes: 'No code' } })
    expect((await plan([ids[1]!]))[0]).toMatchObject({ action: 'skip', reason: 'The offer changed after this version was written.' })
  })

  it('looks for the address and the wording at every new draft and every update, by hand or by tone, without a way to turn it off (031.6, 031.7)', async () => {
    const [one] = await prepared(1), { id } = one!, { optOut } = (await view()).brand, { subject, body } = last(one!)
    const refused = async (missing: string): Promise<void> => {
      const written = mail.calls.addDraft
      expect((await plan([id]))[0]).toMatchObject({ action: 'skip', problems: [{ code: missing }] })
      await expect(call('outreach.drafts.save', { letterIds: [id] })).rejects.toMatchObject({ code: 'invalid_state' })
      expect(mail.calls.addDraft).toBe(written)
    }
    const edit = (text: string): Promise<CampaignView> => call('outreach.letters.edit', { id, input: { subject, body: text } })
    await edit(body.replace(POSTAL, ''))
    await refused('postal_missing')
    await call('outreach.letters.restore', { id, version: 1 })
    await call('outreach.letters.approve', { letterIds: [id] })
    await run('outreach.drafts.save', { letterIds: [id] })
    await edit(body.replace(optOut, ''))
    await refused('opt_out_missing')
    expect(mail.drafts()[0]!.text.replace(/\s+/g, ' ')).toContain(POSTAL)
    // The owner's text of Gmail is a new version and passes the same check.
    await call('outreach.letters.restore', { id, version: 1 })
    mail.drafts()[0]!.text = mail.drafts()[0]!.text.replace(POSTAL, '')
    await run('outreach.drafts.check')
    expect(((await call('outreach.drafts.resolve', { id, decision: 'gmail' })) as CampaignView).letters[0]!.problems.map((p) => p.code)).toEqual(['postal_missing'])
    // The tone puts back what is required, and the draft waits for the approval.
    expect((await run('outreach.letters.rewrite', { letterIds: [id], how: 'formal' })).letters[0]!.problems).toEqual([])
    expect((await plan([id]))[0]).toMatchObject({ action: 'skip', reason: 'This version is not approved.' })
  })

  it('has one letter for a person of a campaign with its versions, mailbox and draft, through repeats and a restart; the next letter is an act of its own (031.14)', async () => {
    const [one] = await prepared(1), { id, companyId } = one!
    await run('outreach.drafts.save', { letterIds: [id] })
    const draftOf = (): Record<string, unknown> => JSON.parse((t.core.db.prepare('SELECT draft_json FROM outreach_letters WHERE id = ?').get(id) as { draft_json: string }).draft_json) as Record<string, unknown>
    expect(draftOf()).toMatchObject({ state: 'saved', mailbox: ME, version: 1, messageId: mail.drafts()[0]!.messageId, threadId: mail.drafts()[0]!.threadId, savedText: last(one!).body })
    let v = await run('outreach.letters.write', { companyIds: [companyId] })
    expect(v.letters.map((l) => [l.id, l.versions.length])).toEqual([[id, 2]])
    await call('outreach.letters.approve', { letterIds: [id] })
    mail.breakAt = { call: 'addDraft', n: 2, after: true }
    await run('outreach.drafts.save', { letterIds: [id] })
    await restart()
    writers()
    for (let i = 0; i < 2; i += 1) await call('outreach.drafts.save', { letterIds: [id] }).then(settled, () => undefined)
    expect(mail.drafts()).toHaveLength(1)
    expect((await view()).letters).toHaveLength(1)
    const thread = mail.drafts()[0]!.threadId
    mail.sendDraft(mail.drafts()[0]!)
    await link(['alpha.test'])
    v = await run('outreach.letters.reply', { companyId, task: 'I will send the example' })
    expect(v.letters.map((l) => l.kind)).toEqual(['first', 'reply'])
    await call('outreach.letters.approve', { letterIds: [v.letters[1]!.id] })
    await run('outreach.drafts.save', { letterIds: [v.letters[1]!.id] })
    expect(mail.drafts()).toMatchObject([{ threadId: thread, to: ['person@alpha.test'], subject: 'Re: A prototype for Alpha Studio' }])
  })

  it('keeps eight drafts through a change of tone that was approved again (031.15)', async () => {
    const ids = (await prepared(8)).map((l) => l.id)
    await run('outreach.drafts.save', { letterIds: ids })
    await run('outreach.letters.rewrite', { letterIds: ids, how: 'formal' })
    await call('outreach.letters.approve', { letterIds: ids })
    const v = await run('outreach.drafts.save', { letterIds: ids })
    expect(v.letters.map((l) => l.draft!.state)).toEqual(Array(8).fill('saved'))
    expect(mail.drafts()).toHaveLength(8)
    for (const d of mail.drafts()) for (const part of ['Dear team,', POSTAL]) expect(d.text.replace(/\s+/g, ' ')).toContain(part)
  })

  it.each([['the sender', { from: 'other@studio.test' }], ['the person', { to: ['stranger@alpha.test'] }], ['a copy', { cc: ['boss@alpha.test'] }], ['the subject', { subject: 'Other' }], ['the text', { text: 'Other words' }]])('calls a draft saved only when what is read back is the letter: %s differs (031.15)', async (_what, wrong) => {
    const [one] = await prepared(1)
    mail.onFind = () => { const [d] = mail.drafts(); if (d) Object.assign(d, wrong) }
    expect((await run('outreach.drafts.save', { letterIds: [one!.id] })).letters[0]!.draft!.state).toBe('conflict')
  })
})

describe('letters sent before (REQ-032)', () => {
  it('links what was sent in a product with nothing else in it, and a card made richer later keeps the letter (1)', async () => {
    sent('person@alpha.test', { toNames: ['Ann Bee'] })
    await connect()
    const [found] = await look(['alpha.test'])
    expect(found).toMatchObject({ to: 'person@alpha.test', state: 'new', companyId: null })
    await call('outreach.sent.link', { choices: [{ key: found!.key, companyId: null, companyName: 'Alpha Studio', group: 'first', offerVersion: null }] })
    let v = await view()
    expect(v.companies).toMatchObject([{ name: 'Alpha Studio', domain: 'alpha.test', contacts: [{ name: 'Ann Bee', email: 'person@alpha.test' }] }])
    expect(v.sends).toMatchObject([{ confirmedBy: 'provider', offerVersion: null, text: 'none' }])
    expect([v.queries, v.findings, v.options, v.offers, v.letters]).toEqual([[], [], [], [], []])
    expect([t.engine.calls.length, mail.calls.addDraft]).toEqual([0, 0])
    const [before] = v.sends
    await call('outreach.company.save', { id: v.companies[0]!.id, input: { name: 'Alpha Studio LLC', domain: 'alphalabs.test', otherDomains: ['alpha.test'], signal: 'A selector', signalUrl: 'https://alpha.test/work' } })
    await call('outreach.contact.save', { companyId: v.companies[0]!.id, input: { id: v.companies[0]!.contacts[0]!.id, name: 'Ann Bee', role: 'Owner', email: 'ann@alpha.test', kind: 'personal', source: 'site' } })
    await call('outreach.offer', { input: { promise: 'p', action: 'a' } })
    v = await view()
    expect(v.sends).toEqual([before])
    expect(v.sends[0]!.to).toBe('person@alpha.test')
  })

  it('keeps the mailbox, both addresses, the moment, the subject and every id of a letter, and leaves a missing id empty (4)', async () => {
    const whole = sent('person@alpha.test', { gmailId: '1855' })
    sent('person@bravo.test', { gmailId: null, threadId: null, messageId: null })
    await connect()
    expect((await look(['alpha.test', 'bravo.test'])).map((f) => [f.hasMessageId, f.hasThread])).toEqual([[true, true], [false, false]])
    const { sends } = await link(['alpha.test', 'bravo.test'])
    expect(sends[0]).toMatchObject({ mailbox: ME, from: ME, to: 'person@alpha.test', sentAt: SENT_AT, subject: 'To person@alpha.test', messageId: whole.messageId, threadId: whole.threadId, gmailId: '1855', offerVersion: null })
    expect(sends[1]).toMatchObject({ to: 'person@bravo.test', messageId: null, threadId: null, gmailId: null })
    // The same letter without any id is still known when it is looked for again.
    expect((await look(['bravo.test']))[0]!.state).toBe('linked')
  })

  it('takes neither a draft, its absence nor a word of the owner for a letter sent, and shows a doubtful match before it is linked (5)', async () => {
    const letters = await prepared(3), ids = letters.map((l) => l.id)
    await run('outreach.drafts.save', { letterIds: ids })
    expect((await view()).numbers.letters).toBe(0)
    const [a, b] = mail.drafts()
    a!.area = 'trash'
    let v = await run('outreach.drafts.check')
    expect([v.letters[0]!.draft!.state, v.numbers.letters]).toEqual(['missing', 0])
    v = await call('outreach.sent.owner', { input: { companyId: letters[0]!.companyId, at: '2026-12-24', basis: 'I sent it from the phone' } })
    expect([v.numbers.letters, v.numbers.ownerSaid]).toEqual([0, 1])
    expect(v.sends[0]).toMatchObject({ confirmedBy: 'owner', basis: 'I sent it from the phone', messageId: null })
    await expect(call('outreach.sent.owner', { input: { companyId: letters[0]!.companyId, at: '2026-12-24', basis: '' } })).rejects.toMatchObject({ code: 'invalid_input' })
    // Changed words, another person and several people at once: each says so before anything is linked.
    b!.text = b!.text.replace('free of charge', 'KEEPCHANGED terms')
    mail.sendDraft(b!)
    sent('stranger@charlie.test')
    sent('person@charlie.test', { cc: ['boss@charlie.test'] })
    const found = await look(['bravo.test', 'charlie.test'])
    expect(found.map((f) => [f.to, f.state, f.text]).sort()).toEqual([['person@bravo.test', 'match', 'changed'], ['person@charlie.test', 'several', 'changed'], ['stranger@charlie.test', 'other_recipient', 'changed']])
    v = await link(['bravo.test'])
    const send = v.sends.find((s) => s.to === 'person@bravo.test')!
    expect(send).toMatchObject({ text: 'changed', offerVersion: null })
    expect(last(v.letters[1]!).body).toContain('free of charge')
    expect(JSON.stringify([t.core.db.prepare('SELECT * FROM outreach_sends').all(), v])).not.toContain('KEEPCHANGED')
  })

  it('makes one letter of a draft that was sent and of any number of imports, and no new company of a reminder in the thread (6)', async () => {
    const [one] = await prepared(1)
    await run('outreach.drafts.save', { letterIds: [one!.id] })
    const draft = mail.drafts()[0]!
    mail.sendDraft(draft)
    let v = await run('outreach.drafts.check')
    expect(v.letters[0]!.draft!.state).toBe('sent')
    await link(['alpha.test'])
    v = await link(['alpha.test'])
    expect(v.sends).toMatchObject([{ messageId: draft.messageId, text: 'same', offerVersion: 1, letterVersion: 1 }])
    sent('person@alpha.test', { threadId: draft.threadId, subject: 'Re: A prototype', at: '2026-12-24T17:59:00.000Z' })
    clock.advance(HOUR)
    v = await link(['alpha.test'])
    expect(v.numbers).toMatchObject({ companies: 1, letters: 2, repliedOf: { sent: [one!.companyId] } })
  })
})
