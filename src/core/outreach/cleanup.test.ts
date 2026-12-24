import { gunzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CampaignRef, CampaignView } from '../../shared/outreach'
import { Computer, EMAIL, PASSWORD } from '../testing/cloud-computers'
import { FakeCloud } from '../testing/fake-cloud'
import { FakeOutreachMail } from '../testing/fake-outreach-mail'
import { FakeClock } from '../testing/fakes'

const DAY = 86_400_000
const SECRET = 'very-private-agency'
let clock: FakeClock, cloud: FakeCloud, mail: FakeOutreachMail
const computers: Computer[] = []
beforeEach(() => {
  clock = new FakeClock()
  cloud = new FakeCloud(() => clock.now().getTime())
  mail = new FakeOutreachMail(() => clock.now().toISOString())
})
afterEach(async () => { for (const c of computers.splice(0)) await c.core.shutdown().catch(() => undefined) })

const make = (name: string): Computer => { const c = new Computer(cloud, clock, name, { extra: { outreachMail: mail } }); computers.push(c); return c }
const productOf = (c: Computer): string => (c.core.db.prepare('SELECT id FROM products').get() as { id: string }).id
async function campaign(c: Computer): Promise<CampaignRef> {
  const productId = productOf(c)
  const made: CampaignView = await c.core.router.call('outreach.create', { productId, input: { title: 'First', question: 'Will they answer?', decision: 'Go on' } })
  const ref = { productId, campaignId: made.campaign.id }
  const v = await c.core.router.call('outreach.company.save', { ...ref, id: null, input: { name: 'Hidden', domain: `${SECRET}.test` } as never }) as CampaignView
  await c.core.router.call('outreach.contact.save', { ...ref, companyId: v.companies[0]!.id, input: { name: 'P', role: '', email: `p@${SECRET}.test`, kind: 'personal', source: 'site' } })
  await c.core.router.call('outreach.block', { ...ref, address: `stop@${SECRET}-other.test` })
  return ref
}
const get = (c: Computer, ref: CampaignRef): Promise<CampaignView> => c.core.router.call('outreach.get', ref) as Promise<CampaignView>
/** Every byte the cloud keeps, opened when it is packed. */
const inCloud = (word: string): string[] => cloud.keysOf(EMAIL).filter((key) => {
  const raw = cloud.objectOf(EMAIL, key)!
  let bytes = raw
  try { bytes = gunzipSync(raw) } catch { /* not packed */ }
  return bytes.includes(word) || raw.includes(word)
})
const inFile = (c: Computer, word: string): number => (c.core.db.prepare('SELECT (SELECT COUNT(*) FROM outreach_companies WHERE data_json LIKE ?) AS n').get(`%${word}%`) as { n: number }).n

