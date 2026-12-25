import { beforeEach, describe, expect, it } from 'vitest'
import type { CampaignView } from '../../shared/outreach'
import { call, mail, ME, run, t, view } from './outreach-fixture'
import { AGENCIES, BODY, connect, importEight, startCampaign } from './outreach-eight-fixture'

beforeEach(startCampaign)

describe('letters and drafts', () => {
  const OFFER = { promise: 'One working function to show a client', action: 'Name the next meeting', includes: 'Invented data', confirmed: '', internal: 'We can go down to $6' }
  async function ready(): Promise<CampaignView> {
    t.engine.on('outreach.letters', (task) => { const name = AGENCIES.find((a) => task.prompt.includes(a.name))!.name; return JSON.stringify({ subject: `Prototype for ${name}`, body: BODY(name), facts: [{ text: 'It shows a main tool and a spare one', source: 'brand' }], reasons: { useful: 'u', now: 'n', never: 'x', ask: 'a' } }) })
    t.engine.on('outreach.tone', (task) => { const name = AGENCIES.find((a) => task.prompt.includes(a.name))!.name; return JSON.stringify({ subject: `Prototype for ${name}`, body: BODY(name, 'I was particularly interested in it. '), statements: [{ index: 0, text: 'It shows a main tool and a spare one' }] }) })
    await connect()
    await call('outreach.offer', { input: OFFER })
    await call('outreach.brand', { input: { publicName: 'FairBuild', founder: 'Boris', signature: 'Sincerely,\nBoris', sender: ME, site: 'https://studio.test' } })
    for (const a of AGENCIES) {
      const v: CampaignView = await call('outreach.company.save', { id: null, input: { name: a.name, domain: a.domain, signal: 'A selector', signalUrl: `https://${a.domain}/work` } })
      const company = v.companies.at(-1)!
      const w: CampaignView = await call('outreach.contact.save', { companyId: company.id, input: { name: a.person, role: 'Owner', email: a.email, kind: 'personal', source: `https://${a.domain}/team` } })
      await call('outreach.contact', { companyId: company.id, contactId: w.companies.at(-1)!.contactId, action: 'confirm' })
      await call('outreach.company.decide', { id: company.id, group: 'first', reason: '' })
    }
    return run('outreach.letters.write', { companyIds: (await view()).companies.map((c) => c.id) })
  }
  const ids = (v: CampaignView): string[] => v.letters.map((l) => l.id)
  const postal = (): Promise<unknown> => call('outreach.brand', { input: { postal: 'FairBuild, 100 Example Street, Example City' } })
  async function eightDrafts(): Promise<CampaignView> {
    let v = await ready()
    await postal()
    v = await call('outreach.letters.complete', { letterIds: ids(v) })
    v = await call('outreach.letters.approve', { letterIds: ids(v) })
    await call('outreach.mailbox.drafts', { enabled: true })
    return run('outreach.drafts.save', { letterIds: ids(v) })
  }

  it('writes a letter for each, and gives the model no address, no internal note and no secret', async () => {
    const v = await ready()
    expect(v.jobError).toBeNull()
    expect(v.letters).toHaveLength(8)
    const prompts = t.engine.calls.map((c) => c.prompt).join('\n')
    expect(prompts).not.toMatch(/person@|boris@|\$6|abcd|100 Example/)
    // Without a postal address nothing can become a draft, and the reason is said.
    expect(v.letters.every((l) => l.problems.map((p) => p.code).join() === 'no_postal')).toBe(true)
    await expect(call('outreach.letters.approve', { letterIds: ids(v) })).rejects.toMatchObject({ code: 'invalid_state' })
    await postal()
    expect((await view()).letters.every((l) => l.problems.map((p) => p.code).join() === 'postal_missing')).toBe(true)
  })

  it('lets the words of the owner lead an answer: they are instructions there, and a source of their own', async () => {
    await importEight()
    const company = (await view()).companies[0]!
    let prompt = ''
    t.engine.on('outreach.letters', (task) => { prompt = task.prompt; return JSON.stringify({ subject: 'Example', body: 'Hello, I will send you an example tomorrow. Which idea would you like to show?', facts: [{ text: 'I will send you an example tomorrow.', source: 'owner' }], reasons: { useful: 'u', now: 'n', never: 'x', ask: 'a' } }) })
    const v = await run('outreach.letters.reply', { companyId: company.id, task: 'Пришлю пример завтра' })
    expect(prompt).toContain("the owner's own instructions")
    expect(v.letters.at(-1)).toMatchObject({ kind: 'reply', facts: [{ source: 'owner', confirmed: true }] })
  })

  it('needs the separate choice to write drafts, then writes eight and reads each again', async () => {
    let v = await ready()
    await postal()
    v = await call('outreach.letters.complete', { letterIds: ids(v) })
    v = await call('outreach.letters.approve', { letterIds: ids(v) })
    await expect(call('outreach.drafts.save', { letterIds: ids(v) })).rejects.toThrow('Writing drafts is off')
    expect(mail.calls.addDraft).toBe(0)
    await call('outreach.mailbox.drafts', { enabled: true })
    v = await run('outreach.drafts.save', { letterIds: ids(v) })
    expect(v.jobError).toBeNull()
    expect(v.letters.map((l) => l.draft?.state)).toEqual(Array(8).fill('saved'))
    expect(mail.drafts()).toHaveLength(8)
    expect(mail.drafts()[0]!.text.replace(/\s+/g, ' ')).toContain('100 Example Street, Example City')
    expect(mail.drafts().every((d) => d.to.length === 1 && d.cc.length === 0)).toBe(true)
  })

  it('a more formal tone needs approval again and leaves eight drafts, not sixteen', async () => {
    let v = await eightDrafts()
    v = await run('outreach.letters.rewrite', { letterIds: ids(v), how: 'formal' })
    expect(v.jobError).toBeNull()
    expect(v.letters.every((l) => l.versions.at(-1)!.origin === 'tone' && l.versions.at(-1)!.approvedAt === null && l.problems.length === 0)).toBe(true)
    const plan = await call('outreach.drafts.plan', { letterIds: ids(v) }) as { action: string; reason: string }[]
    expect(plan.every((r) => r.action === 'skip' && r.reason === 'This version is not approved.')).toBe(true)
    await call('outreach.letters.approve', { letterIds: ids(v) })
    v = await run('outreach.drafts.save', { letterIds: ids(v) })
    expect(mail.drafts()).toHaveLength(8)
    expect(mail.drafts().every((d) => d.text.includes('particularly'))).toBe(true)
    expect(v.letters.every((l) => l.draft?.state === 'saved' && l.draft.version === l.versions.at(-1)!.n)).toBe(true)
  })

  it('never writes over a text changed in Gmail until the owner decides, and only for that letter', async () => {
    let v = await eightDrafts()
    const mine = mail.drafts()[0]!
    // Gmail gives an edited draft a new id and keeps its thread.
    Object.assign(mine, { text: mine.text.replace('free of charge', 'after a short call'), messageId: '<edited@mail.gmail.com>' })
    mail.put('drafts', { from: ME, to: ['stranger@example.org'], subject: mine.subject, text: 'Somebody else\'s draft' })
    for (const id of ids(v)) await call('outreach.letters.edit', { id, input: { subject: v.letters.find((l) => l.id === id)!.versions.at(-1)!.subject, body: v.letters.find((l) => l.id === id)!.versions.at(-1)!.body.replace('comes next?', 'is next?') } })
    await call('outreach.letters.approve', { letterIds: ids(v) })
    v = await run('outreach.drafts.save', { letterIds: ids(v) })
    expect(v.letters.map((l) => l.draft?.state)).toEqual(['conflict', ...Array(7).fill('saved')])
    expect(mine.text).toContain('after a short call')
    const id = ids(v)[0]!
    const compared = await call('outreach.drafts.compare', { id }) as { found: boolean; lines: { kind: string; text: string }[] }
    expect(compared.found).toBe(true)
    expect(compared.lines.some((l) => l.kind === 'other' && l.text.includes('after a short'))).toBe(true)
    v = await call('outreach.drafts.resolve', { id, decision: 'mine' })
    expect(v.letters[0]!.draft).toMatchObject({ state: 'saved' })
    expect(mail.drafts()).toHaveLength(9)
    expect(mail.drafts().some((d) => d.text === 'Somebody else\'s draft')).toBe(true)
  })

  it('takes the text of Gmail as a new version when the owner says so', async () => {
    await eightDrafts()
    mail.drafts()[0]!.text = mail.drafts()[0]!.text.replace('free of charge', 'after a short call')
    let v = await run('outreach.drafts.check')
    expect(v.letters[0]!.draft!.state).toBe('conflict')
    v = await call('outreach.drafts.resolve', { id: ids(v)[0], decision: 'gmail' })
    expect(v.letters[0]!.versions.at(-1)).toMatchObject({ origin: 'gmail', approvedAt: null })
    expect(v.letters[0]!.draft).toMatchObject({ state: 'saved' })
  })

  it('looks for the lost attempt before it writes again: a broken connection makes no second draft', async () => {
    let v = await ready()
    await postal()
    v = await call('outreach.letters.complete', { letterIds: ids(v) })
    await call('outreach.letters.approve', { letterIds: ids(v) })
    await call('outreach.mailbox.drafts', { enabled: true })
    mail.breakAt = { call: 'addDraft', n: 7, after: true }
    v = await run('outreach.drafts.save', { letterIds: ids(v) })
    expect(v.letters.map((l) => l.draft?.state)).toEqual([...Array(6).fill('saved'), 'unknown', undefined])
    expect(mail.drafts()).toHaveLength(7)
    v = await run('outreach.drafts.save', { letterIds: ids(v) })
    expect(v.letters.map((l) => l.draft?.state)).toEqual(Array(8).fill('saved'))
    expect(mail.drafts()).toHaveLength(8)
    // And one that really was not written is written once.
    v = await run('outreach.letters.rewrite', { letterIds: ids(v), how: 'formal' })
    await call('outreach.letters.approve', { letterIds: ids(v) })
    mail.breakAt = { call: 'addDraft', n: mail.calls.addDraft + 1 }
    await run('outreach.drafts.save', { letterIds: ids(v) })
    v = await run('outreach.drafts.save', { letterIds: ids(v) })
    expect(v.letters.map((l) => l.draft?.state)).toEqual(Array(8).fill('saved'))
    expect(mail.drafts()).toHaveLength(8)
    expect(mail.drafts().every((d) => d.text.includes('particularly'))).toBe(true)
  })

  it('does not bring back a letter a person sent, nor one that is gone', async () => {
    let v = await eightDrafts()
    const [first, second] = mail.drafts()
    mail.sendDraft(first!)
    second!.area = 'trash'
    v = await run('outreach.letters.rewrite', { letterIds: ids(v), how: 'formal' })
    await call('outreach.letters.approve', { letterIds: ids(v) })
    v = await run('outreach.drafts.save', { letterIds: ids(v) })
    expect(v.letters.map((l) => l.draft?.state)).toEqual(['sent', 'missing', ...Array(6).fill('saved')])
    expect(mail.drafts()).toHaveLength(6)
    v = await call('outreach.drafts.resolve', { id: ids(v)[1], decision: 'gone' })
    v = await run('outreach.drafts.save', { letterIds: ids(v) })
    expect(v.letters[1]!.draft?.state).toBe('saved')
    expect(mail.drafts()).toHaveLength(7)
  })

  it('stops the batch when the mailbox is changed in the middle, and keeps what was verified', async () => {
    let v = await ready()
    await postal()
    v = await call('outreach.letters.complete', { letterIds: ids(v) })
    await call('outreach.letters.approve', { letterIds: ids(v) })
    await call('outreach.mailbox.drafts', { enabled: true })
    mail.onFind = async () => { if (mail.calls.addDraft === 3) { mail.onFind = null; await call('outreach.mailbox.drafts', { enabled: false }) } }
    v = await run('outreach.drafts.save', { letterIds: ids(v) })
    expect(v.letters.filter((l) => l.draft?.state === 'saved')).toHaveLength(3)
    expect(mail.calls.addDraft).toBe(3)
  })

  it('skips a person who asked to stop and says why', async () => {
    let v = await ready()
    await postal()
    v = await call('outreach.letters.complete', { letterIds: ids(v) })
    await call('outreach.letters.approve', { letterIds: ids(v) })
    await call('outreach.mailbox.drafts', { enabled: true })
    await call('outreach.block', { address: AGENCIES[4]!.email })
    const plan = await call('outreach.drafts.plan', { letterIds: ids(v) }) as { action: string; reason: string }[]
    expect(plan[4]).toMatchObject({ action: 'skip', reason: 'This person asked not to be written to.' })
    await run('outreach.drafts.save', { letterIds: ids(v) })
    expect(mail.drafts()).toHaveLength(7)
  })
})
