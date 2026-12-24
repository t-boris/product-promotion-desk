// What the cleanup of a closed campaign promises (REQ-024, 027, 030 to 037), on a campaign that has one record of every kind next to one that is still
// active: nothing of a company is left in any copy, in the promised order, and nothing else is touched.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiMethod } from '../../shared/api'
import type { CampaignRef, CampaignView, SentCandidate } from '../../shared/outreach'
import type { Db } from '../db/database'
import { seedProduct } from '../pipeline/scheduler-seed'
import { Computer, EMAIL, PASSWORD } from '../testing/cloud-computers'
import { FakeCloud } from '../testing/fake-cloud'
import { FakeOutreachMail, type FakeMessage } from '../testing/fake-outreach-mail'
import { FakeClock, FakeEngine } from '../testing/fakes'

const DAY = 86_400_000, ME = 'boris@studio.test', PERSON = 'ann@hidden.test', COLLEAGUE = 'zoe@hidden.test'
const PARTS = ['outreach_records', 'outreach_letters', 'outreach_sends', 'outreach_events', 'outreach_companies']
/** One word for every kind of record, so a copy that still holds one of them is found by its bytes. The address of the ban is meant to stay. */
const MARKS = ['Hidden Agency', 'Ann Hiddenperson', 'zoe@hidden.test', 'hiddensubject', 'hiddenletter', 'hiddentrial', 'hiddenproject', 'hiddenstep', 'hiddenorder', 'hiddenpayer', 'hiddencost', 'hiddengrounds', 'hiddenfinding', 'hiddenoffer', 'KEEPCURRENCY']
const KEPT = 'Lively Agency'

let clock: FakeClock, cloud: FakeCloud, mail: FakeOutreachMail, engine: FakeEngine
const computers: Computer[] = []
beforeEach(() => {
  clock = new FakeClock(new Date('2026-12-24T17:58:00.000Z'))
  cloud = new FakeCloud(() => clock.now().getTime())
  mail = new FakeOutreachMail(() => clock.now().toISOString())
  engine = new FakeEngine()
})
afterEach(async () => { for (const c of computers.splice(0)) await c.core.shutdown().catch(() => undefined) })

