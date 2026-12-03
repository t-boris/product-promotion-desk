// The book of the people the application met: who is the same person, what is kept once, who is never a person.
import { afterEach, describe, expect, it } from 'vitest'
import { handleKey } from '../../shared/people'
import type { Channel } from '../../shared/types'
import type { Meeting, PeopleBook } from './people-book'
import { closeWorld, makeWorld, type World } from './test-fixture'
import { normalizeIdentity } from './util'

let world: World
afterEach(async () => closeWorld(world))

const pid = (): string => world.product.id
const book = (): PeopleBook => (world.core.services.people as { book: PeopleBook }).book
const call: World['core']['router']['call'] = (method, args) => world.core.router.call(method, args)
const AT = '2026-11-05T10:00:00.000Z'
let n = 0
const meeting = (over: Partial<Meeting> = {}): Meeting => {
  n += 1
  return { platform: 'instagram', handle: '@clay', kind: 'comment', channelId: world.channel.id, at: AT, url: `https://www.instagram.com/p/x/c/${n}`, postTitle: 'A chart with houses', text: 'Lovely chart!', sourceKey: `k${n}`, ...over }
}
const people = async () => (await call('people.page', { productId: pid() })).people
const events = (): string[] => {
  const seen: string[] = []
  world.core.events.subscribe((event) => {
    if (event.type === 'changed') seen.push(event.scope)
  })
  return seen
}

