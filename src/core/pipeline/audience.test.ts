// Who follows a channel's account and who liked its posts: read through the platform's API where it gives the list, else by the AI in the account's
// browser; handed to the people of the product; never read twice in a day, never in a browser that is not signed in, and nobody is taken for gone
// from a list that was not read to its end.
import { afterEach, describe, expect, it } from 'vitest'
import type { PeopleBatch } from '../browser-agent/audience'
import type { WatchMissionRequest, WatchMissionService, WatchOutcome } from '../browser-agent/watch'
import type { Channel } from '../../shared/types'
import type { SendingService } from '../services'
import { translateText as translate } from '../../shared/i18n/translate'
import { AUDIENCE_GAP_MS, AUDIENCE_OFF, AudienceReads, NOT_KNOWN_OWN, NOT_OWN_PAGE, READ_IN_BROWSER, isPageOf, notReadNote, signInProblem, tryLaterProblem } from './audience'
import { closeWorld, makeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => closeWorld(world))

const HOUR = 3_600_000
const PROFILE = 'https://www.instagram.com/brand_account/'
const TEXT = 'The moon in the eighth house is not a curse. Here is what it asks of you.'

class ScriptedWatch implements WatchMissionService {
  readonly requests: WatchMissionRequest[] = []
  script: (request: WatchMissionRequest) => WatchOutcome | Promise<WatchOutcome> = () => done()
  async watchReady(): Promise<{ ready: boolean; reason: string | null }> {
    return { ready: true, reason: null }
  }
  async watch(request: WatchMissionRequest): Promise<WatchOutcome> {
    this.requests.push(request)
    return this.script(request)
  }
}
const done = (over: Partial<WatchOutcome> = {}): WatchOutcome => ({ ended: 'finished', reported: { status: 'done', reason: 'Read them.' }, humanCheck: null, error: null, said: '', outOfCalls: false, ...over })
const person = (handle: string) => ({ handle, profileUrl: `https://www.instagram.com/${handle}/` })
const batch = (handles: string[], over: Partial<PeopleBatch> = {}): PeopleBatch => ({ people: handles.map(person), post: null, end: false, pages: [], ...over })

/** The world's channel turned into the account's own Instagram profile, worked in the browser, with the AI service scripted. */
function instagramWorld(): { ai: ScriptedWatch; audience: AudienceReads } {
  world = makeWorld()
  world.core.db.prepare("UPDATE channels SET platform = 'instagram', url = ?, target = '@brand_account' WHERE id = ?").run(PROFILE, world.channel.id)
  world.core.db.prepare("UPDATE accounts SET platform = 'instagram' WHERE id = ?").run(world.account.id)
  const ai = new ScriptedWatch()
  world.core.services.watchMissions = ai
  return { ai, audience: world.core.services.audience as AudienceReads }
}
const channel = (): Channel => world.core.repos.channel(world.channel.id)
const state = async () => (await world.core.router.call('people.audienceState', { productId: world.product.id })).find((s) => s.channelId === world.channel.id)!
const people = () => world.core.db.prepare('SELECT handle, follows, times FROM people ORDER BY handle').all() as { handle: string; follows: number; times: number }[]
const settled = (audience: AudienceReads): Promise<void> => (audience as unknown as { queue: Promise<void> }).queue

/** A post sent from the world's channel, with its own address on Instagram. */
async function sentPost(code: string, text = TEXT): Promise<string> {
  const { opportunity } = await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { title: null, text } })
  await world.core.router.call('opportunities.approve', { id: opportunity.id })
  const action = await (world.core.services.sending as SendingService).send(opportunity.id)
  world.core.db.prepare("UPDATE send_actions SET state = 'confirmed', result_url = ? WHERE id = ?").run(`https://www.instagram.com/p/${code}/`, action.id)
  return action.id
}