describe('the cleanup of a closed campaign', () => {
  it('waits 90 days, can be called off before, and keeps the figures and who asked not to be written to', async () => {
    const a = make('Mac Studio').withWork(), ref = await campaign(a)
    await a.core.router.call('outreach.close', ref)
    clock.advance(89 * DAY)
    expect((await get(a, ref)).companies).toHaveLength(1)
    await a.core.router.call('outreach.reopen', ref)
    clock.advance(2 * DAY)
    await a.core.services.outreach!.cleanUp()
    expect((await get(a, ref)).companies).toHaveLength(1)
    await a.core.router.call('outreach.close', ref)
    clock.advance(90 * DAY)
    await a.core.services.outreach!.cleanUp()
    const v = await get(a, ref)
    expect(v.campaign).toMatchObject({ state: 'cleaned', title: 'First', aggregate: { companies: 1, letters: 0 } })
    expect(v.companies).toEqual([])
    expect(v.noContact.map((n) => n.address)).toEqual([`stop@${SECRET}-other.test`])
    expect(v.cleanup).toMatchObject({ cloud: 'none', computers: [], error: null })
    expect(v.cleanup!.finishedAt).not.toBeNull()
    await expect(a.core.router.call('outreach.reopen', ref)).rejects.toMatchObject({ code: 'invalid_state' })
    await a.core.router.call('outreach.delete', ref)
  })

  it('leaves no copy of a company in the cloud, not even in an older snapshot', async () => {
    const a = make('Mac Studio').withWork()
    await a.desk.createAccount(EMAIL, PASSWORD)
    const ref = await campaign(a)
    await a.desk.tick()
    clock.advance(DAY)
    await a.core.router.call('outreach.company.save', { ...ref, id: null, input: { name: 'More', domain: 'more.test' } as never })
    await a.desk.tick()
    await a.desk.idle()
    expect(inCloud(SECRET).length).toBeGreaterThan(0)
    await a.core.router.call('outreach.close', ref)
    const v = await a.core.router.call('outreach.clean', ref) as CampaignView
    expect(v.cleanup).toMatchObject({ cloud: 'done', computers: [], error: null })
    expect(v.cleanup!.finishedAt).not.toBeNull()
    // The list of who asked not to be written to is meant to stay, and only that.
    a.core.db.prepare('DELETE FROM outreach_no_contact').run()
    expect(cloud.keysOf(EMAIL, 'snapshots/').length).toBeGreaterThan(0)
    expect(inCloud('Hidden')).toEqual([])
  })

  it('says it is not finished while the cloud cannot be reached, and finishes later', async () => {
    const a = make('Mac Studio').withWork()
    await a.desk.createAccount(EMAIL, PASSWORD)
    const ref = await campaign(a)
    await a.desk.tick()
    await a.core.router.call('outreach.close', ref)
    const real = a.setup.client.put
    a.setup.client.put = async () => { throw new Error('offline') }
    let v = await a.core.router.call('outreach.clean', ref) as CampaignView
    expect(v.companies).toEqual([])
    expect(v.cleanup).toMatchObject({ cloud: 'waiting', finishedAt: null })
    expect(v.cleanup!.error).not.toBeNull()
    await expect(a.core.router.call('outreach.delete', ref)).rejects.toMatchObject({ code: 'invalid_state' })
    a.setup.client.put = real
    clock.advance(16 * 60_000)
    await a.core.services.outreach!.cleanUp()
    v = await get(a, ref)
    expect(v.cleanup).toMatchObject({ cloud: 'done', error: null })
    expect(v.cleanup!.finishedAt).not.toBeNull()
  })

  it('waits for the second computer, which cleans its own copies when it starts', async () => {
    const a = make('Mac Studio').withWork()
    await a.desk.createAccount(EMAIL, PASSWORD)
    const ref = await campaign(a)
    await a.desk.tick()
    await a.desk.idle()
    const b = make('MacBook')
    await b.desk.signIn(EMAIL, PASSWORD)
    await b.desk.takeOver()
    await b.desk.idle()
    await b.restart()
    expect((await get(b, ref)).companies).toHaveLength(1)
    // The laptop now holds the work; the first computer keeps its old copy and is off.
    await b.core.router.call('outreach.close', ref)
    let v = await b.core.router.call('outreach.clean', ref) as CampaignView
    expect(v.cleanup).toMatchObject({ cloud: 'done', finishedAt: null })
    expect(v.cleanup!.computers.map((c) => c.name)).toEqual(['Mac Studio'])
    expect(inFile(a, SECRET)).toBe(1)
    await a.restart()
    await a.core.services.outreach!.cleanUp()
    await a.desk.idle()
    expect(inFile(a, SECRET)).toBe(0)
    clock.advance(16 * 60_000)
    await b.core.services.outreach!.cleanUp()
    v = await get(b, ref)
    expect(v.cleanup!.computers).toEqual([])
    expect(v.cleanup!.finishedAt).not.toBeNull()
  })

  it('a product with data of companies is not deleted past the cleanup', async () => {
    const a = make('Mac Studio').withWork(), ref = await campaign(a)
    await expect(a.core.router.call('products.delete', { id: ref.productId })).rejects.toMatchObject({ code: 'conflict' })
    await a.core.router.call('outreach.close', ref)
    await a.core.router.call('outreach.clean', ref)
    await a.core.router.call('products.delete', { id: ref.productId })
  })
})
