// Two entries that are one human on two platforms: joined into one person, found by either name, and separable again.
import { afterEach, describe, expect, it } from 'vitest'
import type { InteractionKind, PeoplePageQuery, Person } from '../../shared/people'
import type { Channel } from '../../shared/types'
import type { Meeting, PeopleBook } from './people-book'
import type { PeopleSync } from './people-sync'
import { closeWorld, makeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => closeWorld(world))
const pid = (): string => world.product.id
const call: World['core']['router']['call'] = (method, args) => world.core.router.call(method, args)
const book = (): PeopleBook => (world.core.services.people as { book: PeopleBook }).book
const sync = (): PeopleSync => (world.core.services.people as { sync: PeopleSync }).sync
const DAY = 86_400_000
const ago = (days: number): string => new Date(world.clock.now().getTime() - days * DAY).toISOString()
let n = 0
const meeting = (handle: string, platform: string, kind: InteractionKind, daysAgo: number, over: Partial<Meeting> = {}): Meeting => {
  n += 1
  return { platform, handle, kind, channelId: world.channel.id, at: ago(daysAgo), url: `https://example.test/c/${n}`, postTitle: 'A post', text: `Words ${n}.`, sourceKey: `j${n}`, ...over }
}
const page = async (query: Omit<PeoplePageQuery, 'productId'> = {}) => call('people.page', { productId: pid(), sort: 'name', ...query })
const handles = async (query: Omit<PeoplePageQuery, 'productId'> = {}): Promise<string[]> => (await page(query)).people.map((p) => p.handle)
const byHandle = async (handle: string): Promise<Person> => {
  const row = world.core.db.prepare('SELECT id FROM people WHERE handle = ? AND product_id = ?').get(handle, pid()) as { id: string }
  return (await call('people.get', { id: row.id })).person
}
const kindsOf = async (id: string): Promise<string[]> => (await call('people.get', { id })).interactions.map((i) => `${i.kind}:${i.text}`)

let insta: Channel
let fb: Channel
/** The owner's screenshot: "di_amond_lady" on Instagram and "Dia Mond" on Facebook, with a bystander. */
async function two(): Promise<{ lady: Person; dia: Person }> {
  world = makeWorld()
  insta = world.addChannel({ platform: 'instagram', target: 'www.instagram.com' })
  fb = world.addChannel({ platform: 'facebook', target: 'www.facebook.com' })
  book().metMany(pid(), [
    meeting('@di_amond_lady', 'instagram', 'comment', 9, { channelId: insta.id, text: 'Insta one.' }),
    meeting('@di_amond_lady', 'instagram', 'reply', 3, { channelId: insta.id, text: 'Insta two.' }),
    meeting('Dia Mond', 'facebook', 'comment', 20, { channelId: fb.id, text: 'Face one.' }),
    meeting('Dia Mond', 'facebook', 'mention', 1, { channelId: fb.id, text: 'Face two.' }),
    meeting('bystander', 'facebook', 'comment', 2, { channelId: fb.id })
  ])
  return { lady: await byHandle('@di_amond_lady'), dia: await byHandle('Dia Mond') }
}

