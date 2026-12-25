// DEC-105: the account check on pages that do not simply name the profile the channel posts as: a community, a page of somebody else, a site that
// names the acting profile without a link, a page that is only watched, a look that names nobody, an address with a typo.

import { describe, expect, it } from 'vitest'
import { TestAuthority } from '../browser-agent/post-test-helpers'
import { translateText } from '../../shared/i18n/translate'
import { newId } from '../db/database'
import { PAGE, type Profile, VIVAA, BORIS, STRANGER, Site, type Checking, ready, checkAs, honest, honestByName, post, labels, count, view, run, identity, minutes, CONTENT } from './account-check-run-fixture'

describe('a channel whose address names nobody', () => {
  const FORUM = 'https://fake.test/c/astrology'
  const forumSite = (): Site => {
    const site = new Site('https://fake.test')
    site.actingAs = { name: 'Boris Marenko', url: 'https://fake.test/u/boris' }
    site.login = [site.actingAs]
    site.heading = 'Astrology'
    return site
  }

  it('keeps who the first good check saw, shows it with "Not this one", and after "Not this one" stops and asks the owner to switch once', async () => {
    const site = forumSite()
    const x = await ready({ site, platform: 'fake', url: FORUM, target: 'c/astrology' })
    checkAs(x, honest(site))
    const request = { hosts: ['fake.test'], platform: 'Forum', authority: new TestAuthority(x.w.core.tickets, { ...CONTENT, destination: FORUM }, x.w.account.id) }

    expect((await post(x, request)).accountCheck).toBeUndefined()
    expect(await view(x)).toMatchObject({
      postsAs: { label: 'Boris Marenko', how: 'first_check', profileUrl: 'https://fake.test/u/boris' },
      canReject: true,
      lastCheck: { passed: true, result: 'The browser acts as "Boris Marenko": kept as the profile this channel posts as.' }
    })

    const after = await x.w.call('channels.notThisIdentity', { channelId: x.channelId })
    expect(after).toMatchObject({ postsAs: null, canReject: false })

    const stopped = await post(x, { ...request, authority: new TestAuthority(x.w.core.tickets, { ...CONTENT, destination: FORUM }, x.w.account.id) })
    expect(stopped.accountCheck).toEqual({
      message: 'The browser is acting as "Boris Marenko", which you said this channel does not post as. Open the account\'s browser, switch to the profile this channel posts as once, then try again.'
    })
    expect(count(x, 'agent.post')).toBe(1)

    site.switchByHand({ name: 'Natal Bot', url: 'https://fake.test/u/natal_bot' })
    expect((await post(x, { ...request, authority: new TestAuthority(x.w.core.tickets, { ...CONTENT, destination: FORUM }, x.w.account.id) })).accountCheck).toBeUndefined()
    expect((await view(x)).postsAs).toMatchObject({ label: 'Natal Bot', how: 'first_check' })
    expect(identity(x)).toBeNull()
  })
})

describe('a stranger\'s page the owner publishes on as a visitor', () => {
  // Live 2026-12-04: @catchmyparty, a Page of somebody else, was checked as if the browser had to act as it.
  const STRANGERS_PAGE = 'https://www.facebook.com/catchmyparty'

  it('expects the account\'s own acting profile, never the page: the first good check keeps it, and nothing is pressed', async () => {
    const site = new Site()
    site.actingAs = BORIS
    site.login = [BORIS]
    site.heading = 'Catch My Party'
    const x = await ready({ site, url: STRANGERS_PAGE, target: '@catchmyparty', own: false })
    checkAs(x, honest(site))
    const outcome = await post(x, { authority: new TestAuthority(x.w.core.tickets, { ...CONTENT, destination: STRANGERS_PAGE }, x.w.account.id) })

    expect(outcome.accountCheck).toBeUndefined()
    expect(labels(x)).toEqual(['agent.accountCheck', 'agent.post'])
    expect(site.pressed).toEqual([])
    expect(await view(x)).toMatchObject({
      postsAs: { label: 'Boris Marenko', how: 'first_check', profileUrl: 'https://facebook.com/boris.marenko' },
      lastCheck: { passed: true, result: 'The browser acts as "Boris Marenko": kept as the profile this channel posts as.' }
    })
  })
})