describe('how a channel\'s audience is read', () => {
  it('reads the account\'s own profile in its browser, and nothing where the channel is not the account\'s own page', () => {
    const { audience } = instagramWorld()
    expect(audience.way(channel())).toEqual({ way: 'browser', problem: '', profileUrl: PROFILE, hosts: ['instagram.com'], reads: { followers: true, likers: true }, note: '' })
    // Somebody else's page, watched with this account.
    world.core.db.prepare('UPDATE channels SET url = ? WHERE id = ?').run('https://www.instagram.com/a_competitor/', world.channel.id)
    expect(audience.way(channel())).toEqual({ way: 'none', problem: NOT_KNOWN_OWN })
    // A page that is no profile at all.
    world.core.db.prepare('UPDATE channels SET url = ? WHERE id = ?').run('https://www.instagram.com/explore/tags/astrology/', world.channel.id)
    expect(audience.way(channel())).toEqual({ way: 'none', problem: NOT_OWN_PAGE })
    // A Reddit community.
    world.core.db.prepare("UPDATE channels SET platform = 'reddit', url = 'https://www.reddit.com/r/astrology' WHERE id = ?").run(world.channel.id)
    expect(audience.way(channel())).toEqual({ way: 'none', problem: NOT_OWN_PAGE })
    // A site the application knows no profile pages of.
    world.core.db.prepare("UPDATE channels SET platform = 'fake', url = 'https://fake.test/r/x' WHERE id = ?").run(world.channel.id)
    expect(audience.way(channel())).toMatchObject({ way: 'none', problem: expect.stringContaining('has no way to read who follows') })
  })

  it('reads an account worked through an API in its own browser, at the address its key names', () => {
    const { audience } = instagramWorld()
    world.core.db.prepare("UPDATE accounts SET access = 'api', identity_url = 'https://www.instagram.com/natalmystic/' WHERE id = ?").run(world.account.id)
    world.core.db.prepare("UPDATE channels SET url = 'https://www.instagram.com/natalmystic/' WHERE id = ?").run(world.channel.id)
    expect(audience.way(channel())).toMatchObject({ way: 'browser', profileUrl: 'https://www.instagram.com/natalmystic/', hosts: ['instagram.com'] })
    // No address from the key and no handle: nothing to open.
    world.core.db.prepare('UPDATE accounts SET identity_url = NULL, identity = NULL WHERE id = ?').run(world.account.id)
    expect(audience.way(channel()).way).toBe('none')
  })

  it('reads through the API where the connector gives the list, through one channel of the account only', async () => {
    const { ai, audience } = instagramWorld()
    let asked = 0
    ;(world.connector as unknown as { readFollowers: unknown }).readFollowers = async () => {
      asked += 1
      return { people: [{ handle: 'ann', profileUrl: 'https://www.pinterest.com/ann/' }, { handle: 'brand_account' }, { handle: 'bob' }], complete: true }
    }
    const second = world.addChannel({ target: 'second-board' })
    // The fixture gives both channels one time of creation; the earlier channel is the one the list is read through.
    world.core.db.prepare('UPDATE channels SET created_at = ? WHERE id = ?').run('2099-01-01T00:00:00.000Z', second.id)
    expect(audience.way(channel())).toEqual({ way: 'api', problem: '' })
    expect(audience.way(second)).toMatchObject({ way: 'none', problem: 'The followers of this account are read through @brand_account.' })
    expect(await audience.readDue()).toBe(1)
    expect(asked).toBe(1)
    expect(ai.requests).toHaveLength(0)
    // The product's own login is never a person (the book refuses it).
    expect(people()).toEqual([{ handle: 'ann', follows: 1, times: 1 }, { handle: 'bob', follows: 1, times: 1 }])
    expect(await state()).toMatchObject({ way: 'api', followersSeen: 3, followersComplete: true, followersReadAt: world.clock.now().toISOString(), likesReadAt: null, problem: '' })
    // The whole list without Bob: he follows no more.
    world.clock.advance(AUDIENCE_GAP_MS)
    ;(world.connector as unknown as { readFollowers: unknown }).readFollowers = async () => ({ people: [{ handle: 'ann' }], complete: true })
    await audience.readDue()
    expect(people()).toEqual([{ handle: 'ann', follows: 1, times: 1 }, { handle: 'bob', follows: 0, times: 1 }])
    // The API refuses: the state says so, and the next try waits its day.
    world.clock.advance(AUDIENCE_GAP_MS)
    ;(world.connector as unknown as { readFollowers: unknown }).readFollowers = async () => {
      throw new Error('Pinterest asks to wait before the next request (slow down).')
    }
    await audience.readDue()
    expect((await state()).problem).toBe('The list of followers could not be read: Pinterest asks to wait before the next request (slow down).')
    expect(await audience.readDue()).toBe(0)
  })
})

