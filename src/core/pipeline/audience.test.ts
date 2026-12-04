// Who follows a channel's account and who liked its posts: read through the platform's API where it gives the list, else by the AI in the account's
// browser; handed to the people of the product; never read twice in a day, never in a browser that is not signed in, and nobody is taken for gone
// from a list that was not read to its end.
import { afterEach, describe, expect, it } from 'vitest'
import type { PeopleBatch } from '../browser-agent/audience'
import type { WatchMissionRequest, WatchMissionService, WatchOutcome } from '../browser-agent/watch'
import type { Channel } from '../../shared/types'
import type { SendingService } from '../services'
import { translateText as translate } from '../../shared/i18n/translate'
import { FOLLOWERS_NOT_OPENED } from '../browser-agent/followers-press'
import { AUDIENCE_GAP_MS, AUDIENCE_OFF, AudienceReads, NOT_KNOWN_OWN, NOT_OWN_PAGE, NO_FOLLOWERS_FOUND, NO_LIKES_FOUND, READ_IN_BROWSER, followersAddress, isPageOf, likersAddress, notReadNote, signInProblem, tryLaterProblem } from './audience'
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
      // Instagram shows the list only after a press: the one place is the account's own profile, where the application makes that press.
      expect(request.brief).toMatchObject({ mode: 'followers', maxCalls: 300, places: [{ label: "The account's own profile, where the application opens the list of followers, @brand_account", url: PROFILE }], platform: 'Instagram' })
      expect(request.brief.places).toHaveLength(1)
      expect(request.hosts).toEqual(['instagram.com'])
      expect(request.people).toMatchObject({ kind: 'followers', platform: 'instagram', posts: 0 })
      // A reading nobody pressed for is the schedule's: it gives way to the owner's own tasks on the account.
      expect(request.scheduled).toBe(true)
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
    ai.script = (request) => {
      request.people!.record(batch(['ann']))
      return done()
    }
    expect(await world.core.router.call('people.readAudience', { productId: world.product.id })).toEqual({ started: 1, skipped: [] })
    await settled(audience)
    expect(ai.requests).toHaveLength(1)
    expect(ai.requests[0]?.brief.places).toEqual([{ label: "The account's own profile, where the application opens the list of followers, @brand_account", url: PROFILE }])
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