describe('a site that names the acting profile without a link (Facebook\'s account menu)', () => {
  // Live 2026-12-05: on a Page, Facebook's top bar shows an avatar alone, and the account menu names the acting profile on an entry that leads to /me/.
  const STRANGERS_PAGE = 'https://www.facebook.com/karaspartyideas'
  const replyTo = (x: Checking) => post(x, { authority: new TestAuthority(x.w.core.tickets, { ...CONTENT, kind: 'reply', destination: `${STRANGERS_PAGE}/posts/1` }, x.w.account.id) })
  const strangers = async (): Promise<Checking> => {
    const site = new Site()
    site.linkless = true
    site.actingAs = BORIS
    site.login = [BORIS]
    site.heading = "Kara's Party Ideas"
    return ready({ site, url: STRANGERS_PAGE, target: '@karaspartyideas', own: false })
  }

  it('a reply on a stranger\'s page: the check reads the name in the account menu, keeps it, and passes on it the next time', async () => {
    const x = await strangers()
    checkAs(x, honestByName(x.site))

    expect((await replyTo(x)).accountCheck).toBeUndefined()
    expect(labels(x)).toEqual(['agent.accountCheck', 'agent.post'])
    // The one press is the account menu: nothing is switched, and nothing of the page's content is pressed.
    expect(x.site.pressed).toEqual(['e1'])
    expect(await view(x)).toMatchObject({
      postsAs: { label: 'Boris Marenko', how: 'first_check', profileUrl: null },
      lastCheck: { passed: true, result: 'The browser acts as "Boris Marenko": kept as the profile this channel posts as.', seenName: 'Boris Marenko', seenUrl: null }
    })
    // The brief tells the AI the page is somebody else's and sends it to the account control.
    const brief = x.w.t.engine.calls.find((call) => call.label === 'agent.accountCheck')?.prompt ?? ''
    expect(brief).toContain("- This page is NOT the owner's own")
    expect(brief).toContain('never by the content of the page')

    x.w.t.clock.advance(minutes(45))
    expect((await replyTo(x)).accountCheck).toBeUndefined()
    expect((await view(x)).lastCheck).toMatchObject({ passed: true, result: 'The browser acts as "Boris Marenko", the profile this channel posts as.' })
    expect(count(x, 'agent.post')).toBe(2)
  })

  it('never takes the name of the page itself: a look that names the page\'s heading records nobody, and the reply does not start', async () => {
    const x = await strangers()
    const answers: string[] = []
    checkAs(x, async (call) => {
      await call('browser_snapshot')
      answers.push((await call('identity_record', { name: "Kara's Party Ideas", ref: 'e5' })).text)
      answers.push((await call('identity_record', { name: "Kara's Party Ideas", profile_url: STRANGERS_PAGE })).text)
    })
    const outcome = await replyTo(x)

    expect(answers[0]).toMatch(/not the account control of the site/)
    expect(answers[1]).toMatch(/that page is somebody else's: it is not who the browser acts as/)
    expect(outcome.accountCheck?.message).toMatch(/^The application could not tell which profile the browser is acting as/)
    expect(count(x, 'agent.post')).toBe(0)
    expect((await view(x)).postsAs).toBeNull()
  })

  it('the owner\'s own Page: a name read in the account menu passes against the Page\'s name, and a wrong one is switched by the entry that names the Page', async () => {
    const right = await ready()
    right.site.linkless = true
    checkAs(right, honestByName(right.site))
    expect((await post(right)).accountCheck).toBeUndefined()
    expect(right.site.pressed).toEqual(['e1'])
    expect((await view(right)).lastCheck).toMatchObject({ passed: true, result: 'The browser acts as "VIVAA", the profile this channel posts as.', seenUrl: null })

    const wrong = await ready()
    wrong.site.linkless = true
    wrong.site.actingAs = BORIS
    checkAs(wrong, honestByName(wrong.site))
    expect((await post(wrong)).accountCheck).toBeUndefined()
    expect(wrong.site.actingAs).toBe(VIVAA)
    expect(count(wrong, 'agent.post')).toBe(1)
  })

  it('never erases the site\'s data on a name alone: another login named without a link stops the mission, and the owner is told to switch', async () => {
    const x = await ready()
    x.site.linkless = true
    x.site.actingAs = STRANGER
    x.site.login = [STRANGER]
    checkAs(x, honestByName(x.site))
    const outcome = await post(x)

    expect(outcome.accountCheck?.message).toBe(
      'The browser is acting as "Someone Else", and this channel posts as "VIVAA". The application could not switch: the account menu offers no switch to it, and the site names the acting profile without a link, so the application did not sign the site out on a name alone. Open the account\'s browser and switch there once.'
    )
    expect(translateText(outcome.accountCheck?.message ?? '', 'ru')).toContain('приложение не стало выходить из сайта из-за одного имени')
    expect(x.w.t.browser.clearedSites).toEqual([])
    expect(x.site.signIns).toEqual([])
    expect(count(x, 'agent.post')).toBe(0)
  })
})

describe('a page that is only watched', () => {
  const WATCHED = 'https://www.facebook.com/karaspartyideas'
  const ONLY_WATCHED = 'This page is only watched: nothing is posted here, so there is no profile to check.'
  /** The live channel: a stranger's Page, set to observe, on which nothing of the owner's was ever sent. */
  const watched = async (): Promise<Checking> => {
    const x = await ready({ url: WATCHED, target: '@karaspartyideas', own: false })
    x.w.core.db.prepare("UPDATE channels SET mode = 'observe' WHERE id = ?").run(x.channelId)
    return x
  }

  it('has no profile to check: the card says so, and "Check the account now" is refused with the same words before anything is opened', async () => {
    const x = await watched()

    expect(await view(x)).toMatchObject({ onlyWatched: true, cannotCheck: ONLY_WATCHED, postsAs: null })
    await expect(x.w.call('channels.runAccountCheck', { channelId: x.channelId })).rejects.toThrow(ONLY_WATCHED)
    expect(labels(x)).toEqual([])
    expect(x.site.log).toEqual([])
    expect(await run(x)).toBeNull()
    expect(translateText(ONLY_WATCHED, 'ru')).toBe('За этой страницей только наблюдают: здесь ничего не публикуется, поэтому проверять профиль не нужно.')
  })

  it('stops being only watched with the first thing the owner sends there or when replies are drafted for it, and never is for the owner\'s own page or a community', async () => {
    const drafted = await watched()
    drafted.w.core.db.prepare("UPDATE channels SET mode = 'approval' WHERE id = ?").run(drafted.channelId)
    expect(await view(drafted)).toMatchObject({ onlyWatched: false, cannotCheck: null })

    const x = await watched()
    const at = x.w.core.clock.now().toISOString()
    const [opportunity, draft, approval] = [newId(), newId(), newId()]
    x.w.core.db.prepare("INSERT INTO opportunities (id, channel_id, product_id, kind, state, destination, created_at, updated_at) VALUES (?, ?, ?, 'reply', 'sending', ?, ?, ?)").run(opportunity, x.channelId, x.w.productId, `${WATCHED}/posts/1`, at, at)
    x.w.core.db.prepare("INSERT INTO drafts (id, opportunity_id, text, author, created_at) VALUES (?, ?, 'A reply.', 'owner', ?)").run(draft, opportunity, at)
    x.w.core.db.prepare("INSERT INTO approvals (id, draft_id, content_hash, account_id, destination, approved_by, approved_at) VALUES (?, ?, 'hash', ?, ?, 'owner', ?)").run(approval, draft, x.w.account.id, `${WATCHED}/posts/1`, at)
    x.w.core.db
      .prepare("INSERT INTO send_actions (id, opportunity_id, draft_id, approval_id, content_hash, account_id, destination, state, attempted_at, authorization_basis) VALUES (?, ?, ?, ?, 'hash', ?, ?, 'reserved', ?, 'owner')")
      .run(newId(), opportunity, draft, approval, x.w.account.id, `${WATCHED}/posts/1`, at)
    expect(await view(x)).toMatchObject({ onlyWatched: false, cannotCheck: null })

    const own = await ready()
    own.w.core.db.prepare("UPDATE channels SET mode = 'observe' WHERE id = ?").run(own.channelId)
    expect(await view(own)).toMatchObject({ onlyWatched: false, cannotCheck: null })
    const community = await ready({ platform: 'reddit', url: 'https://www.reddit.com/r/astrology/', target: 'r/astrology', own: false })
    community.w.core.db.prepare("UPDATE channels SET mode = 'observe' WHERE id = ?").run(community.channelId)
    expect(await view(community)).toMatchObject({ onlyWatched: false, cannotCheck: null })
  })
})

describe('a look that names nobody', () => {
  it('is made once more with the channel opened again, and the check passes on the second look', async () => {
    const x = await ready()
    let looks = 0
    checkAs(x, async (call) => {
      looks += 1
      // The first look reads the page and records nobody, as the live look on the owner's own Page once did.
      if (looks === 1) await call('browser_snapshot')
      else await honest(x.site)(call)
    })
    const outcome = await post(x)

    expect(outcome.accountCheck).toBeUndefined()
    expect(labels(x)).toEqual(['agent.accountCheck', 'agent.accountCheck', 'agent.post'])
    expect(x.site.log.filter((line) => line === `goto ${PAGE}`)).toHaveLength(2)
    expect(x.site.pressed).toEqual([])
    expect((await run(x))?.lines).toEqual(expect.arrayContaining(['Opening the channel again to look once more']))
    const logged = x.w.core.log.list(50).find((entry) => entry.message.endsWith('The AI recorded no profile the browser acts as: the channel is opened again and looked at once more.'))
    expect(logged).toBeDefined()
    // Both lines reach the owner in the application's language.
    expect(translateText('Opening the channel again to look once more', 'ru')).toBe('Открываю канал ещё раз, чтобы посмотреть снова')
    expect(translateText(logged?.message ?? '', 'ru')).toMatch(/^Проверка аккаунта для .+: ИИ не записал, от имени какого профиля действует браузер — канал открывается ещё раз, и ИИ смотрит снова\.$/)
  })

  it('stops after the second empty look, and not before: the mission does not start', async () => {
    const x = await ready()
    checkAs(x, async (call) => void (await call('browser_snapshot')))
    const outcome = await post(x)

    expect(outcome.accountCheck?.message).toBe("The application could not tell which profile the browser is acting as: the AI did not find it in the site's top bar or account menu.")
    expect(translateText(outcome.accountCheck?.message ?? '', 'ru')).toBe('Приложение не смогло определить, от имени какого профиля действует браузер: ИИ не нашёл его ни в верхней панели сайта, ни в меню аккаунта.')
    expect(count(x, 'agent.accountCheck')).toBe(2)
    expect(count(x, 'agent.post')).toBe(0)
  })
})

describe('a channel address that names another handle than the account is', () => {
  // Live 2026-12-04: the channel "@natalmystic.offical" (a typo) of the account "@natalmystic.official". The owner's data is not changed by the check.
  const OFFICIAL: Profile = { name: 'natalmystic.official', url: 'https://www.instagram.com/natalmystic.official/' }
  const TYPO = 'https://www.instagram.com/natalmystic.offical/'

  it('says the address is likely wrong instead of trying to switch, presses nothing and erases nothing', async () => {
    const site = new Site('https://www.instagram.com')
    site.actingAs = OFFICIAL
    site.login = [OFFICIAL]
    site.heading = 'natalmystic.official'
    site.redirects.clear()
    const x = await ready({ site, platform: 'instagram', url: TYPO, target: '@natalmystic.offical', identity: '@natalmystic.official' })
    checkAs(x, honest(site))
    const outcome = await post(x, { hosts: ['instagram.com'], platform: 'Instagram', authority: new TestAuthority(x.w.core.tickets, { ...CONTENT, destination: TYPO }, x.w.account.id) })

    expect(outcome.accountCheck?.message).toBe("The channel's address names @natalmystic.offical, but this account is @natalmystic.official. Check the channel's address, or press Correct the channel's address on the channel's card.")
    expect(translateText(outcome.accountCheck?.message ?? '', 'ru')).toBe('Адрес канала называет @natalmystic.offical, а этот аккаунт — @natalmystic.official. Проверьте адрес канала или нажмите «Исправить адрес канала» на карточке канала.')
    expect(site.pressed).toEqual([])
    expect(x.w.t.browser.clearedSites).toEqual([])
    expect(site.signIns).toEqual([])
    expect(count(x, 'agent.post')).toBe(0)
    // The owner's data stays as it was: the channel's address and the account's identity are the owner's to change.
    expect(x.w.core.repos.channel(x.channelId).url).toBe(TYPO)
    expect(identity(x)).toBe('@natalmystic.official')
  })
})