const make = (name: string): Computer => { const c = new Computer(cloud, clock, name, { extra: { outreachMail: mail, engines: [engine] } }); computers.push(c); return c }
const productOf = (c: Computer): string => (c.core.db.prepare('SELECT id FROM products').get() as { id: string }).id
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = (c: Computer, ref: object, method: ApiMethod, args: object = {}): Promise<any> => c.core.router.call(method, { ...ref, ...args } as never) as Promise<any>
const get = (c: Computer, ref: CampaignRef): Promise<CampaignView> => call(c, ref, 'outreach.get')
async function run(c: Computer, ref: CampaignRef, method: ApiMethod, args: object = {}): Promise<CampaignView> {
  await call(c, ref, method, args)
  for (let i = 0; i < 400; i += 1) { const v = await get(c, ref); if (!v.job) return v; await new Promise((r) => setTimeout(r, 1)) }
  throw new Error('still running')
}
async function open(c: Computer, title: string, productId = productOf(c)): Promise<CampaignRef> {
  const made: CampaignView = await call(c, { productId }, 'outreach.create', { input: { title, question: 'Will they answer?', decision: 'Go on', criterion: { event: 'task_and_meeting', threshold: 1, windowDays: 14 } } })
  return { productId, campaignId: made.campaign.id }
}
async function linkTo(c: Computer, ref: CampaignRef, domain: string, companyName: string): Promise<string> {
  const found: SentCandidate[] = await call(c, ref, 'outreach.sent.find', { input: { from: '2026-12-24', to: '2026-12-24', domains: [domain], words: '' } })
  await call(c, ref, 'outreach.sent.link', { choices: found.filter((f) => f.state !== 'linked').map((f) => ({ key: f.key, companyId: null, companyName, group: 'first', offerVersion: null })) })
  return (await get(c, ref)).companies.at(-1)!.id
}
/** A closed campaign with one of everything, and an active one of the same product that was written to as well. */
async function full(c: Computer): Promise<{ old: CampaignRef; live: CampaignRef; letter: FakeMessage }> {
  const letter = mail.put('sent', { from: ME, to: [PERSON], toNames: ['Ann Hiddenperson'], subject: 'hiddensubject', text: 'Hello' })
  mail.put('sent', { from: ME, to: ['sam@lively.test'], subject: 'Lively', text: 'Hello' })
  const old = await open(c, 'First')
  await call(c, old, 'outreach.mailbox.connect', { input: { expected: ME, account: ME, password: 'abcd efgh ijkl mnop', alias: false } })
  const company = await linkTo(c, old, 'hidden.test', 'Hidden Agency')
  const save = (kind: string, input: object, companyId: string | null = company): Promise<CampaignView> => call(c, old, 'outreach.record.save', { kind, id: null, companyId, input })
  await save('trial', { basis: 'by mail', project: 'hiddenproject', action: 'hiddentrial', meetingAt: '2026-12-30', confirmed: true })
  await save('step', { kind: 'handed_over', at: '2026-12-24', note: 'hiddenstep', source: 'mail' })
  const order = (await save('order', { title: 'hiddenorder', payer: 'hiddenpayer', project: 'hiddenproject', kind: 'paid', at: '2026-12-24', deliveredAt: '2026-12-24' })).orders[0]!.id
  await save('payment', { orderId: order, amount: 6, currency: 'USD', at: '2026-12-24', kind: 'payment' })
  await save('cost', { task: 'hiddencost', currency: 'USD', revenue: { value: 6, basis: 'fact' }, human: true })
  engine.on('outreach.search', () => JSON.stringify({ findings: [{ url: 'https://forum.test/hiddenfinding', title: 'hiddenfinding', sourceType: 'discussion', summary: 'hiddenfinding', facts: ['paid'], stance: 'for', read: 'full' }] }))
  await run(c, old, 'outreach.link', { input: { url: 'https://forum.test/hiddenfinding', direction: 'Prototype' } })
  await call(c, old, 'outreach.offer', { input: { promise: 'hiddenoffer', action: 'Name the meeting' } })
  await call(c, old, 'outreach.contact.save', { companyId: company, input: { name: 'Zoe', role: '', email: COLLEAGUE, kind: 'personal', source: 'https://hidden.test/team' } })
  const zoe = (await get(c, old)).companies[0]!.contacts.find((p) => p.email === COLLEAGUE)!.id
  await call(c, old, 'outreach.contact', { companyId: company, contactId: zoe, action: 'confirm' })
  // A second company, never written to, has a letter that was prepared here.
  engine.on('outreach.letters', () => JSON.stringify({ subject: 'hiddenletter', body: 'Hello,\n\nhiddenletter, a prototype for your next meeting, free of charge.\n\nWhich meeting comes next?', facts: [], reasons: {} }))
  engine.on('outreach.tone', () => JSON.stringify({ subject: 'hiddenletter', body: 'Hello', statements: [] }))
  const second = (await call(c, old, 'outreach.company.save', { id: null, input: { name: 'Hidden Agency Two', domain: 'hiddentwo.test' } }) as CampaignView).companies.at(-1)!.id
  const w: CampaignView = await call(c, old, 'outreach.contact.save', { companyId: second, input: { name: 'Bo', role: '', email: 'bo@hiddentwo.test', kind: 'personal', source: 'https://hiddentwo.test/team' } })
  await call(c, old, 'outreach.contact', { companyId: second, contactId: w.companies.at(-1)!.contactId, action: 'confirm' })
  await call(c, old, 'outreach.company.decide', { id: second, group: 'first', reason: '' })
  expect((await run(c, old, 'outreach.letters.write', { companyIds: [second] })).letters).toHaveLength(1)
  clock.advance(3_600_000)
  mail.reply(letter, 'Please do not contact me again.')
  await run(c, old, 'outreach.check')
  const v: CampaignView = await call(c, old, 'outreach.snapshot', { decision: { kind: 'stop', grounds: 'hiddengrounds', next: 'n', factor: '', group: '' } })
  for (const part of ['companies', 'letters', 'sends', 'events', 'trials', 'steps', 'orders', 'payments', 'costs', 'snapshots', 'findings', 'offers'] as const) expect(v[part].length, part).toBeGreaterThan(0)
  expect(v.noContact.map((n) => n.address)).toEqual([PERSON])
  const live = await open(c, 'Second')
  const lively = await linkTo(c, live, 'lively.test', KEPT)
  await call(c, live, 'outreach.record.save', { kind: 'order', id: null, companyId: lively, input: { title: 'Lively order', payer: 'Sam', project: 'x', kind: 'paid', at: '2026-12-24', deliveredAt: '' } })
  return { old, live, letter }
}
const rowsOf = (db: Db, campaignId: string): number => PARTS.reduce((n, table) => n + (db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE campaign_id = ?`).get(campaignId) as { n: number }).n, 0)
const marksIn = (bytes: Buffer): string[] => MARKS.filter((word) => bytes.includes(word))
const unpacked = (key: string): Buffer => { const raw = cloud.objectOf(EMAIL, key)!; try { return gunzipSync(raw) } catch { return raw } }
const marksInCloud = (): string[] => [...new Set(cloud.keysOf(EMAIL).flatMap((key) => marksIn(unpacked(key))))]
/** The database the cloud holds now, opened as another computer would open it. */
function cloudDb<T>(read: (db: Db) => T): T {
  const packed = cloud.keysOf(EMAIL, 'snapshots/').map(unpacked).filter((b) => b.subarray(0, 15).toString() === 'SQLite format 3')
  expect(packed).toHaveLength(1)
  const file = join(mkdtempSync(join(tmpdir(), 'ppd-cloud-copy-')), 'copy.sqlite')
  writeFileSync(file, packed[0]!)
  const db = new Database(file, { readonly: true })
  try { return read(db) } finally { db.close() }
}
const fileOf = (c: Computer): Buffer => Buffer.concat(['ppd.sqlite', 'ppd.sqlite-wal'].map((n) => join(c.dir, n)).filter(existsSync).map((f) => readFileSync(f)))
/** A copy set aside, as the takeover by another computer makes one. */
function setAside(c: Computer, name: string): string {
  const folder = join(c.dir, 'left-behind', name), file = join(folder, 'ppd.sqlite')
  mkdirSync(folder, { recursive: true })
  c.core.db.prepare('VACUUM INTO ?').run(file)
  return file
}
const asideRows = (file: string, campaignId: string): number => { const db = new Database(file, { readonly: true }); try { return rowsOf(db, campaignId) } finally { db.close() } }

describe('the cleanup of a campaign with one record of every kind', () => {
  it.each(['on day 90', 'by the owner’s press'])('deletes here, saves the clean copy, deletes the older ones, then cleans what was set aside: %s', async (when) => {
    const a = make('Mac Studio').withWork()
    await a.desk.createAccount(EMAIL, PASSWORD)
    const { old, live } = await full(a)
    await a.desk.tick()
    await a.desk.idle()
    const aside = setAside(a, 'before-cloud')
    const olderKeys = cloud.keysOf(EMAIL, 'snapshots/')
    // Before the cleanup the data travels with the rest of the work into every copy.
    expect(marksInCloud()).toEqual(expect.arrayContaining(['Hidden Agency', 'hiddenorder', 'hiddensubject']))
    expect(asideRows(aside, old.campaignId)).toBeGreaterThan(0)
    await call(a, old, 'outreach.close')
    const steps: string[] = [], look = (what: string): void => void steps.push(`${what}: here ${rowsOf(a.core.db, old.campaignId)}, set aside ${asideRows(aside, old.campaignId) > 0 ? 'some' : 0}`)
    cloud.onRpc = (name) => { if (name === 'desk_save') look('saved') }
    const remove = a.setup.client.remove.bind(a.setup.client)
    a.setup.client.remove = async (url) => { look('older copy deleted'); return remove(url) }
    const writes = { ...mail.calls }, box = JSON.stringify(mail.messages)
    if (when === 'on day 90') {
      clock.advance(90 * DAY - 1000)
      await a.core.services.outreach!.cleanUp()
      expect(rowsOf(a.core.db, old.campaignId)).toBeGreaterThan(0)
      steps.length = 0
      clock.advance(1000)
      await a.core.services.outreach!.cleanUp()
    } else await call(a, old, 'outreach.clean')
    cloud.onRpc = null
    expect(steps[0]).toBe('saved: here 0, set aside some')
    expect(steps.length).toBeGreaterThan(1)
    expect([...new Set(steps.slice(1))]).toEqual(['older copy deleted: here 0, set aside some'])
    expect(asideRows(aside, old.campaignId)).toBe(0)
    // No restore point from before is left: not even for the other work in them.
    expect(cloud.keysOf(EMAIL, 'snapshots/').filter((key) => olderKeys.includes(key))).toEqual([])

    // Nothing of a company in any copy, down to the unused pages of the files.
    expect(marksIn(fileOf(a))).toEqual([])
    expect(marksInCloud()).toEqual([])
    expect(marksIn(readFileSync(aside))).toEqual([])

    // Only the figures of the whole campaign and who asked not to be written to are kept, here and in the cloud; the active campaign is whole in both.
    const v = await get(a, old)
    expect(v.cleanup).toMatchObject({ local: true, cloud: 'done', aside: true, computers: [], error: null, finishedAt: expect.any(String) })
    const aggregate = { companies: 2, letters: 1, replied: 1, humanMessages: 1, autoReplies: 0, bounced: 0, tasks: 1, shown: 0, paidCompanies: 1, orders: 1, repeated: 0, criterion: 'met', decision: 'stop' }
    expect(v.campaign.aggregate).toEqual(aggregate)
    for (const db of [(read: (d: Db) => void) => read(a.core.db), (read: (d: Db) => void) => cloudDb(read)]) {
      db((d) => {
        expect(rowsOf(d, old.campaignId)).toBe(0)
        expect(JSON.parse((d.prepare('SELECT data_json AS d FROM outreach_campaigns WHERE id = ?').get(old.campaignId) as { d: string }).d)).toMatchObject({ aggregate })
        expect(d.prepare('SELECT product_id AS p, address AS a, event_id AS e FROM outreach_no_contact').all()).toEqual([{ p: old.productId, a: PERSON, e: null }])
        expect((d.prepare("SELECT state FROM outreach_campaigns WHERE id = ?").get(live.campaignId) as { state: string }).state).toBe('active')
        expect(rowsOf(d, live.campaignId)).toBe(3)
      })
    }
    const other = await get(a, live)
    expect(other.companies.map((c) => c.name)).toEqual([KEPT])
    expect(other.orders).toHaveLength(1)
    expect(other.sends).toHaveLength(1)
    // Gmail was neither opened nor changed.
    expect(mail.calls).toEqual(writes)
    expect(JSON.stringify(mail.messages)).toBe(box)
  })

  it('deletes no older copy of the cloud while the clean one is not saved, says so, and goes on after a restart', async () => {
    const a = make('Mac Studio').withWork()
    await a.desk.createAccount(EMAIL, PASSWORD)
    const { old } = await full(a)
    await a.desk.tick()
    await a.desk.idle()
    const before = cloud.keysOf(EMAIL, 'snapshots/')
    await call(a, old, 'outreach.close')
    a.setup.client.put = async () => { throw new Error('offline') }
    const v: CampaignView = await call(a, old, 'outreach.clean')
    expect(v.cleanup).toMatchObject({ cloud: 'waiting', finishedAt: null, error: expect.any(String) })
    expect(cloud.keysOf(EMAIL, 'snapshots/')).toEqual(expect.arrayContaining(before))
    expect((await a.core.router.call('outreach.home', { productId: old.productId })).campaigns.find((c) => c.id === old.campaignId)!.cleanup!.finishedAt).toBeNull()
    await a.restart()
    await a.core.services.outreach!.cleanUp()
    expect((await get(a, old)).cleanup).toMatchObject({ cloud: 'done', error: null, finishedAt: expect.any(String) })
    expect(marksInCloud()).toEqual([])
  })

  it('is not finished while a copy set aside cannot be opened, and finishes when it can', async () => {
    const a = make('Mac Studio').withWork(), { old } = await full(a)
    const broken = a.file('left-behind/broken/ppd.sqlite', 'this is no database, but it is long enough to be looked at as one'.repeat(20))
    await call(a, old, 'outreach.close')
    expect((await call(a, old, 'outreach.clean') as CampaignView).cleanup).toMatchObject({ aside: false, finishedAt: null, error: expect.stringContaining('set-aside') })
    rmSync(broken)
    clock.advance(16 * 60_000)
    await a.core.services.outreach!.cleanUp()
    expect((await get(a, old)).cleanup).toMatchObject({ aside: true, error: null, finishedAt: expect.any(String) })
  })

  it('cleans a computer that was off at its next start, with what it had set aside, however late', async () => {
    const a = make('Mac Studio').withWork()
    await a.desk.createAccount(EMAIL, PASSWORD)
    const { old } = await full(a)
    await a.desk.tick()
    await a.desk.idle()
    const aside = setAside(a, 'older')
    const b = make('MacBook')
    await b.desk.signIn(EMAIL, PASSWORD)
    await b.desk.takeOver()
    await b.desk.idle()
    await b.restart()
    await call(b, old, 'outreach.close')
    clock.advance(120 * DAY)
    await b.core.services.outreach!.cleanUp()
    expect((await get(b, old)).cleanup).toMatchObject({ cloud: 'done', finishedAt: null, computers: [{ name: 'Mac Studio' }] })
    expect(rowsOf(a.core.db, old.campaignId)).toBeGreaterThan(0)
    await a.restart()
    await a.core.services.outreach!.cleanUp()
    await a.desk.idle()
    expect(rowsOf(a.core.db, old.campaignId)).toBe(0)
    expect(asideRows(aside, old.campaignId)).toBe(0)
    expect(marksIn(readFileSync(aside))).toEqual([])
    clock.advance(16 * 60_000)
    await b.core.services.outreach!.cleanUp()
    expect((await get(b, old)).cleanup).toMatchObject({ computers: [], finishedAt: expect.any(String) })
  })
})

describe('an old copy that comes back', () => {
  /** Shuts the application down, puts the copy in the place of the database and starts again. */
  async function putBack(c: Computer, copy: string): Promise<void> {
    await c.core.shutdown()
    for (const end of ['', '-wal', '-shm']) rmSync(join(c.dir, `ppd.sqlite${end}`), { force: true })
    writeFileSync(join(c.dir, 'ppd.sqlite'), readFileSync(copy))
    await c.restart()
  }

  it('from the folder of set-aside copies: past its day it is cleaned before anything is shown and before any mail is read', async () => {
    const a = make('Mac Studio').withWork(), { old, live } = await full(a)
    await call(a, live, 'outreach.watch', { input: { enabled: true } })
    await call(a, old, 'outreach.close')
    const copy = setAside(a, 'closed')
    const kept = join(mkdtempSync(join(tmpdir(), 'ppd-kept-')), 'copy.sqlite')
    writeFileSync(kept, readFileSync(copy))
    clock.advance(90 * DAY)
    await a.core.services.outreach!.cleanUp()
    await putBack(a, kept)
    // Before the first screen asked for anything.
    expect(rowsOf(a.core.db, old.campaignId)).toBe(0)
    const cleaned = async (): Promise<void> => {
      const v = await get(a, old)
      expect(v.campaign).toMatchObject({ state: 'cleaned', aggregate: { companies: 2, letters: 1 } })
      for (const part of ['companies', 'letters', 'sends', 'events', 'snapshots', 'orders', 'payments'] as const) expect(v[part], part).toEqual([])
      expect(v.noContact.map((n) => n.address)).toEqual([PERSON])
      expect((await a.core.router.call('outreach.inbox', { productId: old.productId })).filter((e) => e.campaignId === old.campaignId)).toEqual([])
    }
    await cleaned()
    let seen = -1
    mail.onFind = () => { seen = rowsOf(a.core.db, old.campaignId) }
    clock.advance(3 * 3_600_000)
    await a.core.services.outreach!.checkDue(() => false)
    expect(seen).toBe(0)
    seen = -1
    await run(a, live, 'outreach.check')
    expect(seen).toBe(0)
    await cleaned()
  })

  it('and its day passes while the application runs: the check of the mail cleans first', async () => {
    const a = make('Mac Studio').withWork(), { old, live } = await full(a)
    await call(a, live, 'outreach.watch', { input: { enabled: true } })
    await call(a, old, 'outreach.close')
    clock.advance(91 * DAY)
    let seen = -1
    mail.onFind = () => { seen = rowsOf(a.core.db, old.campaignId) }
    await a.core.services.outreach!.checkDue(() => false)
    expect(seen).toBe(0)
  })

  it('from the cloud on another computer: the same', async () => {
    const a = make('Mac Studio').withWork()
    await a.desk.createAccount(EMAIL, PASSWORD)
    const { old } = await full(a)
    await call(a, old, 'outreach.close')
    await a.desk.tick()
    await a.desk.idle()
    clock.advance(95 * DAY)
    const b = make('MacBook')
    await b.desk.signIn(EMAIL, PASSWORD)
    await b.desk.takeOver()
    await b.desk.idle()
    await b.restart()
    expect(rowsOf(b.core.db, old.campaignId)).toBe(0)
    expect((await get(b, old)).campaign).toMatchObject({ state: 'cleaned', aggregate: { companies: 2, letters: 1 } })
  })

  it('and when the application was not running on the day, the next launch cleans', async () => {
    const a = make('Mac Studio').withWork(), { old } = await full(a)
    await call(a, old, 'outreach.close')
    await a.core.shutdown()
    clock.advance(100 * DAY)
    await a.restart()
    expect(rowsOf(a.core.db, old.campaignId)).toBe(0)
  })
})

describe('after the cleanup', () => {
  async function cleaned(): Promise<{ a: Computer; old: CampaignRef }> {
    const a = make('Mac Studio').withWork(), { old } = await full(a)
    await call(a, old, 'outreach.close')
    await call(a, old, 'outreach.clean')
    return { a, old }
  }

  it('takes no late order, payment or answer, and its figures stay as they were', async () => {
    const { a, old } = await cleaned(), before = (await get(a, old)).campaign.aggregate
    await expect(call(a, old, 'outreach.record.save', { kind: 'order', id: null, companyId: null, input: { title: 'Again', payer: 'P', project: 'x', kind: 'paid', at: '2026-12-24' } })).rejects.toMatchObject({ code: 'invalid_state' })
    await expect(call(a, old, 'outreach.record.save', { kind: 'payment', id: null, companyId: null, input: { orderId: 'x', amount: 5, at: '2026-12-24' } })).rejects.toMatchObject({ code: 'invalid_state' })
    await expect(call(a, old, 'outreach.check')).rejects.toMatchObject({ code: 'invalid_state' })
    await expect(call(a, old, 'outreach.sent.find', { input: { from: '2026-12-24', to: '2026-12-24', domains: ['hidden.test'], words: '' } })).rejects.toMatchObject({ code: 'invalid_state' })
    await expect(call(a, old, 'outreach.snapshot', {})).rejects.toMatchObject({ code: 'invalid_state' })
    const v = await get(a, old)
    expect(v.campaign.aggregate).toEqual(before)
    // The figures are of the whole campaign: numbers and two words, nothing to open.
    for (const [key, value] of Object.entries(before!)) if (key !== 'criterion' && key !== 'decision') expect(typeof value, key).toBe('number')
    const { text } = await call(a, old, 'outreach.export.text') as { text: string }
    expect(text).toContain('- Companies: 2')
    expect(marksIn(Buffer.from(text))).toEqual([])
  })

  it('still keeps the person who asked to stop out of a new campaign, after the same letters are linked again, and only that person', async () => {
    const { a, old } = await cleaned()
    const next = await open(a, 'Third'), company = await linkTo(a, next, 'hidden.test', 'Hidden Agency')
    // The history of the deleted campaign is not there to compare with.
    let v = await get(a, next)
    expect(v.earlier).toEqual([])
    expect(v.noContact.map((n) => n.address)).toEqual([PERSON])
    const calls = engine.calls.length
    await expect(run(a, next, 'outreach.letters.reply', { companyId: company, task: 'Say hello' })).rejects.toMatchObject({ code: 'invalid_state' })
    expect(engine.calls).toHaveLength(calls)
    const later = await open(a, 'Fourth')
    v = await call(a, later, 'outreach.company.save', { id: null, input: { name: 'Again', domain: 'hidden.test' } })
    const id = v.companies[0]!.id
    v = await call(a, later, 'outreach.contact.save', { companyId: id, input: { name: 'Ann', role: '', email: PERSON, kind: 'personal', source: 'https://hidden.test/team' } })
    // Not chosen by itself, and not to be chosen.
    expect(v.companies[0]!.contactId).toBeNull()
    await expect(call(a, later, 'outreach.contact', { companyId: id, contactId: v.companies[0]!.contacts[0]!.id, action: 'choose' })).rejects.toMatchObject({ code: 'invalid_state', message: expect.stringContaining('asked not to be written to') })
    // A colleague may be written to.
    v = await call(a, later, 'outreach.contact.save', { companyId: id, input: { name: 'Zoe', role: '', email: COLLEAGUE, kind: 'personal', source: 'https://hidden.test/team' } })
    await call(a, later, 'outreach.contact', { companyId: id, contactId: v.companies[0]!.contactId, action: 'confirm' })
    await call(a, later, 'outreach.company.decide', { id, group: 'first', reason: 'A new function' })
    await call(a, later, 'outreach.offer', { input: { promise: 'A prototype', action: 'Name the meeting' } })
    expect((await get(a, later)).notNow).toEqual([])
    expect((await run(a, later, 'outreach.letters.write', { companyIds: [id] })).letters).toHaveLength(1)

    // Another product is told nothing.
    const other = await open(a, 'Other', seedProduct(a.core, { name: 'Other product' }))
    expect(other.productId).not.toBe(old.productId)
    v = await call(a, other, 'outreach.company.save', { id: null, input: { name: 'Again', domain: 'hidden.test' } })
    v = await call(a, other, 'outreach.contact.save', { companyId: v.companies[0]!.id, input: { name: 'Ann', role: '', email: PERSON, kind: 'personal', source: 'https://hidden.test/team' } })
    expect(v.companies[0]!.contactId).toBe(v.companies[0]!.contacts[0]!.id)
    expect(v.noContact).toEqual([])
    expect(v.earlier).toEqual([])
    expect(JSON.stringify(v.notNow)).not.toContain('asked')
  })
})