describe('whose page a channel is, and what a platform lets the AI read', () => {
  it('reads an API account whose key named no address at the profile of its own handle', () => {
    const { audience } = instagramWorld()
    world.core.db.prepare("UPDATE accounts SET access = 'api', identity = '@vivaallc', identity_url = '' WHERE id = ?").run(world.account.id)
    world.core.db.prepare("UPDATE channels SET url = 'https://www.instagram.com/vivaallc/' WHERE id = ?").run(world.channel.id)
    expect(audience.way(channel())).toMatchObject({ way: 'browser', problem: '', profileUrl: 'https://www.instagram.com/vivaallc/', hosts: ['instagram.com'] })
    // No handle either: nothing to open.
    world.core.db.prepare('UPDATE accounts SET identity = NULL WHERE id = ?').run(world.account.id)
    expect(audience.way(channel()).way).toBe('none')
  })

  it('takes a page of a browser account for the owner\'s own only when the account is named as the page is or the owner publishes there', async () => {
    const { ai, audience } = instagramWorld()
    // Somebody else's public Page, watched with an account that has no name of its own.
    world.core.db.prepare("UPDATE channels SET platform = 'facebook', url = 'https://www.facebook.com/MiamiNewTimes', mode = 'observe', target = 'MiamiNewTimes' WHERE id = ?").run(world.channel.id)
    world.core.db.prepare("UPDATE accounts SET platform = 'facebook', identity = NULL WHERE id = ?").run(world.account.id)
    expect(audience.way(channel())).toEqual({ way: 'none', problem: NOT_KNOWN_OWN })
    expect(await audience.readDue()).toBe(0)
    expect(await world.core.router.call('people.readAudience', { productId: world.product.id })).toEqual({ started: 0, skipped: [{ channelName: 'MiamiNewTimes', reason: NOT_KNOWN_OWN }] })
    expect(ai.requests).toHaveLength(0)
    expect(translate(NOT_KNOWN_OWN, 'ru')).toContain('подписчики читаются только там, где вы публикуете')
    // The owner published a post there, however long ago: the page is theirs.
    world.core.db.prepare("UPDATE channels SET mode = 'approval' WHERE id = ?").run(world.channel.id)
    await sentPost('Old1')
    world.core.db.prepare("UPDATE send_actions SET result_url = 'https://www.facebook.com/MiamiNewTimes/posts/1'").run()
    world.clock.advance(400 * 24 * HOUR)
    expect(audience.way(channel())).toMatchObject({ way: 'browser', reads: { followers: true, likers: false }, note: 'Facebook shows who liked a post only after a press, and the AI only looks here: nothing is pressed.' })
    // An account named as the page is needs no post.
    world.core.db.prepare('DELETE FROM send_actions').run()
    expect(audience.way(channel()).way).toBe('none')
    world.core.db.prepare("UPDATE accounts SET identity = 'MiamiNewTimes' WHERE id = ?").run(world.account.id)
    expect(audience.way(channel()).way).toBe('browser')
  })

  it('starts no mission for a list that opens only by a press, and says which and why', async () => {
    expect(READ_IN_BROWSER).toEqual({
      instagram: { followers: true, likers: true },
      facebook: { followers: true, likers: false },
      x: { followers: true, likers: false },
      threads: { followers: false, likers: false },
      pinterest: { followers: false, likers: false }
    })
    const { ai, audience } = instagramWorld()
    // Threads: neither list.
    world.core.db.prepare("UPDATE channels SET platform = 'threads', url = 'https://www.threads.net/@brand_account' WHERE id = ?").run(world.channel.id)
    const threads = 'Threads shows who follows and who liked only after a press, and the AI only looks here: nothing is pressed.'
    expect(audience.way(channel())).toEqual({ way: 'none', problem: threads })
    expect(await audience.readDue()).toBe(0)
    expect(await state()).toMatchObject({ way: 'none', problem: threads })
    expect(translate(threads, 'ru')).toBe('Threads показывает подписчиков и лайки только после нажатия, а ИИ здесь только смотрит: ничего не нажимается.')
    // Facebook: the followers are read, the likes of a post are not asked for, and the state says so.
    world.core.db.prepare("UPDATE channels SET platform = 'facebook', url = 'https://www.facebook.com/brand.account' WHERE id = ?").run(world.channel.id)
    world.core.db.prepare("UPDATE accounts SET identity = 'brand.account' WHERE id = ?").run(world.account.id)
    await sentPost('Fb1')
    world.core.db.prepare("UPDATE send_actions SET result_url = 'https://www.facebook.com/brand.account/posts/1'").run()
    ai.script = (request) => {
      request.people!.record(batch(['ann']))
      return done()
    }
    expect(await audience.readDue()).toBe(1)
    expect(ai.requests.map((r) => r.people?.kind)).toEqual(['followers'])
    expect(await state()).toMatchObject({ way: 'browser', followersSeen: 1, likesReadAt: null, problem: notReadNote('facebook') })
    expect(translate(notReadNote('facebook'), 'ru')).toContain('Facebook показывает тех, кто поставил лайк, только после нажатия')
    // The owner's press asks for no likes either, and nothing is due again within the day.
    await world.core.router.call('people.readAudience', { productId: world.product.id })
    await settled(audience)
    expect(ai.requests.map((r) => r.people?.kind)).toEqual(['followers', 'followers'])
    expect(await audience.readDue()).toBe(0)
    // What stopped a reading is said before the note.
    world.clock.advance(AUDIENCE_GAP_MS)
    ai.script = () => done({ reported: { status: 'needs_owner', reason: 'Login page.' } })
    await audience.readDue()
    expect((await state()).problem).toBe(signInProblem('facebook'))
  })
})