describe('a person met by the application', () => {
  it('is added with what the site says, and the same handle in another spelling is the same person', async () => {
    world = makeWorld()
    expect(book().met(pid(), meeting({ handle: '@Clay_Pots' }))).toBe(true)
    expect(book().met(pid(), meeting({ handle: 'clay_pots', kind: 'reply', at: '2026-11-07T10:00:00.000Z', text: 'x'.repeat(500) }))).toBe(true)
    const [person, ...rest] = await people()
    expect(rest).toEqual([])
    expect(person).toMatchObject({ handle: '@Clay_Pots', platform: 'instagram', origin: 'app', profileUrl: 'https://www.instagram.com/Clay_Pots/', times: 2, firstSeenAt: AT, lastSeenAt: '2026-11-07T10:00:00.000Z', lastKind: 'reply', follows: false, note: '' })
    const detail = await call('people.get', { id: person.id })
    expect(detail.interactionsTotal).toBe(2)
    expect(detail.interactions.map((i) => i.kind)).toEqual(['reply', 'comment'])
    expect(detail.interactions[0].text).toHaveLength(300)
    expect(detail.interactions[1]).toMatchObject({ postTitle: 'A chart with houses', text: 'Lovely chart!', channelId: world.channel.id, channelName: world.channel.target, platform: 'fake' })
    // The same handle on another platform is somebody else.
    book().met(pid(), meeting({ handle: 'clay_pots', platform: 'reddit' }))
    expect((await people()).map((p) => p.platform).sort()).toEqual(['instagram', 'reddit'])
  })

  it('gives handles the key the own-login rule gives identities', () => {
    for (const text of [' u/Brand_Account ', '/u/Moon', '@Clay', 'Plain Name', 'U/Loud', '']) expect(handleKey(text)).toBe(normalizeIdentity(text))
  })

  it('keeps a meeting once: reading it again adds nothing and tells nobody', async () => {
    world = makeWorld()
    const one = meeting()
    expect(book().metMany(pid(), [one, meeting({ handle: 'other' })])).toBe(2)
    const seen = events()
    expect(book().metMany(pid(), [one])).toBe(0)
    expect(book().met(pid(), one)).toBe(false)
    expect(seen).toEqual([])
    expect((await people()).find((p) => p.handle === '@clay')?.times).toBe(1)
    // One event for a whole batch, and one for many batches held together.
    book().metMany(pid(), [meeting(), meeting(), meeting()])
    expect(seen).toEqual(['people'])
    const release = book().hold()
    book().metMany(pid(), [meeting()])
    book().metMany(pid(), [meeting()])
    expect(seen).toEqual(['people'])
    release()
    expect(seen).toEqual(['people', 'people'])
    const nothing = book().hold()
    book().metMany(pid(), [one])
    nothing()
    expect(seen).toEqual(['people', 'people'])
  })

  it('names a comment an answer or a mention when that is learned later, and never the other way', async () => {
    world = makeWorld()
    book().met(pid(), meeting({ sourceKey: 'same', kind: 'comment' }))
    expect(book().met(pid(), meeting({ sourceKey: 'same', kind: 'reply' }))).toBe(true)
    expect(book().met(pid(), meeting({ sourceKey: 'same', kind: 'comment' }))).toBe(false)
    expect((await people())[0]).toMatchObject({ times: 1, lastKind: 'reply' })
  })

  it('joins a person the owner typed by hand, who stays the owner\'s', async () => {
    world = makeWorld()
    const typed = await call('people.save', { productId: pid(), handle: '@Clay', platform: 'instagram', note: 'Met at a fair.' })
    const loose = await call('people.save', { productId: pid(), handle: 'u/moon_reader' })
    world.clock.advance(60_000)
    book().metMany(pid(), [meeting({ handle: 'clay' }), meeting({ handle: 'Moon_Reader', platform: 'reddit' })])
    const all = await people()
    expect(all).toHaveLength(2)
    expect(all.find((p) => p.id === typed.id)).toMatchObject({ origin: 'owner', handle: '@Clay', note: 'Met at a fair.', times: 1, updatedAt: typed.updatedAt, profileUrl: 'https://www.instagram.com/Clay/' })
    // Typed with no platform: the one person of that handle is the one met; the profile's address comes from where they were met.
    expect(all.find((p) => p.id === loose.id)).toMatchObject({ origin: 'owner', platform: '', times: 1, profileUrl: 'https://www.reddit.com/user/Moon_Reader' })
  })

  it('does not guess between two hand-typed people of the same handle and no platform', async () => {
    world = makeWorld()
    await call('people.save', { productId: pid(), handle: 'sam' })
    await call('people.save', { productId: pid(), handle: 'Sam' })
    book().met(pid(), meeting({ handle: '@sam' }))
    const all = await people()
    expect(all).toHaveLength(3)
    expect(all.filter((p) => p.origin === 'app')).toHaveLength(1)
  })

  it('skips authors that name nobody, and never adds a login of the product', async () => {
    world = makeWorld()
    world.addAccount({ identity: 'u/Second_Voice' })
    const skipped = ['', '  ', '[deleted]', '[removed]', 'Somebody on Instagram', 'Somebody on X', 'someone', 'brand_account', '@Brand_Account', 'second_voice']
    expect(book().metMany(pid(), skipped.map((handle) => meeting({ handle })))).toBe(0)
    expect(await people()).toEqual([])
    // A platform's own robot is nobody either.
    expect(book().met(pid(), meeting({ handle: 'AutoModerator', platform: 'reddit' }))).toBe(false)
  })

  it('writes thousands of meetings in one go', async () => {
    world = makeWorld()
    const many = Array.from({ length: 4000 }, (_, i) => meeting({ handle: `user_${i % 1500}`, sourceKey: `bulk${i}` }))
    const started = performance.now()
    expect(book().metMany(pid(), many)).toBe(4000)
    expect(performance.now() - started).toBeLessThan(2000)
    expect((await call('people.page', { productId: pid() })).total).toBe(1500)
  })
})