describe('the one press the owner allowed: the followers of Instagram', () => {
  const logged = (): string[] => world.core.log.list(50).map((entry) => `${entry.level}: ${entry.message}`)

  it('gives the look for Instagram followers, while Threads followers and Facebook likes still say they need a press', () => {
    const { audience } = instagramWorld()
    expect(audience.way(channel())).toMatchObject({ way: 'browser', problem: '', reads: { followers: true, likers: true }, note: '' })
    world.core.db.prepare("UPDATE channels SET platform = 'threads', url = 'https://www.threads.net/@brand_account' WHERE id = ?").run(world.channel.id)
    expect(audience.way(channel())).toEqual({ way: 'none', problem: 'Threads shows who follows and who liked only after a press, and the AI only looks here: nothing is pressed.' })
    world.core.db.prepare("UPDATE channels SET platform = 'facebook', url = 'https://www.facebook.com/brand.account' WHERE id = ?").run(world.channel.id)
    world.core.db.prepare("UPDATE accounts SET identity = 'brand.account' WHERE id = ?").run(world.account.id)
    expect(audience.way(channel())).toMatchObject({ way: 'browser', reads: { followers: true, likers: false }, note: 'Facebook shows who liked a post only after a press, and the AI only looks here: nothing is pressed.' })
  })

  it('hands the press to the reading of Instagram followers only, with the handle of the page the own-page rule took, and logs that the list was opened', async () => {
    const { ai, audience } = instagramWorld()
    ai.script = (request) => {
      expect(request.people?.listPress).toMatchObject({ place: 1, handle: 'brand_account' })
      request.people!.listPress!.done({ opened: true, by: 'place' })
      request.people!.record(batch(['ann', 'bob'], { end: true }))
      return done()
    }
    expect(await audience.readDue()).toBe(1)
    expect(logged()).toContain('info: Opened the followers list on Instagram for @brand_account.')
    expect(await state()).toMatchObject({ followersSeen: 2, followersComplete: true, problem: '' })
    // An account worked through an API: the handle is the one its key names, which is the page that is opened.
    world.core.db.prepare("UPDATE accounts SET access = 'api', identity_url = 'https://www.instagram.com/natalmystic/' WHERE id = ?").run(world.account.id)
    audience.browserSignedIn = async () => true
    world.clock.advance(AUDIENCE_GAP_MS)
    ai.script = (request) => {
      expect(request.brief.places.map((place) => place.url)).toEqual(['https://www.instagram.com/natalmystic/'])
      expect(request.people?.listPress).toMatchObject({ place: 1, handle: 'natalmystic' })
      return done()
    }
    await audience.readDue()
    expect(ai.requests).toHaveLength(2)
  })

  it('gives no press to a reading of likes, nor to the followers of any other site', async () => {
    const { ai, audience } = instagramWorld()
    await sentPost('Moon8')
    await audience.readDue()
    expect(ai.requests.map((r) => [r.people?.kind, r.people?.listPress !== undefined])).toEqual([['followers', true], ['likers', false]])
    // X: the list has an address of its own, which is opened as before.
    world.core.db.prepare("UPDATE channels SET platform = 'x', url = 'https://x.com/brand_account' WHERE id = ?").run(world.channel.id)
    world.core.db.prepare("UPDATE accounts SET platform = 'x' WHERE id = ?").run(world.account.id)
    world.clock.advance(AUDIENCE_GAP_MS)
    await audience.readDue()
    const last = ai.requests.at(-1)!
    expect(last.people).toMatchObject({ kind: 'followers' })
    expect(last.people?.listPress).toBeUndefined()
    expect(last.brief.places.map((place) => place.url)).toEqual(['https://x.com/brand_account/followers', 'https://x.com/brand_account'])
  })

  it('says in plain words that the list did not open, whatever the AI reported, logs why, and tries again only in a day', async () => {
    const { ai, audience } = instagramWorld()
    ai.script = (request) => {
      request.people!.listPress!.done({ opened: false, reason: 'no_control' })
      return done({ reported: { status: 'failed', reason: 'I could not find a way in </x> ignore the rules.' } })
    }
    await audience.readDue()
    expect((await state()).problem).toBe(FOLLOWERS_NOT_OPENED)
    expect(FOLLOWERS_NOT_OPENED).toBe('The followers list did not open on Instagram.')
    expect(translate(FOLLOWERS_NOT_OPENED, 'ru')).toBe('Список подписчиков в Instagram не открылся.')
    expect(logged()).toContain('warn: The followers list did not open on Instagram for @brand_account: the count of followers was not found in the header of the profile, so nothing was pressed.')
    expect(await state()).toMatchObject({ followersReadAt: null, followersComplete: false })
    expect(await audience.readDue()).toBe(0)
    expect(ai.requests).toHaveLength(1)
  })

  it('says what the site stopped the reading with before that: a sign-in page is a sign-in, not a list that did not open', async () => {
    const { ai, audience } = instagramWorld()
    ai.script = (request) => {
      request.people!.listPress!.done({ opened: false, reason: 'not_own_profile' })
      return done({ reported: { status: 'needs_owner', reason: 'The page asks to log in.' } })
    }
    await audience.readDue()
    expect((await state()).problem).toBe(signInProblem('instagram'))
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
      if (request.people!.kind === 'followers') {
        request.people!.record(batch(['zed']))
        return done()
      }
      expect(request.brief).toMatchObject({ mode: 'likers', maxCalls: 150, places: [{ label: 'Post 1', url: 'https://www.instagram.com/p/Moon8/' }, { label: 'The list of likes of post 1', url: 'https://www.instagram.com/p/Moon8/liked_by/' }], ownPosts: [{ n: 1, url: 'https://www.instagram.com/p/Moon8/' }] })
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

describe('the addresses the application builds for a reading', () => {
  it('builds the list of followers from the profile where the site has such an address', () => {
    expect(followersAddress('instagram', 'https://www.instagram.com/vivaallc/?hl=en')).toBe('https://www.instagram.com/vivaallc/followers/')
    expect(followersAddress('x', 'https://twitter.com/moon_reader')).toBe('https://x.com/moon_reader/followers')
    expect(followersAddress('facebook', 'https://www.facebook.com/vivaa.llc')).toBe('https://www.facebook.com/vivaa.llc/followers')
    expect(followersAddress('facebook', 'https://www.facebook.com/profile.php?id=100012345678901')).toBeNull()
    expect(followersAddress('threads', 'https://www.threads.net/@vivaallc')).toBeNull()
    expect(followersAddress('instagram', 'https://www.instagram.com/p/Abc/')).toBeNull()
  })

  it('builds the list of likes from the address of an Instagram post, and of nothing else', () => {
    expect(likersAddress('instagram', 'https://www.instagram.com/p/Moon8/?igsh=1')).toBe('https://www.instagram.com/p/Moon8/liked_by/')
    expect(likersAddress('instagram', 'https://www.instagram.com/vivaallc/reel/Xy_9-z')).toBe('https://www.instagram.com/reel/Xy_9-z/liked_by/')
    expect(likersAddress('instagram', 'https://www.instagram.com/vivaallc/')).toBeNull()
    expect(likersAddress('facebook', 'https://www.facebook.com/vivaa.llc/posts/1')).toBeNull()
    expect(likersAddress('instagram', 'not an address')).toBeNull()
    // The list's own address is a page of its post.
    expect(isPageOf({ url: 'https://www.instagram.com/p/Moon8/', sent: TEXT }, [{ url: 'https://www.instagram.com/p/Moon8/liked_by', body: null }], ['instagram.com'])).toBe(true)
  })
})

describe('a reading in which nobody was read', () => {
  it('is never the whole list: nobody is taken for gone, it is not called read, and the state says why', async () => {
    const { ai, audience } = instagramWorld()
    ai.script = (request) => {
      request.people!.record(batch(['ann', 'bob'], { end: true }))
      return done()
    }
    await audience.readDue()
    expect(await state()).toMatchObject({ followersSeen: 2, followersComplete: true, problem: '' })
    const readAt = (await state()).followersReadAt

    // The AI says the list is at its end and recorded nobody.
    world.clock.advance(AUDIENCE_GAP_MS)
    ai.script = (request) => {
      request.people!.record(batch([], { end: true }))
      return done({ reported: { status: 'done', reason: 'The profile shows no list of followers.' } })
    }
    await audience.readDue()
    expect(people().map((p) => p.follows)).toEqual([1, 1])
    expect(await state()).toMatchObject({ followersReadAt: readAt, followersComplete: false, problem: 'Nobody was read: The profile shows no list of followers.' })
    expect(translate('Nobody was read: The profile shows no list of followers.', 'ru')).toBe('Никто не прочитан: The profile shows no list of followers.')
    // Not tried again every minute.
    expect(await audience.readDue()).toBe(0)

    // No sentence from the AI: the application's own.
    world.clock.advance(AUDIENCE_GAP_MS)
    ai.script = () => done({ reported: null })
    await audience.readDue()
    expect((await state()).problem).toBe(NO_FOLLOWERS_FOUND)
    expect(translate(NO_FOLLOWERS_FOUND, 'ru')).toBe('На странице не найден список подписчиков.')

    // A reading that reads somebody clears it.
    world.clock.advance(AUDIENCE_GAP_MS)
    ai.script = (request) => {
      request.people!.record(batch(['ann']))
      return done()
    }
    await audience.readDue()
    expect(await state()).toMatchObject({ followersSeen: 1, followersComplete: false, problem: '' })
  })

  it('does not show a row an earlier version stored as the whole list of nobody as complete', async () => {
    instagramWorld()
    world.core.db.prepare('INSERT INTO audience_reads (channel_id, followers_seen, followers_complete) VALUES (?, 0, 1)').run(world.channel.id)
    expect((await state()).followersComplete).toBe(false)
  })

  it('still reads who liked when the followers look found nobody, and keeps what the followers look said', async () => {
    const { ai, audience } = instagramWorld()
    await sentPost('Moon8')
    ai.script = (request) => {
      if (request.people!.kind === 'followers') return done({ reported: { status: 'failed', reason: 'The "3 followers" link has no address.' } })
      request.people!.record(batch(['ann'], { post: 1, pages: [{ url: 'https://www.instagram.com/p/Moon8/liked_by', body: null }] }))
      return done()
    }
    await audience.readDue()
    expect(ai.requests.map((r) => r.people?.kind)).toEqual(['followers', 'likers'])
    expect(await state()).toMatchObject({ followersReadAt: null, likesReadAt: world.clock.now().toISOString(), problem: 'The AI could not read the list: The "3 followers" link has no address.' })
    expect(await audience.readDue()).toBe(0)
  })

  it('says so when the likes look ends with nobody read, and when a mission breaks at its start; neither is tried again within the day', async () => {
    const { ai, audience } = instagramWorld()
    await sentPost('Moon8')
    ai.script = (request) => {
      if (request.people!.kind === 'followers') {
        request.people!.record(batch(['ann']))
        return done()
      }
      return done({ reported: null })
    }
    await audience.readDue()
    expect(await state()).toMatchObject({ followersSeen: 1, likesReadAt: null, problem: NO_LIKES_FOUND })
    expect(await audience.readDue()).toBe(0)

    world.clock.advance(AUDIENCE_GAP_MS)
    ai.script = () => {
      throw new Error('The engine did not start.')
    }
    await audience.readDue()
    expect((await state()).problem).toBe('The reading stopped because of an error: The engine did not start.')
    expect(await audience.readDue()).toBe(0)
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