describe('joining two entries', () => {
  it('makes one person of them: the meetings, the numbers, the follow and the owner\'s words', async () => {
    const { lady, dia } = await two()
    const [first, followed, last] = [ago(20), ago(5), ago(1)]
    book().followers(fb, [{ handle: 'Dia Mond' }], followed, false)
    await call('people.save', { productId: pid(), id: lady.id, note: 'Loves the houses.', owed: 'A guide' })
    world.clock.advance(1000)
    await call('people.save', { productId: pid(), id: dia.id, note: 'Wrote on the Page.', owed: 'A reply', where: 'The Page', testimonial: 'Best app.', testimonialSource: 'https://www.facebook.com/p/1', permission: 'given' })
    world.clock.advance(1000)

    const joined = await call('people.join', { id: dia.id, intoId: lady.id })
    expect(joined.person).toMatchObject({
      id: lady.id,
      handle: '@di_amond_lady',
      platform: 'instagram',
      times: 5,
      firstSeenAt: first,
      lastSeenAt: last,
      lastKind: 'mention',
      follows: true,
      followedAt: followed,
      // The kept person's words stand; what it lacked is taken; two notes are one, the joined one after a blank line.
      note: 'Loves the houses.\n\nWrote on the Page.',
      owed: 'A guide',
      where: 'The Page',
      testimonial: 'Best app.',
      testimonialSource: 'https://www.facebook.com/p/1',
      permission: 'given',
      origin: 'app',
      updatedAt: world.clock.now().toISOString(),
      names: [{ id: dia.id, handle: 'Dia Mond', platform: 'facebook', profileUrl: '' }]
    })
    expect(joined.interactionsTotal).toBe(5)
    expect(joined.interactions.map((i) => i.text)).toEqual(['Face two.', 'Insta two.', '', 'Insta one.', 'Face one.'])
    // The joined entry is a name now: no row of the list, and its id means the person.
    expect(await handles()).toEqual(['bystander', '@di_amond_lady'])
    expect((await page()).counts).toMatchObject({ all: 2, mention: 1, follow: 1, notes: 1, testimonials: 1 })
    expect((await call('people.get', { id: dia.id })).person.id).toBe(lady.id)
    expect(world.core.db.prepare('SELECT handle, platform, times, note, owed, testimonial, follows, name_follows, merged_into FROM people WHERE id = ?').get(dia.id)).toEqual({ handle: 'Dia Mond', platform: 'facebook', times: 0, note: '', owed: '', testimonial: '', follows: 0, name_follows: 1, merged_into: lady.id })
    expect(world.engine.calls).toHaveLength(0)
  })

  it('caps the one note, and makes the person the owner\'s when either was', async () => {
    const { lady } = await two()
    const typed = await call('people.save', { productId: pid(), handle: 'Diana at the fair', note: 'b'.repeat(900) })
    await call('people.save', { productId: pid(), id: lady.id, note: 'a'.repeat(900) })
    const { person } = await call('people.join', { id: typed.id, intoId: lady.id })
    expect(person.note).toHaveLength(1000)
    expect(person.note.startsWith(`${'a'.repeat(900)}\n\nb`)).toBe(true)
    expect(person.origin).toBe('owner')
    // One person added by hand, not two.
    expect((await page()).counts.mine).toBe(1)
  })

  it('is found by either name: the platform filter, the search, the counts and the platforms', async () => {
    const { lady, dia } = await two()
    await call('people.join', { id: dia.id, intoId: lady.id })
    expect(await handles({ platform: 'facebook' })).toEqual(['bystander', '@di_amond_lady'])
    expect(await handles({ platform: 'instagram' })).toEqual(['@di_amond_lady'])
    expect((await page({ platform: 'facebook' })).counts).toMatchObject({ all: 2, comment: 2, reply: 1, mention: 1 })
    expect(await handles({ query: 'dia mo' })).toEqual(['@di_amond_lady'])
    expect((await page({ query: 'DIA MOND' })).counts).toMatchObject({ all: 1, reply: 1 })
    expect(await handles({ query: 'amond_lady' })).toEqual(['@di_amond_lady'])
    expect(await handles({ channelId: fb.id, kinds: ['mention'] })).toEqual(['@di_amond_lady'])
    expect((await page()).platforms).toEqual(['facebook', 'instagram'])
    expect((await page()).people.find((p) => p.id === lady.id)?.names.map((x) => x.handle)).toEqual(['Dia Mond'])
    expect((await call('people.list', { productId: pid() })).find((p) => p.id === lady.id)?.names).toHaveLength(1)
  })

  it('keeps what is read later under either name on the one person: comments, followers, likes', async () => {
    const { lady, dia } = await two()
    await call('people.join', { id: dia.id, intoId: lady.id })
    book().metMany(pid(), [meeting('dia mond', 'facebook', 'comment', 0, { channelId: fb.id, text: 'Face three.' }), meeting('di_amond_lady', 'instagram', 'comment', 0, { channelId: insta.id, text: 'Insta three.' })])
    expect(book().liked(fb, { url: 'https://www.facebook.com/p/9', title: 'News' }, [{ handle: 'Dia Mond' }], ago(0))).toBe(1)
    expect(book().followers(fb, [{ handle: 'Dia Mond' }], ago(0), true)).toMatchObject({ following: 1, added: 1 })
    expect(await handles()).toEqual(['bystander', '@di_amond_lady'])
    expect(await byHandle('@di_amond_lady')).toMatchObject({ times: 8, follows: true })
    expect(world.core.db.prepare('SELECT COUNT(*) AS n FROM people').get()).toEqual({ n: 3 })

    // The comment path: a comment under the owner's own post by the joined name.
    world.connector.addDiscussion({ externalId: 'd1', author: 'brand_account' })
    world.connector.addComment('d1', { externalId: 't1_x', author: 'Dia Mond', body: 'From the sync.' })
    world.core.db.prepare("UPDATE people SET platform = 'fake' WHERE id = ?").run(dia.id)
    expect((await world.monitor.runChannel(world.channel.id)).status).toBe('ok')
    expect(sync().syncProduct(pid())).toBe(0)
    expect((await kindsOf(lady.id))).toContain('comment:From the sync.')
    expect(world.core.db.prepare('SELECT COUNT(*) AS n FROM people').get()).toEqual({ n: 3 })
  })

  it('judges each name by its own list: a whole list of one platform takes no follow from the other name', async () => {
    const { lady, dia } = await two()
    book().followers(insta, [{ handle: 'di_amond_lady' }, { handle: 'other_fan' }], ago(6), true)
    book().followers(fb, [{ handle: 'Dia Mond' }], ago(5), true)
    await call('people.join', { id: dia.id, intoId: lady.id })
    // Instagram's whole list without her: only that name stops following; she still follows on Facebook.
    expect(book().followers(insta, [{ handle: 'other_fan' }], ago(1), true)).toEqual({ following: 1, added: 0, lost: 0 })
    expect(await byHandle('@di_amond_lady')).toMatchObject({ follows: true })
    // Facebook's whole list without her: now nobody of her names follows.
    expect(book().followers(fb, [], ago(0), true)).toEqual({ following: 0, added: 0, lost: 1 })
    expect(await byHandle('@di_amond_lady')).toMatchObject({ follows: false })
    expect(await handles({ follows: true })).toEqual(['other_fan'])
    // Back on Instagram: she follows again.
    book().followers(insta, [{ handle: 'di_amond_lady' }], ago(0), false)
    expect(await byHandle('@di_amond_lady')).toMatchObject({ follows: true })
  })

  it('leaves no chains: joining a person with names, or into a name, ends at one person', async () => {
    const { lady, dia } = await two()
    const third = await call('people.save', { productId: pid(), handle: 'Diana M.', platform: 'linkedin' })
    await call('people.join', { id: dia.id, intoId: lady.id })
    // Into a name: it is the person the name is joined to. A person with names: they come along.
    const fourth = await call('people.save', { productId: pid(), handle: 'd_mond', platform: 'x' })
    expect((await call('people.join', { id: third.id, intoId: dia.id })).person.id).toBe(lady.id)
    const all = await call('people.join', { id: lady.id, intoId: fourth.id })
    expect(all.person).toMatchObject({ id: fourth.id, times: 4, origin: 'owner' })
    expect(all.person.names.map((x) => x.handle).sort()).toEqual(['@di_amond_lady', 'Dia Mond', 'Diana M.'])
    expect(world.core.db.prepare('SELECT COUNT(*) AS n FROM people WHERE merged_into IS NOT NULL AND merged_into <> ?').get(fourth.id)).toEqual({ n: 0 })
    expect(await handles()).toEqual(['bystander', 'd_mond'])
    await expect(call('people.join', { id: dia.id, intoId: fourth.id })).rejects.toMatchObject({ code: 'invalid_input', message: 'These two are one person already.' })
  })

  it('is refused in words: with themselves, across products, with somebody deleted', async () => {
    const { lady, dia } = await two()
    await expect(call('people.join', { id: lady.id, intoId: lady.id })).rejects.toMatchObject({ code: 'invalid_input', message: 'A person cannot be joined with themselves: choose somebody else.' })
    const other = world.addProduct('Other')
    const stranger = await call('people.save', { productId: other.id, handle: 'elsewhere' })
    await expect(call('people.join', { id: stranger.id, intoId: lady.id })).rejects.toMatchObject({ code: 'invalid_input', message: 'These two people belong to different products, so they cannot be joined.' })
    await call('people.remove', { id: dia.id })
    await expect(call('people.join', { id: dia.id, intoId: lady.id })).rejects.toMatchObject({ code: 'not_found', message: 'That person is not kept any more.' })
    await expect(call('people.join', { id: lady.id, intoId: dia.id })).rejects.toMatchObject({ code: 'not_found' })
    await expect(call('people.join', { id: lady.id, intoId: 'nobody' })).rejects.toMatchObject({ code: 'not_found' })
    expect(await handles()).toEqual(['bystander', '@di_amond_lady'])
  })

  it('offers who to join with: not the person, not a name, not the hidden; by a handle or the latest met', async () => {
    const { lady, dia } = await two()
    const third = await call('people.save', { productId: pid(), handle: 'Diana M.', platform: 'linkedin' })
    book().metMany(pid(), Array.from({ length: 30 }, (_, i) => meeting(`crowd_${i}`, 'facebook', 'comment', 30 + i)))
    const first = await call('people.joinCandidates', { id: lady.id })
    expect(first).toHaveLength(20)
    expect(first.slice(0, 3).map((p) => p.handle)).toEqual(['Diana M.', 'Dia Mond', 'bystander'])
    expect((await call('people.joinCandidates', { id: lady.id, query: 'DIA' })).map((p) => p.handle)).toEqual(['Diana M.', 'Dia Mond'])
    expect(await call('people.joinCandidates', { id: lady.id, query: 'crowd', limit: 500 })).toHaveLength(20)
    expect(await call('people.joinCandidates', { id: lady.id, query: 'crowd', limit: 3 })).toHaveLength(3)
    await call('people.join', { id: dia.id, intoId: third.id })
    await call('people.remove', { id: (await byHandle('bystander')).id })
    const found = await call('people.joinCandidates', { id: lady.id, query: 'mond' })
    // The person is found by the handle of a name, and carries it.
    expect(found.map((p) => [p.handle, p.names.map((x) => x.handle)])).toEqual([['Diana M.', ['Dia Mond']]])
    expect(await call('people.joinCandidates', { id: lady.id, query: 'bystander' })).toEqual([])
    expect(await call('people.joinCandidates', { id: lady.id, query: 'di_amond' })).toEqual([])
  })
})