describe('followers and likes', () => {
  const channel = (): Channel => world.addChannel({ platform: 'instagram', target: 'www.instagram.com' })

  it('marks who follows; a whole list takes the follow from those gone, a partial one from nobody', async () => {
    world = makeWorld()
    const ch = channel()
    expect(book().followers(ch, [{ handle: '@ann' }, { handle: 'ben' }, { handle: 'brand_account' }], AT, false)).toEqual({ following: 2, added: 2, lost: 0 })
    let all = await people()
    expect(all.map((p) => [p.handle, p.follows, p.followedAt, p.lastKind, p.times])).toEqual(expect.arrayContaining([['@ann', true, AT, 'follow', 1], ['ben', true, AT, 'follow', 1]]))
    expect(all).toHaveLength(2)

    // Read again, in part: nothing is added twice and nobody loses the follow.
    expect(book().followers(ch, [{ handle: 'ann' }], '2026-11-06T10:00:00.000Z', false)).toEqual({ following: 1, added: 0, lost: 0 })
    // Read whole without ben: he follows no more; the meeting stays.
    expect(book().followers(ch, [{ handle: 'ann' }, { handle: 'cy', profileUrl: 'https://www.instagram.com/cy.real/' }], '2026-11-07T10:00:00.000Z', true)).toEqual({ following: 2, added: 1, lost: 1 })
    all = await people()
    const ben = all.find((p) => p.handle === 'ben')!
    expect(ben).toMatchObject({ follows: false, times: 1, followedAt: AT })
    expect(all.find((p) => p.handle === '@ann')).toMatchObject({ follows: true, followedAt: AT, times: 1 })
    expect(all.find((p) => p.handle === 'cy')).toMatchObject({ follows: true, profileUrl: 'https://www.instagram.com/cy.real/' })
    expect((await call('people.get', { id: ben.id })).interactions.map((i) => [i.kind, i.at, i.text])).toEqual([['follow', AT, '']])

    // He follows again: the mark is back, dated now; still one meeting.
    book().followers(ch, [{ handle: 'ben' }], '2026-11-08T10:00:00.000Z', false)
    expect((await people()).find((p) => p.handle === 'ben')).toMatchObject({ follows: true, followedAt: '2026-11-08T10:00:00.000Z', times: 1 })
    expect((await call('people.page', { productId: pid(), follows: true })).total).toBe(3)
    expect((await call('people.page', { productId: pid(), follows: false })).total).toBe(0)
  })

  it('keeps a like once per person and post', async () => {
    world = makeWorld()
    const ch = channel()
    const post = { url: 'https://www.instagram.com/p/abc/', title: 'Houses explained' }
    expect(book().liked(ch, post, [{ handle: 'ann' }, { handle: '@dee' }, { handle: 'Somebody on Instagram' }], AT)).toBe(2)
    expect(book().liked(ch, post, [{ handle: '@ann' }], '2026-11-09T10:00:00.000Z')).toBe(0)
    expect(book().liked(ch, { url: 'https://www.instagram.com/p/def/', title: 'Another' }, [{ handle: 'ann' }], '2026-11-09T10:00:00.000Z')).toBe(1)
    const ann = (await people()).find((p) => p.handle === 'ann')!
    expect(ann).toMatchObject({ times: 2, lastKind: 'like', follows: false })
    expect((await call('people.get', { id: ann.id })).interactions.map((i) => [i.kind, i.url, i.postTitle])).toEqual([
      ['like', 'https://www.instagram.com/p/def/', 'Another'],
      ['like', post.url, post.title]
    ])
    expect((await call('people.page', { productId: pid(), kinds: ['like'] })).total).toBe(2)
  })
})

describe("a platform's own robot", () => {
  it('is never met, and one taken for a person before is removed with the logins at the next sync', () => {
    world = makeWorld()
    expect(book().met(pid(), meeting({ handle: 'AutoModerator' }))).toBe(false)
    // As an earlier version stored it.
    book().met(pid(), meeting({ handle: 'robot_then' }))
    world.core.db.prepare("UPDATE people SET handle = 'AutoModerator', handle_key = 'automoderator' WHERE handle_key = 'robot_then'").run()
    book().met(pid(), meeting({ handle: 'a_person' }))
    expect(book().forgetOwn(pid())).toBe(1)
    expect(world.core.db.prepare('SELECT handle FROM people ORDER BY handle').all()).toEqual([{ handle: 'a_person' }])
  })
})