describe('the followers of an account, read by the AI in its browser', () => {
  it('are read once in a day, through a restart too, with a brief that names the account\'s own profile', async () => {
    const { ai, audience } = instagramWorld()
    ai.script = (request) => {
      expect(request.brief).toMatchObject({ mode: 'followers', maxCalls: 300, places: [{ url: PROFILE }], platform: 'Instagram' })
      expect(request.hosts).toEqual(['instagram.com'])
      expect(request.people).toMatchObject({ kind: 'followers', platform: 'instagram', posts: 0 })
      expect(request.people!.record(batch(['ann', 'bob']))).toEqual({ stored: 2 })
      // Somebody recorded twice is counted once, and the account itself is nobody.
      expect(request.people!.record(batch(['Bob', 'cleo', 'brand_account']))).toEqual({ stored: 2 })
      return done()
    }
    expect(await audience.readDue()).toBe(1)
    expect(people()).toEqual([{ handle: 'ann', follows: 1, times: 1 }, { handle: 'bob', follows: 1, times: 1 }, { handle: 'cleo', follows: 1, times: 1 }])
    const readAt = world.clock.now().toISOString()
    expect(await state()).toMatchObject({ way: 'browser', followersReadAt: readAt, followersSeen: 4, followersComplete: false, reading: false, problem: '' })

    world.clock.advance(23 * HOUR)
    expect(await audience.readDue()).toBe(0)
    // The application was closed and opened again: the time of the last reading is kept in the database.
    const restarted = new AudienceReads(world.core, world.store)
    expect(await restarted.readDue()).toBe(0)
    expect(ai.requests).toHaveLength(1)
    world.clock.advance(HOUR)
    expect(await restarted.readDue()).toBe(1)
    expect(ai.requests).toHaveLength(2)
  })

  it('take nobody for gone from a part of the list, and do from the whole list', async () => {
    const { ai, audience } = instagramWorld()
    ai.script = (request) => {
      request.people!.record(batch(['ann', 'bob', 'cleo']))
      request.people!.record(batch([], { end: true }))
      return done()
    }
    await audience.readDue()
    expect(await state()).toMatchObject({ followersSeen: 3, followersComplete: true })

    // A reading that got through a part of the list: Bob and Cleo were not reached, and still follow.
    world.clock.advance(AUDIENCE_GAP_MS)
    ai.script = (request) => {
      request.people!.record(batch(['ann']))
      return done({ ended: 'timeout', reported: null })
    }
    await audience.readDue()
    expect(people().map((p) => p.follows)).toEqual([1, 1, 1])
    expect(await state()).toMatchObject({ followersSeen: 1, followersComplete: false, problem: '' })

    // The whole list, read to the end the application saw: Cleo is not in it.
    world.clock.advance(AUDIENCE_GAP_MS)
    ai.script = (request) => {
      request.people!.record(batch(['ann', 'bob'], { end: true }))
      return done()
    }
    await audience.readDue()
    expect(people()).toEqual([{ handle: 'ann', follows: 1, times: 1 }, { handle: 'bob', follows: 1, times: 1 }, { handle: 'cleo', follows: 0, times: 1 }])
  })

  it('start no mission in a browser that is not signed in, and say where to sign in', async () => {
    const { ai, audience } = instagramWorld()
    world.core.db.prepare("UPDATE accounts SET status = 'login_required' WHERE id = ?").run(world.account.id)
    await audience.readDue()
    expect(ai.requests).toHaveLength(0)
    expect((await state()).problem).toBe("Sign in to Instagram in this account's browser window to read who follows and who liked.")
    // Signed in: the next scan reads, and the problem is gone.
    world.core.db.prepare("UPDATE accounts SET status = 'ready' WHERE id = ?").run(world.account.id)
    ai.script = (request) => {
      request.people!.record(batch(['ann']))
      return done()
    }
    await audience.readDue()
    expect(ai.requests).toHaveLength(1)
    expect((await state()).problem).toBe('')
  })

  it('check the browser of an API account before a mission, and do not check it again at every scan', async () => {
    const { ai, audience } = instagramWorld()
    world.core.db.prepare("UPDATE accounts SET access = 'api', identity_url = ? WHERE id = ?").run(PROFILE, world.account.id)
    let checks = 0
    let signedIn = false
    audience.browserSignedIn = async () => {
      checks += 1
      return signedIn
    }
    await audience.readDue()
    expect(ai.requests).toHaveLength(0)
    expect((await state()).problem).toBe(signInProblem('instagram'))
    expect(await audience.readDue()).toBe(0)
    expect(checks).toBe(1)
    // The owner signed in and pressed "read now".
    signedIn = true
    expect(await world.core.router.call('people.readAudience', { productId: world.product.id })).toEqual({ started: 1, skipped: [] })
    await settled(audience)
    expect(ai.requests).toHaveLength(1)
    expect(ai.requests[0]?.brief.places).toEqual([{ label: "The account's own profile, @brand_account", url: PROFILE }])
    expect((await state()).problem).toBe('')
  })

  it('say what stopped a reading: the site asks to sign in, says to try later, or shows a human check; the next try waits a day', async () => {
    const { ai, audience } = instagramWorld()
    ai.script = () => done({ reported: { status: 'needs_owner', reason: 'Instagram shows its login page.' } })
    await audience.readDue()
    expect((await state()).problem).toBe(signInProblem('instagram'))
    expect(await audience.readDue()).toBe(0)

    world.clock.advance(AUDIENCE_GAP_MS)
    ai.script = (request) => {
      request.people!.record(batch(['ann']))
      return done({ reported: { status: 'failed', reason: 'Stopped.' }, warning: 'Try again later. We limit how often you can do certain things.' })
    }
    await audience.readDue()
    expect(await state()).toMatchObject({ problem: tryLaterProblem('instagram'), followersSeen: 1 })
    world.clock.advance(23 * HOUR)
    expect(await audience.readDue()).toBe(0)

    world.clock.advance(HOUR)
    ai.script = () => done({ reported: null, humanCheck: 'a visible check frame (recaptcha)' })
    await audience.readDue()
    expect((await state()).problem).toContain('Instagram shows a human check')

    world.clock.advance(AUDIENCE_GAP_MS)
    ai.script = () => done({ reported: { status: 'failed', reason: 'The list opens only by pressing a button.' } })
    await audience.readDue()
    expect((await state()).problem).toBe('The AI could not read the list: The list opens only by pressing a button.')
  })

  it('leave a reading for the next scan when the browser was busy or the account was at work', async () => {
    const { ai, audience } = instagramWorld()
    ai.script = () => done({ ended: 'busy', reported: null })
    await audience.readDue()
    expect(await state()).toMatchObject({ followersReadAt: null, problem: '' })
    ai.script = (request) => {
      request.people!.record(batch(['ann']))
      return done()
    }
    world.core.services.agent = { questions: () => [], working: () => true }
    await audience.readDue()
    expect(ai.requests).toHaveLength(1)
    world.core.services.agent = { questions: () => [], working: () => false }
    await audience.readDue()
    expect(ai.requests).toHaveLength(2)
    expect((await state()).followersSeen).toBe(1)
  })

  it('are not read at all while the owner has the AI\'s reading turned off, and the state says so', async () => {
    const { ai, audience } = instagramWorld()
    expect((await world.core.router.call('app.settings.update', { audienceReads: false })).audienceReads).toBe(false)
    await expect(world.core.router.call('app.settings.update', { audienceReads: 'no' } as never)).rejects.toMatchObject({ code: 'invalid_input' })
    expect(await audience.readDue()).toBe(0)
    expect(await state()).toMatchObject({ way: 'browser', problem: AUDIENCE_OFF, reading: false })
    expect(await world.core.router.call('people.readAudience', { productId: world.product.id })).toEqual({ started: 0, skipped: [{ channelName: '@brand_account', reason: AUDIENCE_OFF }] })
    expect(ai.requests).toHaveLength(0)
    await world.core.router.call('app.settings.update', { audienceReads: true })
    expect(await audience.readDue()).toBe(1)
  })

  it('are not read on a paused channel, nor by a scan that was told to stop', async () => {
    const { ai, audience } = instagramWorld()
    expect(await audience.readDue(() => true)).toBe(1)
    expect(ai.requests).toHaveLength(0)
    world.core.db.prepare("UPDATE channels SET status = 'paused' WHERE id = ?").run(world.channel.id)
    expect(await audience.readDue()).toBe(0)
    expect(await world.core.router.call('people.readAudience', { productId: world.product.id })).toEqual({ started: 0, skipped: [{ channelName: '@brand_account', reason: 'This channel is paused.' }] })
  })
})