describe('separating a name', () => {
  it('gives it back exactly the meetings met under it, also those that came after the join; the owner\'s words stay', async () => {
    const { lady, dia } = await two()
    book().followers(fb, [{ handle: 'Dia Mond' }], ago(5), false)
    await call('people.save', { productId: pid(), id: dia.id, note: 'Wrote on the Page.' })
    await call('people.join', { id: dia.id, intoId: lady.id })
    book().metMany(pid(), [meeting('Dia Mond', 'facebook', 'comment', 0, { channelId: fb.id, text: 'Face three.' }), meeting('di_amond_lady', 'instagram', 'comment', 0, { channelId: insta.id, text: 'Insta three.' })])

    const apart = await call('people.separate', { id: dia.id })
    expect(apart).toMatchObject({ id: dia.id, handle: 'Dia Mond', platform: 'facebook', times: 4, firstSeenAt: ago(20), lastSeenAt: ago(0), follows: true, followedAt: ago(5), note: '', names: [] })
    expect((await kindsOf(dia.id)).sort()).toEqual(['comment:Face one.', 'comment:Face three.', 'follow:', 'mention:Face two.'])
    const left = await byHandle('@di_amond_lady')
    expect(left).toMatchObject({ times: 3, firstSeenAt: ago(9), lastSeenAt: ago(0), follows: false, note: 'Wrote on the Page.', names: [] })
    expect((await kindsOf(lady.id)).sort()).toEqual(['comment:Insta one.', 'comment:Insta three.', 'reply:Insta two.'])
    expect(await handles()).toEqual(['bystander', '@di_amond_lady', 'Dia Mond'])
    // What is read now goes to each of them again.
    book().met(pid(), meeting('Dia Mond', 'facebook', 'comment', 0, { channelId: fb.id }))
    expect((await byHandle('Dia Mond')).times).toBe(5)
    expect((await byHandle('@di_amond_lady')).times).toBe(3)
    await expect(call('people.separate', { id: dia.id })).rejects.toMatchObject({ code: 'invalid_state', message: 'This person is not joined to anybody.' })
    await expect(call('people.separate', { id: 'nobody' })).rejects.toMatchObject({ code: 'not_found' })
  })
})

