// The people met: those the owner typed (DEC-066) and those the application read of, listed in pages, with the owner's notes on them.
import { afterEach, describe, expect, it } from 'vitest'
import { MAX_PEOPLE, type InteractionKind, type PeoplePageQuery } from '../../shared/people'
import { localDay } from '../../shared/seasonal'
import type { Meeting, PeopleBook } from './people-book'
import { closeWorld, makeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => closeWorld(world))
const pid = (): string => world.product.id
const call: World['core']['router']['call'] = (method, args) => world.core.router.call(method, args)
const book = (): PeopleBook => (world.core.services.people as { book: PeopleBook }).book
const DAY = 86_400_000
const ago = (days: number): string => new Date(world.clock.now().getTime() - days * DAY).toISOString()
let n = 0
const meeting = (handle: string, kind: InteractionKind, daysAgo: number, over: Partial<Meeting> = {}): Meeting => {
  n += 1
  return { platform: 'reddit', handle, kind, channelId: world.channel.id, at: ago(daysAgo), url: `https://www.reddit.com/c/${n}`, postTitle: 'A post', text: 'Words.', sourceKey: `t${n}`, ...over }
}
const page = async (query: Omit<PeoplePageQuery, 'productId'> = {}) => call('people.page', { productId: pid(), ...query })
const handles = async (query: Omit<PeoplePageQuery, 'productId'> = {}): Promise<string[]> => (await page(query)).people.map((p) => p.handle)

