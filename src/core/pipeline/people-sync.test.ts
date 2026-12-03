// The people are filled from what the application read: the comments of the channels and the comments the AI read under posts.
import { afterEach, describe, expect, it } from 'vitest'
import type { WatchComment, WatchItem } from '../browser-agent/watch'
import type { RemoteInboxItem } from '../ports'
import { FindingStore } from './findings'
import { PeopleBook } from './people-book'
import { PeopleSync } from './people-sync'
import { closeWorld, makeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => closeWorld(world))

const pid = (): string => world.product.id
const sync = (): PeopleSync => (world.core.services.people as { sync: PeopleSync }).sync
const call: World['core']['router']['call'] = (method, args) => world.core.router.call(method, args)
const people = async () => (await call('people.page', { productId: pid(), sort: 'name' })).people
const meetings = async (handle: string) => {
  const person = (await people()).find((p) => p.handle === handle)
  return person ? (await call('people.get', { id: person.id })).interactions : []
}
const cycle = async (): Promise<void> => {
  expect((await world.monitor.runChannel(world.channel.id)).status).toBe('ok')
}
const count = (table: string): number => (world.core.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n

const inboxItem = (kind: RemoteInboxItem['kind'], externalId: string, author: string): RemoteInboxItem => ({
  kind,
  discussionExternalId: 'd9',
  discussionUrl: 'https://fake.test/r/test/comments/d9',
  discussionTitle: 'Post d9',
  comment: { externalId, parentExternalId: null, author, body: 'Have you seen what brand_account built?', url: `https://fake.test/r/test/comments/d9/${externalId}`, postedAt: '2026-11-03T10:00:00.000Z' }
})

const URL_ = 'https://www.instagram.com/p/abc/'
const watched = (comments: WatchComment[], over: Partial<WatchItem> = {}): WatchItem => ({
  url: URL_,
  title: 'Which app draws a chart with houses?',
  author: 'poster',
  label: 'notice',
  relation: 'Relates to the goal.',
  about: 'Somebody asks for a chart app.',
  thread: '',
  replyTo: '',
  comment: '',
  comments,
  analysis: '',
  topics: [],
  images: [],
  own: false,
  replies: null,
  score: null,
  ...over
})
const said = (author: string, text: string, depth = 0, url = ''): WatchComment => ({ author, text, depth, url })

describe('the comments of a channel', () => {
  it('make their authors people at the end of the check: a comment, an answer to the owner, a mention', async () => {
    world = makeWorld({ mode: 'approval' })
    world.connector.addDiscussion({ externalId: 'd1', title: 'Birth times', author: 'brand_account' })
    world.connector.addComment('d1', { externalId: 't1_mine', author: 'brand_account', body: 'It uses your birth time.' })
    world.connector.addComment('d1', { externalId: 't1_a', author: 'moon_reader', body: 'How does it work?', postedAt: '2026-11-02T08:00:00.000Z' })
    world.connector.addComment('d1', { externalId: 't1_b', author: 'star_gazer', body: 'Thanks, that helps!', parentExternalId: 't1_mine', postedAt: '2026-11-02T09:00:00.000Z' })
    await cycle()
    world.connector.inbox = [inboxItem('mention', 't1_m', 'far_away')]
    await cycle()
    await cycle()
    world.connector.inbox = [inboxItem('mention', 't1_m2', 'far_away'), inboxItem('reply_to_me', 't1_r', 'moon_reader')]
    await cycle()

    expect((await people()).map((p) => [p.handle, p.origin, p.platform, p.times, p.lastKind])).toEqual([
      ['far_away', 'app', 'fake', 2, 'mention'],
      ['moon_reader', 'app', 'fake', 2, 'reply'],
      ['star_gazer', 'app', 'fake', 1, 'reply']
    ])
    const [first] = await meetings('star_gazer')
    expect(first).toMatchObject({ kind: 'reply', at: '2026-11-02T09:00:00.000Z', postTitle: 'Birth times', text: 'Thanks, that helps!', channelId: world.channel.id, url: 'https://fake.test/r/test/comments/d1/t1_b' })
    expect((await meetings('far_away')).map((i) => i.kind)).toEqual(['mention', 'mention'])
    expect((await meetings('moon_reader')).map((i) => i.kind).sort()).toEqual(['comment', 'reply'])
    // The product's own login wrote too, and is nobody here.
    expect((await people()).some((p) => p.handle === 'brand_account')).toBe(false)
    expect(world.engine.calls).toHaveLength(0)
  })

  it('add nothing the second time, and the whole history comes back from the tables alone', async () => {
    world = makeWorld()
    world.connector.addDiscussion({ externalId: 'd1', author: 'u/Brand_Account' })
    for (let i = 0; i < 30; i++) world.connector.addComment('d1', { externalId: `t1_${i}`, author: `user_${i % 10}` })
    await cycle()
    expect(count('people')).toBe(10)
    expect(count('people_interactions')).toBe(30)
    expect(sync().syncProduct(pid())).toBe(0)
    await cycle()
    expect(count('people_interactions')).toBe(30)

    // As after an update of an older installation: comments are stored, nobody is among the people yet.
    world.core.db.exec('DELETE FROM people')
    const fresh = new PeopleSync(world.core, new PeopleBook(world.core))
    expect(await fresh.syncAll()).toBe(30)
    expect(count('people')).toBe(10)
    expect(await fresh.syncAll()).toBe(0)
    expect((await people()).every((p) => p.times === 3)).toBe(true)
  })

  it('stops when the application closes, and reads everything at the next start', async () => {
    world = makeWorld()
    world.connector.addDiscussion({ externalId: 'd1', author: 'u/Brand_Account' })
    world.connector.addComment('d1', { externalId: 't1_a', author: 'ann' })
    await cycle()
    world.core.db.exec('DELETE FROM people')
    const fresh = new PeopleSync(world.core, new PeopleBook(world.core))
    expect(await fresh.syncAll(() => true)).toBe(0)
    expect(count('people')).toBe(0)
    expect(await fresh.syncAll()).toBe(1)
  })

  it('never leave a login of the product behind: a comment marked as own later takes its meeting and its author away', async () => {
    world = makeWorld()
    world.connector.addDiscussion({ externalId: 'd1', author: 'u/Brand_Account' })
    world.connector.addComment('d1', { externalId: 't1_late', author: 'late_login' })
    world.connector.addComment('d1', { externalId: 't1_late2', author: 'noted_login' })
    world.connector.addComment('d1', { externalId: 't1_sent', author: 'renamed_voice' })
    world.connector.addComment('d1', { externalId: 't1_other', author: 'ann' })
    await cycle()
    expect((await people()).map((p) => p.handle)).toEqual(['ann', 'late_login', 'noted_login', 'renamed_voice'])
    const noted = (await people()).find((p) => p.handle === 'noted_login')!
    await call('people.save', { productId: pid(), id: noted.id, note: 'This is my second account.' })

    // Two logins are added to the product, and a comment turns out to be one the product itself sent.
    world.addAccount({ identity: 'u/Late_Login' })
    world.addAccount({ identity: 'noted_login' })
    world.core.db.prepare("UPDATE comments SET is_own = 1, last_seen_at = ? WHERE external_id = 't1_sent'").run(world.clock.now().toISOString())
    sync().syncProduct(pid())

    const left = await people()
    // The one the owner wrote about stays as the owner's note, with no meeting; the others are gone.
    expect(left.map((p) => [p.handle, p.times, p.lastSeenAt])).toEqual([['ann', 1, expect.any(String)], ['noted_login', 0, null]])
    expect(count('people_interactions')).toBe(1)
    // And they do not come back with the next check.
    await cycle()
    expect((await people()).map((p) => p.handle)).toEqual(['ann', 'noted_login'])
  })

  it('never fail the check: a failure is written to the log', async () => {
    world = makeWorld()
    world.connector.addDiscussion({ externalId: 'd1', author: 'u/Brand_Account' })
    world.connector.addComment('d1', { externalId: 't1_a', author: 'ann' })
    world.core.db.exec('DROP TABLE people_interactions')
    const outcome = await world.monitor.runChannel(world.channel.id)
    expect(outcome.status).toBe('ok')
    const logged = world.core.db.prepare("SELECT message FROM log_events WHERE source = 'people'").all() as { message: string }[]
    expect(logged.some((row) => row.message.startsWith('The people could not be filled'))).toBe(true)
  })
})

describe('who is met', () => {
  it('in what a connector read: under the owner\'s own post yes, under a stranger\'s post only who answers the owner', async () => {
    world = makeWorld()
    world.connector.addDiscussion({ externalId: 'd_own', author: 'brand_account' })
    world.connector.addComment('d_own', { externalId: 't1_fan', author: 'fan' })
    world.connector.addDiscussion({ externalId: 'd_theirs', author: 'op_user' })
    world.connector.addComment('d_theirs', { externalId: 't1_by', author: 'bystander' })
    world.connector.addComment('d_theirs', { externalId: 't1_auto', author: 'AutoModerator' })
    world.connector.addComment('d_theirs', { externalId: 't1_mine', author: 'brand_account', parentExternalId: 't1_by' })
    world.connector.addComment('d_theirs', { externalId: 't1_ans', author: 'answerer', parentExternalId: 't1_mine' })
    world.connector.addComment('d_theirs', { externalId: 't1_deep', author: 'onlooker', parentExternalId: 't1_ans' })
    await cycle()
    expect((await people()).map((p) => [p.handle, p.lastKind])).toEqual([['answerer', 'reply'], ['fan', 'comment']])
    // The same from the history alone.
    world.core.db.exec('DELETE FROM people')
    expect(await new PeopleSync(world.core, new PeopleBook(world.core)).syncAll()).toBe(2)
  })

  it('under a post the product sent, though its author is no login\'s name (a Page\'s name)', async () => {
    world = makeWorld()
    const { opportunity } = await call('publications.create', { channelId: world.channel.id, draft: { title: 'News', text: 'A post of my own.' } })
    await call('opportunities.approve', { id: opportunity.id })
    expect((await world.sending.send(opportunity.id)).state).toBe('confirmed')
    world.core.db.prepare("UPDATE send_actions SET result_external_id = 'd_sent' WHERE opportunity_id = ?").run(opportunity.id)
    world.connector.addDiscussion({ externalId: 'd_sent', author: 'Natal Mystic Page' })
    world.connector.addComment('d_sent', { externalId: 't1_fan', author: 'fan' })
    world.connector.addDiscussion({ externalId: 'd_theirs', author: 'Another Page' })
    world.connector.addComment('d_theirs', { externalId: 't1_by', author: 'bystander' })
    await cycle()
    expect((await people()).map((p) => p.handle)).toEqual(['fan'])
  })

  it('in what the AI read: under the owner\'s own post yes, under a stranger\'s post only who answers the owner', async () => {
    world = makeWorld()
    const channel = world.addChannel({ platform: 'reddit', target: 'r/astrology', reads: false })
    const store = new FindingStore(world.core)
    store.addWatched(pid(), channel.id, watched([said('bystander', 'First!'), said('AutoModerator', 'Read the rules.'), said('brand_account', 'I can help.', 1), said('answerer', 'Please do.', 2), said('onlooker', 'Following.', 3)], { url: 'https://www.reddit.com/r/astrology/comments/1' }), false)
    store.addWatched(pid(), channel.id, watched([said('fan', 'Lovely.')], { url: 'https://www.reddit.com/r/astrology/comments/2', own: true }), false)
    expect(sync().syncProduct(pid())).toBe(2)
    expect((await people()).map((p) => [p.handle, p.lastKind])).toEqual([['answerer', 'reply'], ['fan', 'comment']])
  })
})

describe('the comments the AI read under a post', () => {
  it('make their authors people, once, however often the post is read again', async () => {
    world = makeWorld()
    const channel = world.addChannel({ platform: 'instagram', target: 'www.instagram.com', reads: false })
    const store = new FindingStore(world.core)
    const thread = [said('@ann', 'I use it daily.', 0, 'https://www.instagram.com/p/abc/c/1'), said('@brand_account', 'Thank you!', 1), said('ben', 'Which one is it?', 2), said('cy', 'Same question.', 0), said('Somebody on Instagram', 'Hidden.', 0)]
    store.addWatched(pid(), channel.id, watched(thread, { own: true }), false)
    expect(sync().syncProduct(pid())).toBe(3)
    expect((await people()).map((p) => [p.handle, p.platform, p.lastKind, p.profileUrl])).toEqual([
      ['@ann', 'instagram', 'comment', 'https://www.instagram.com/ann/'],
      ['ben', 'instagram', 'reply', 'https://www.instagram.com/ben/'],
      ['cy', 'instagram', 'comment', 'https://www.instagram.com/cy/']
    ])
    const [ofAnn] = await meetings('@ann')
    expect(ofAnn).toMatchObject({ url: 'https://www.instagram.com/p/abc/c/1', postTitle: 'Which app draws a chart with houses?', text: 'I use it daily.', channelId: channel.id, platform: 'instagram' })
    expect((await meetings('cy'))[0].url).toBe(URL_)

    // The post is read again: every stored comment is a new row, and one more person spoke.
    const findingId = (world.core.db.prepare('SELECT id FROM findings WHERE external_id = ?').get(URL_) as { id: string }).id
    const before = (world.core.db.prepare('SELECT id FROM finding_comments ORDER BY position').all() as { id: string }[]).map((r) => r.id)
    world.clock.advance(3_600_000)
    store.applyRead(findingId, watched([...thread, said('dee', 'Me too.', 0)]))
    const after = (world.core.db.prepare('SELECT id FROM finding_comments ORDER BY position').all() as { id: string }[]).map((r) => r.id)
    expect(after.some((id) => before.includes(id))).toBe(false)
    expect(sync().syncProduct(pid())).toBe(1)
    expect((await people()).map((p) => [p.handle, p.times])).toEqual([['@ann', 1], ['ben', 1], ['cy', 1], ['dee', 1]])
    // A whole reading of everything again finds nothing new either.
    expect(await new PeopleSync(world.core, new PeopleBook(world.core)).syncAll()).toBe(0)
    expect(count('people_interactions')).toBe(4)
  })
})

describe('when the application starts', () => {
  it('repairs a handle key SQL could not make', async () => {
    world = makeWorld()
    const typed = await call('people.save', { productId: pid(), handle: '@Зоя', platform: 'instagram' })
    world.core.db.prepare('UPDATE people SET handle_key = ? WHERE id = ?').run('Зоя', typed.id)
    await sync().syncAll()
    expect(world.core.db.prepare('SELECT handle_key AS k FROM people WHERE id = ?').get(typed.id)).toEqual({ k: 'зоя' })
  })
})