describe('deleting a person with other names', () => {
  it('hides the names with them: read again they do not come back, and they cannot be separated', async () => {
    const { lady, dia } = await two()
    await call('people.join', { id: dia.id, intoId: lady.id })
    expect(await call('people.remove', { id: lady.id })).toEqual({ removed: true })
    expect(await handles()).toEqual(['bystander'])
    book().metMany(pid(), [meeting('Dia Mond', 'facebook', 'comment', 0, { channelId: fb.id }), meeting('di_amond_lady', 'instagram', 'comment', 0, { channelId: insta.id })])
    book().followers(fb, [{ handle: 'Dia Mond' }], ago(0), true)
    expect(await handles()).toEqual(['bystander'])
    expect((await page()).platforms).toEqual(['facebook'])
    expect(world.core.db.prepare('SELECT COUNT(*) AS n FROM people').get()).toEqual({ n: 3 })
    await expect(call('people.separate', { id: dia.id })).rejects.toMatchObject({ code: 'invalid_state', message: 'The person this name was joined to was deleted, so it cannot be separated. Add the person again first.' })
    await expect(call('people.get', { id: dia.id })).rejects.toMatchObject({ code: 'not_found' })
    expect(await call('people.joinCandidates', { id: (await byHandle('bystander')).id, query: 'mond' })).toEqual([])

    // The owner types the Facebook name by hand: the whole person is back, with both names and everything read.
    const back = await call('people.save', { productId: pid(), handle: 'Dia Mond', platform: 'facebook', note: 'Back.' })
    expect(back).toMatchObject({ id: lady.id, handle: '@di_amond_lady', origin: 'owner', note: 'Back.', times: 7, names: [{ id: dia.id, handle: 'Dia Mond', platform: 'facebook', profileUrl: '' }] })
    expect(await handles()).toEqual(['bystander', '@di_amond_lady'])
    expect((await call('people.separate', { id: dia.id })).times).toBe(4)
  })

  it('a hand-typed person nobody met, with a name, is hidden too, not deleted from under the name', async () => {
    const { dia } = await two()
    const typed = await call('people.save', { productId: pid(), handle: 'Diana at the fair' })
    await call('people.join', { id: dia.id, intoId: typed.id })
    await call('people.separate', { id: dia.id })
    await call('people.join', { id: dia.id, intoId: typed.id })
    await call('people.remove', { id: typed.id })
    expect(world.core.db.prepare('SELECT removed_at IS NOT NULL AS hidden, merged_into FROM people WHERE id = ?').get(dia.id)).toEqual({ hidden: 1, merged_into: typed.id })
  })
})