describe('the owner\'s "read now"', () => {
  it('starts every channel that can be read, due or not, returns at once, and the state says a reading runs', async () => {
    const { ai, audience } = instagramWorld()
    const reddit = world.addChannel({ target: 'r/astrology' })
    world.core.db.prepare("UPDATE channels SET platform = 'reddit', url = 'https://www.reddit.com/r/astrology' WHERE id = ?").run(reddit.id)
    await audience.readDue()
    expect(ai.requests).toHaveLength(1)
    let finish: (outcome: WatchOutcome) => void = () => undefined
    ai.script = () => new Promise<WatchOutcome>((resolve) => (finish = resolve))
    const events: string[] = []
    world.core.events.subscribe((event) => void (event.type === 'changed' && events.push(event.scope)))
    const started = await world.core.router.call('people.readAudience', { productId: world.product.id })
    expect(started).toEqual({ started: 1, skipped: [{ channelName: 'r/astrology', reason: NOT_OWN_PAGE }] })
    expect((await state()).reading).toBe(true)
    expect(events).toContain('people')
    // A second press while it runs starts nothing more.
    expect((await world.core.router.call('people.readAudience', { productId: world.product.id })).skipped).toContainEqual({ channelName: '@brand_account', reason: 'It is being read now.' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(ai.requests).toHaveLength(2)
    finish(done())
    await settled(audience)
    expect((await state()).reading).toBe(false)
  })
})

describe('who liked the recent posts', () => {
  it('is read for the newest posts whose address is known, and kept for a post only when the application saw that post', async () => {
    const { ai, audience } = instagramWorld()
    const actionId = await sentPost('Moon8')
    world.clock.advance(HOUR)
    const kinds: string[] = []
    ai.script = (request) => {
      kinds.push(request.people!.kind)
      if (request.people!.kind === 'followers') return done()
      expect(request.brief).toMatchObject({ mode: 'likers', maxCalls: 150, places: [{ label: 'Post 1', url: 'https://www.instagram.com/p/Moon8/' }], ownPosts: [{ n: 1, url: 'https://www.instagram.com/p/Moon8/' }] })
      expect(request.people).toMatchObject({ kind: 'likers', posts: 1 })
      // On some other page: refused, with the way to do it right.
      expect(request.people!.record(batch(['ann'], { post: 1, pages: [{ url: 'https://www.instagram.com/p/Other1', body: 'Another post entirely.' }] }))).toMatchObject({ stored: 0, refused: [expect.stringContaining('the application did not see that post')] })
      expect(request.people!.record(batch(['ann'], { post: 2, pages: [] }))).toMatchObject({ stored: 0 })
      // On the list opened from the post's own page.
      expect(request.people!.record(batch(['ann', 'bob'], { post: 1, pages: [{ url: 'https://www.instagram.com/p/Moon8/liked_by', body: null }] }))).toEqual({ stored: 2 })
      // On a page that shows the sent text.
      expect(request.people!.record(batch(['cleo', 'brand_account'], { post: 1, pages: [{ url: 'https://www.instagram.com/reel/Xyz', body: `${TEXT} #astrology` }] }))).toEqual({ stored: 2 })
      return done()
    }
    await audience.readDue()
    expect(kinds).toEqual(['followers', 'likers'])
    const likes = world.core.db.prepare("SELECT p.handle, i.url, i.post_title FROM people_interactions i JOIN people p ON p.id = i.person_id WHERE i.kind = 'like' ORDER BY p.handle").all()
    expect(likes).toEqual(['ann', 'bob', 'cleo'].map((handle) => ({ handle, url: 'https://www.instagram.com/p/Moon8/', post_title: TEXT })))
    expect(await state()).toMatchObject({ likesReadAt: world.clock.now().toISOString(), problem: '' })
    expect(actionId).toBeTruthy()

    // Once a day, like the followers.
    world.clock.advance(HOUR)
    expect(await audience.readDue()).toBe(0)
  })

  it('is not asked of a site that just stopped the reading of followers, and not for posts without an address', async () => {
    const { ai, audience } = instagramWorld()
    await sentPost('Moon8')
    ai.script = () => done({ reported: { status: 'needs_owner', reason: 'Login page.' } })
    await audience.readDue()
    expect(ai.requests.map((r) => r.people?.kind)).toEqual(['followers'])
    world.clock.advance(AUDIENCE_GAP_MS)
    world.core.db.prepare('UPDATE send_actions SET result_url = NULL').run()
    ai.script = () => done()
    await audience.readDue()
    expect(ai.requests.map((r) => r.people?.kind)).toEqual(['followers', 'followers'])
  })
})

describe('isPageOf', () => {
  const hosts = ['instagram.com']
  const post = { url: 'https://www.instagram.com/p/Moon8/?igsh=1', sent: TEXT }
  it('takes the post\'s own address, a page under it, or a page that shows the first words of what was sent', () => {
    expect(isPageOf(post, [{ url: 'https://www.instagram.com/p/Moon8', body: null }], hosts)).toBe(true)
    expect(isPageOf(post, [{ url: 'https://www.instagram.com/p/Moon8/liked_by', body: null }], hosts)).toBe(true)
    expect(isPageOf(post, [{ url: 'https://www.instagram.com/p/Moon88', body: null }], hosts)).toBe(false)
    expect(isPageOf(post, [{ url: 'https://www.instagram.com/x', body: 'the MOON in the eighth house is not a curse…' }], hosts)).toBe(true)
    expect(isPageOf(post, [], hosts)).toBe(false)
  })
  it('proves nothing by an address that names its post in a query, nor by a sent text too short to tell by', () => {
    const byQuery = { url: 'https://www.facebook.com/permalink.php?story_fbid=1&id=2', sent: 'Hi!' }
    expect(isPageOf(byQuery, [{ url: 'https://www.facebook.com/permalink.php', body: 'Hi! and more' }], ['facebook.com'])).toBe(false)
  })
})
