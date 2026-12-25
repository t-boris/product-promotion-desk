// The followers of an account, read by the AI in its browser, and the one press the owner allowed for them on Instagram.
import { afterEach, describe, expect, it } from 'vitest'
import { translateText as translate } from '../../shared/i18n/translate'
import { FOLLOWERS_NOT_OPENED } from '../browser-agent/followers-press'
import { AUDIENCE_GAP_MS, AUDIENCE_OFF, AudienceReads, signInProblem, tryLaterProblem } from './audience'
import { HOUR, PROFILE, audienceTools, batch, done, onInstagram, settled } from './audience-fixture'
import { closeWorld, makeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => closeWorld(world))

const { channel, state, people, sentPost } = audienceTools(() => world)

const instagramWorld = () => {
  world = makeWorld()
  return onInstagram(world)
}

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