describe('the people the owner types', () => {
  it('are kept by the owner\'s hand, and the AI is never asked', async () => {
    world = makeWorld()
    expect(await call('people.list', { productId: pid() })).toEqual([])
    expect(await page()).toEqual({ total: 0, people: [], counts: { all: 0, comment: 0, reply: 0, mention: 0, follow: 0, like: 0, notes: 0, owed: 0, testimonials: 0, mine: 0 }, platforms: [] })
    const a = await call('people.save', { productId: pid(), handle: '  u/moon_reader ', platform: 'reddit', where: 'r/beginnerastrology', note: 'Asked about birth times.\nLiked the answer.' })
    expect(a).toMatchObject({ handle: 'u/moon_reader', where: 'r/beginnerastrology', note: 'Asked about birth times. Liked the answer.', owed: '', permission: 'none', origin: 'owner', times: 0, lastSeenAt: null, lastKind: '', follows: false, profileUrl: 'https://www.reddit.com/user/moon_reader' })
    world.clock.advance(60_000)
    const b = await call('people.save', { productId: pid(), handle: '@clay', testimonial: 'The first chart I understood.', testimonialSource: 'https://www.instagram.com/p/x', permission: 'given' })
    expect(b).toMatchObject({ testimonial: 'The first chart I understood.', testimonialSource: 'https://www.instagram.com/p/x', permission: 'given', profileUrl: '' })
    expect((await call('people.list', { productId: pid() })).map((p) => p.handle)).toEqual(['@clay', 'u/moon_reader'])

    // The latest edited stands first; something owed no longer does by itself; a permission without words is not kept.
    world.clock.advance(60_000)
    const changed = await call('people.save', { productId: pid(), id: a.id, handle: 'u/moon_reader', owed: 'Send the guide', permission: 'given' })
    expect(changed).toMatchObject({ id: a.id, owed: 'Send the guide', permission: 'none', note: '' })
    expect(await handles()).toEqual(['u/moon_reader', '@clay'])
    world.clock.advance(60_000)
    await call('people.save', { productId: pid(), id: b.id, handle: '@clay_pots', platform: 'instagram', testimonial: 'The first chart I understood.', permission: 'given' })
    expect(await handles()).toEqual(['@clay_pots', 'u/moon_reader'])
    expect(await handles({ mark: 'owed' })).toEqual(['u/moon_reader'])
    expect((await call('people.get', { id: b.id })).person).toMatchObject({ handle: '@clay_pots', profileUrl: 'https://www.instagram.com/clay_pots/' })

    await expect(call('people.save', { productId: pid(), handle: ' ' })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(call('people.save', { productId: pid(), handle: 'x', testimonial: 'Good', testimonialSource: 'javascript:alert(1)' })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(call('people.save', { productId: pid(), id: 'nobody', handle: 'x' })).rejects.toMatchObject({ code: 'not_found' })
    expect(await call('people.remove', { id: b.id })).toEqual({ removed: true })
    await expect(call('people.remove', { id: b.id })).rejects.toMatchObject({ code: 'not_found' })
    await expect(call('people.get', { id: b.id })).rejects.toMatchObject({ code: 'not_found' })
    expect(await call('people.list', { productId: pid() })).toHaveLength(1)
    // Nobody met this one, so the row is gone outright.
    expect(world.core.db.prepare('SELECT COUNT(*) AS n FROM people').get()).toEqual({ n: 1 })
    expect(world.engine.calls).toHaveLength(0)
  })

  it('are at most 500 by hand, whoever else the application met', async () => {
    world = makeWorld()
    book().metMany(pid(), Array.from({ length: 30 }, (_, i) => meeting(`met_${i}`, 'comment', 1)))
    const insert = world.core.db.prepare("INSERT INTO people (id, product_id, handle, handle_key, origin, created_at, updated_at) VALUES (?, ?, ?, ?, 'owner', ?, ?)")
    const now = world.clock.now().toISOString()
    for (let i = 0; i < MAX_PEOPLE - 1; i++) insert.run(`hand-${i}`, pid(), `hand_${i}`, `hand_${i}`, now, now)
    await call('people.save', { productId: pid(), handle: 'the last one' })
    await expect(call('people.save', { productId: pid(), handle: 'one too many' })).rejects.toMatchObject({ code: 'invalid_state' })
    // The application goes on meeting people, and the owner goes on writing about them.
    expect(book().met(pid(), meeting('met_later', 'comment', 0))).toBe(true)
    const met = (await page({ query: 'met_later' })).people[0]
    expect(await call('people.save', { productId: pid(), id: met.id, note: 'Kind words.' })).toMatchObject({ note: 'Kind words.', origin: 'app' })
    expect((await page()).counts).toMatchObject({ all: MAX_PEOPLE + 31, mine: MAX_PEOPLE })
    // The whole-list call gives the first 500 only.
    expect(await call('people.list', { productId: pid() })).toHaveLength(MAX_PEOPLE)
  })
})

describe('a person the application met', () => {
  it('keeps the handle and the platform the site gave: the owner edits only the notes', async () => {
    world = makeWorld()
    book().met(pid(), meeting('moon_reader', 'comment', 2))
    const met = (await page()).people[0]
    world.clock.advance(60_000)
    const saved = await call('people.save', { productId: pid(), id: met.id, handle: 'somebody else', platform: 'instagram', where: 'r/astrology', note: 'Asked twice.', owed: 'A guide', testimonial: 'Great app', permission: 'asked' })
    expect(saved).toMatchObject({ handle: 'moon_reader', platform: 'reddit', origin: 'app', where: 'r/astrology', note: 'Asked twice.', owed: 'A guide', testimonial: 'Great app', permission: 'asked', times: 1, updatedAt: world.clock.now().toISOString() })
    // What the application reads later does not touch the owner's fields or the time of the owner's edit.
    world.clock.advance(60_000)
    book().met(pid(), meeting('Moon_Reader', 'reply', 0))
    expect((await call('people.get', { id: met.id })).person).toMatchObject({ note: 'Asked twice.', times: 2, lastKind: 'reply', updatedAt: saved.updatedAt })
  })

  it('stays away once the owner deleted them, and comes back with the history when the owner types them in', async () => {
    world = makeWorld()
    book().met(pid(), meeting('moon_reader', 'comment', 2, { sourceKey: 'first' }))
    const met = (await page()).people[0]
    await call('people.save', { productId: pid(), id: met.id, note: 'Private words.' })
    expect(await call('people.remove', { id: met.id })).toEqual({ removed: true })
    expect((await page()).total).toBe(0)
    expect(await call('people.list', { productId: pid() })).toEqual([])
    await expect(call('people.get', { id: met.id })).rejects.toMatchObject({ code: 'not_found' })
    await expect(call('people.save', { productId: pid(), id: met.id, note: 'x' })).rejects.toMatchObject({ code: 'not_found' })
    // What the owner wrote is wiped; the row stays so the same person is known.
    expect(world.core.db.prepare('SELECT note, removed_at IS NOT NULL AS hidden FROM people WHERE id = ?').get(met.id)).toEqual({ note: '', hidden: 1 })

    // The same comment is read again, and a new one: nobody appears.
    book().metMany(pid(), [meeting('moon_reader', 'comment', 2, { sourceKey: 'first' }), meeting('u/Moon_Reader', 'reply', 0)])
    expect((await page()).total).toBe(0)
    expect((await page()).platforms).toEqual([])
    expect(world.core.db.prepare('SELECT COUNT(*) AS n FROM people').get()).toEqual({ n: 1 })

    // The owner adds them by hand: it is the same person, with everything that was read.
    const back = await call('people.save', { productId: pid(), handle: 'u/moon_reader', platform: 'reddit', note: 'Changed my mind.' })
    expect(back).toMatchObject({ id: met.id, origin: 'owner', handle: 'u/moon_reader', note: 'Changed my mind.', times: 2, lastKind: 'reply' })
    expect((await page()).total).toBe(1)
  })

  it('is not doubled when the owner types the same handle by hand', async () => {
    world = makeWorld()
    book().met(pid(), meeting('clay', 'comment', 1, { platform: 'instagram' }))
    const typed = await call('people.save', { productId: pid(), handle: '@Clay', platform: 'instagram', owed: 'A reply' })
    expect(typed).toMatchObject({ origin: 'owner', times: 1, owed: 'A reply', handle: '@Clay' })
    expect((await page()).total).toBe(1)
    // Removing a person the application met hides them, whoever added them.
    await call('people.remove', { id: typed.id })
    book().met(pid(), meeting('clay', 'comment', 0, { platform: 'instagram' }))
    expect((await page()).total).toBe(0)
  })
})

describe('the list in pages', () => {
  async function crowd(): Promise<void> {
    world = makeWorld()
    const other = world.addChannel({ target: 'r/other', platform: 'instagram' })
    world.core.db.prepare('UPDATE channels SET name = ? WHERE id = ?').run('My Instagram', other.id)
    book().metMany(pid(), [
      meeting('ann', 'comment', 40),
      meeting('ann', 'reply', 3),
      meeting('ann', 'comment', 1, { channelId: other.id }),
      meeting('ben', 'mention', 10),
      meeting('cy', 'comment', 20, { platform: 'instagram', channelId: other.id }),
      meeting('cy', 'like', 2, { platform: 'instagram', channelId: other.id }),
      meeting('dee', 'comment', 5)
    ])
    book().followers(other, [{ handle: 'cy' }, { handle: 'eve' }], ago(4), true)
    const dee = (await page({ query: 'dee' })).people[0]
    await call('people.save', { productId: pid(), id: dee.id, note: '100% happy_user', owed: 'A guide' })
    world.clock.advance(1000)
    await call('people.save', { productId: pid(), handle: 'Zoë by hand', where: 'A fair in Åre', testimonial: 'Чудесно!', permission: 'given' })
  }

  it('orders by the last meeting, by how often, by who is new, by name', async () => {
    await crowd()
    // The hand-typed one stands where the owner's last edit puts her: just now.
    expect(await handles()).toEqual(['Zoë by hand', 'ann', 'cy', 'eve', 'dee', 'ben'])
    // As many meetings: the one met later first. Nobody met the hand-typed one.
    expect(await handles({ sort: 'times' })).toEqual(['ann', 'cy', 'eve', 'dee', 'ben', 'Zoë by hand'])
    expect(await handles({ sort: 'first' })).toEqual(['Zoë by hand', 'eve', 'dee', 'ben', 'cy', 'ann'])
    expect(await handles({ sort: 'name' })).toEqual(['ann', 'ben', 'cy', 'dee', 'eve', 'Zoë by hand'])
  })

  it('cuts pages and keeps the limits', async () => {
    await crowd()
    const first = await page({ sort: 'name', limit: 2 })
    expect(first.total).toBe(6)
    expect(first.people.map((p) => p.handle)).toEqual(['ann', 'ben'])
    expect(await handles({ sort: 'name', limit: 2, offset: 4 })).toEqual(['eve', 'Zoë by hand'])
    expect(await handles({ sort: 'name', limit: 2, offset: 10 })).toEqual([])
    expect(await handles({ sort: 'name', limit: 0 })).toHaveLength(1)
    expect(await handles({ sort: 'name', limit: -5, offset: -3 })).toHaveLength(1)
    book().metMany(pid(), Array.from({ length: 300 }, (_, i) => meeting(`crowd_${i}`, 'comment', 1)))
    expect((await page()).people).toHaveLength(50)
    expect((await page({ limit: 5000 })).people).toHaveLength(200)
    expect((await page({ limit: 5000 })).total).toBe(306)
  })

  it('filters by kind, follows, platform, channel, period and the owner\'s marks, and counts the chips', async () => {
    await crowd()
    const all = await page()
    expect(all.counts).toEqual({ all: 6, comment: 3, reply: 1, mention: 1, follow: 2, like: 1, notes: 1, owed: 1, testimonials: 1, mine: 1 })
    expect(all.platforms).toEqual(['instagram', 'reddit'])
    expect(await handles({ kinds: ['reply'] })).toEqual(['ann'])
    expect((await handles({ kinds: ['mention', 'like'] })).sort()).toEqual(['ben', 'cy'])
    expect((await handles({ follows: true })).sort()).toEqual(['cy', 'eve'])
    expect(await handles({ follows: false, kinds: ['comment'], sort: 'name' })).toEqual(['ann', 'dee'])
    expect((await handles({ platform: 'instagram' })).sort()).toEqual(['cy', 'eve'])
    expect(await handles({ mark: 'notes' })).toEqual(['dee'])
    expect(await handles({ mark: 'testimonials' })).toEqual(['Zoë by hand'])
    expect(await handles({ mark: 'mine' })).toEqual(['Zoë by hand'])

    // A chosen chip narrows the list and leaves the numbers on the chips as they were.
    const narrowed = await page({ kinds: ['reply'], mark: 'owed', follows: true })
    expect(narrowed.total).toBe(0)
    expect(narrowed.counts).toEqual(all.counts)

    // A period: only who was met in it, and a kind counts only inside it. Ann commented 40 days ago and yesterday in the other channel.
    const week = await page({ sinceDays: 7, sort: 'name' })
    expect(week.people.map((p) => p.handle)).toEqual(['ann', 'cy', 'dee', 'eve'])
    expect(week.counts).toMatchObject({ all: 4, comment: 2, reply: 1, mention: 0, follow: 2, like: 1, mine: 0 })
    expect(await handles({ sinceDays: 2 })).toEqual(['ann'])
    expect(await handles({ sinceDays: null, kinds: ['mention'] })).toEqual(['ben'])

    // A channel: only who was met through it.
    const other = (world.core.db.prepare("SELECT id FROM channels WHERE target = 'r/other'").get() as { id: string }).id
    const there = await page({ channelId: other, sort: 'name' })
    expect(there.people.map((p) => p.handle)).toEqual(['ann', 'cy', 'eve'])
    expect(there.counts).toMatchObject({ all: 3, comment: 2, reply: 0, follow: 2, like: 1 })
    expect(await handles({ channelId: other, sinceDays: 3, kinds: ['comment'] })).toEqual(['ann'])
    expect(await handles({ channelId: world.channel.id, kinds: ['reply'] })).toEqual(['ann'])

    // The meetings name their channel as the owner names it.
    const cy = there.people.find((p) => p.handle === 'cy')!
    const detail = await call('people.get', { id: cy.id })
    expect(detail.interactionsTotal).toBe(3)
    expect(detail.interactions.map((i) => [i.kind, i.channelName, i.platform])).toEqual([['like', 'My Instagram', 'instagram'], ['follow', 'My Instagram', 'instagram'], ['comment', 'My Instagram', 'instagram']])
    expect((await call('people.interactions', { id: cy.id, offset: 1, limit: 1 })).interactions.map((i) => i.kind)).toEqual(['follow'])
    // A channel that is gone leaves the meeting, with no name.
    world.core.db.prepare('DELETE FROM channels WHERE id = ?').run(other)
    expect((await call('people.get', { id: cy.id })).interactions.map((i) => [i.channelId, i.channelName, i.platform])).toEqual([[null, '', 'instagram'], [null, '', 'instagram'], [null, '', 'instagram']])
  })

  it('searches the handle, the place and the owner\'s words, in any case and any script, and takes % and _ as they are written', async () => {
    await crowd()
    expect(await handles({ query: ' ANN ' })).toEqual(['ann'])
    expect(await handles({ query: 'åre' })).toEqual(['Zoë by hand'])
    expect(await handles({ query: 'ZOË' })).toEqual(['Zoë by hand'])
    expect(await handles({ query: 'чудесно' })).toEqual(['Zoë by hand'])
    expect(await handles({ query: 'a guide' })).toEqual(['dee'])
    expect(await handles({ query: '100%' })).toEqual(['dee'])
    expect(await handles({ query: 'happy_user' })).toEqual(['dee'])
    // Were they wildcards, these would find everybody or somebody.
    expect(await handles({ query: '%' })).toEqual(['dee'])
    expect(await handles({ query: '_' })).toEqual(['dee'])
    expect(await handles({ query: 'happy%user' })).toEqual([])
    expect(await handles({ query: 'a_n' })).toEqual([])
    expect(await handles({ query: '\\' })).toEqual([])
    const found = await page({ query: 'e', kinds: ['follow'] })
    expect(found.people.map((p) => p.handle)).toEqual(['eve'])
    // ben, dee, eve and the hand-typed one have an "e" somewhere.
    expect(found.counts).toMatchObject({ all: 4, follow: 1, mention: 1, notes: 1 })
  })

  it('answers fast with 5 000 people and 20 000 meetings', async () => {
    world = makeWorld()
    const kinds: InteractionKind[] = ['comment', 'reply', 'mention', 'like']
    for (let part = 0; part < 4; part++) {
      book().metMany(pid(), Array.from({ length: 5000 }, (_, i) => meeting(`person_${i}`, kinds[(i + part) % 4]!, (i + part * 7) % 90, { sourceKey: `p${part}-${i}`, text: `words ${i}` })))
    }
    expect(world.core.db.prepare('SELECT COUNT(*) AS n FROM people_interactions').get()).toEqual({ n: 20_000 })
    const timed = async (query: Omit<PeoplePageQuery, 'productId'>) => {
      const started = performance.now()
      const result = await page(query)
      return { result, ms: performance.now() - started }
    }
    const plain = await timed({})
    expect(plain.result.total).toBe(5000)
    expect(plain.result.people).toHaveLength(50)
    expect(plain.ms).toBeLessThan(300)
    const narrowed = await timed({ query: 'person_4', kinds: ['reply', 'mention'], sinceDays: 30, channelId: world.channel.id, sort: 'times', offset: 100 })
    expect(narrowed.result.counts.all).toBeGreaterThan(0)
    expect(narrowed.ms).toBeLessThan(300)
  })
})

describe('the "people" goal', () => {
  it('counts the people the owner added or wrote about, not everyone the application met', async () => {
    world = makeWorld()
    const day = (offset: number): string => localDay(world.clock.now().getTime() + offset * DAY)
    const product = await call('products.saveGoal', { id: pid(), goal: { targetAction: 'Know my audience', successMetrics: [], notes: '' } })
    const goalId = product.goals[product.goals.length - 1]!.id
    // Before the goal: one typed, one met and written about. Neither counts.
    await call('people.save', { productId: pid(), handle: 'early bird' })
    book().metMany(pid(), [meeting('noted_before', 'comment', 3), meeting('noted_after', 'comment', 3), meeting('never_noted', 'comment', 3)])
    const byHandle = async (handle: string) => (await page({ query: handle })).people[0]
    await call('people.save', { productId: pid(), id: (await byHandle('noted_before')).id, note: 'Before the goal.' })
    world.clock.advance(60_000)
    await call('goals.setTarget', { productId: pid(), goalId, target: { measure: 'people', number: 3, by: day(7) } })
    const count = async (): Promise<number> => (await call('goals.progress', { productId: pid() }))[0]!.count
    world.clock.advance(60_000)
    expect(await count()).toBe(0)

    // The application meets a hundred more: still nothing.
    book().metMany(pid(), Array.from({ length: 100 }, (_, i) => meeting(`stranger_${i}`, 'comment', 0)))
    expect(await count()).toBe(0)
    // One typed by hand, one met earlier and written about now: two.
    await call('people.save', { productId: pid(), handle: 'new friend' })
    const after = await byHandle('noted_after')
    await call('people.save', { productId: pid(), id: after.id, owed: 'A guide' })
    expect(await count()).toBe(2)
    // Editing them again counts nobody twice, an old note edited now does not start to count, and only a place written is not "wrote about".
    world.clock.advance(60_000)
    await call('people.save', { productId: pid(), id: after.id, owed: 'A guide', note: 'And a note.' })
    await call('people.save', { productId: pid(), id: (await byHandle('noted_before')).id, note: 'Edited later.' })
    await call('people.save', { productId: pid(), id: (await byHandle('never_noted')).id, where: 'r/astrology' })
    expect(await count()).toBe(2)
    // Words taken back, or the person deleted: not counted any more.
    await call('people.save', { productId: pid(), id: after.id })
    expect(await count()).toBe(1)
    await call('people.remove', { id: (await byHandle('new friend')).id })
    expect(await count()).toBe(0)
  })
})
