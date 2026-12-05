// DEC-105: the rules of the account check that read no page and run no AI. The places of a channel (where the site sends its address), who a channel
// posts as, whether the browser acts as that identity, and which controls the application presses for the AI in a check. The check itself, with a site
// and an engine, is tested in channels/account-check-run.test.ts.

import { describe, expect, it } from 'vitest'
import { ControlledSession } from '../browser-session'
import { FakeClock, FakePage } from '../testing/fakes'
import { TicketAuthority } from '../tickets'
import {
  ACCOUNT_CHECK_TOOLS,
  accountCheckPrompt,
  actingControl,
  addressMisnamesAccount,
  addressWords,
  confirmControlProblem,
  describeIdentity,
  expectedIdentity,
  isSignInAddress,
  landingIsPlace,
  menuControlProblem,
  newCheckState,
  placeAddress,
  profileKey,
  sameIdentity,
  samePlace,
  switchControlProblem,
  nameOfPlace,
  type AccountCheckSetup,
  type ControlFacts
} from './account-check'
import { postMissionPrompt } from './post-mission'
import { destinationMatches, type PostAuthority, type PostMissionRequest } from './post-submit'
import { BrowserToolbox } from './toolbox'

const FB_HOSTS = ['facebook.com', 'fb.com']
/** A Facebook Page's address, and the address Facebook sends it to (the Page's profile in the new Pages experience). */
const PAGE = 'https://www.facebook.com/1486598477868133'
const PAGE_PROFILE = 'https://www.facebook.com/profile.php?id=61596875050054'
const LEARNED = placeAddress(PAGE_PROFILE) as string

const facebookPage = (places: string[] = [LEARNED]) =>
  expectedIdentity({ platform: 'facebook', own: true, url: PAGE, target: 'VIVAA', accountIdentity: null, places, placeName: 'VIVAA', kept: null })

describe('a place of a channel', () => {
  it('is an address read the same whatever "www.", "m." or fb.com, the case of the path and the noise of the query: only the number of a profile.php stays', () => {
    expect(placeAddress('http://WWW.Facebook.com/Profile.php?id=61596875050054&sk=about&ref=bookmarks')).toBe('https://facebook.com/profile.php?id=61596875050054')
    expect(placeAddress('https://fb.com/1486598477868133/')).toBe('https://facebook.com/1486598477868133')
    expect(samePlace('https://m.facebook.com/1486598477868133?ref=share', PAGE)).toBe(true)
    expect(samePlace(PAGE_PROFILE, 'https://www.facebook.com/profile.php?id=100000000000001')).toBe(false)
    expect(samePlace('https://www.instagram.com/NatalMystic/', 'https://instagram.com/natalmystic')).toBe(true)
    expect(placeAddress('mailto:owner@example.com')).toBeNull()
    expect(placeAddress('not an address')).toBeNull()
  })

  it('is learned from where the site sent the channel\'s address: Facebook\'s Page number to its profile.php?id= address', () => {
    expect(landingIsPlace(PAGE, PAGE_PROFILE, FB_HOSTS)).toBe(true)
    expect(landingIsPlace(PAGE, 'https://web.facebook.com/profile.php?id=61596875050054&sk=photos', FB_HOSTS)).toBe(true)
  })

  it('is never a sign-in, sign-up, check or recovery page, the front page of the site, the same address, or a page of another site', () => {
    for (const page of [
      'https://www.facebook.com/login/?next=https%3A%2F%2Fwww.facebook.com%2F1486598477868133',
      'https://www.facebook.com/login.php',
      'https://www.facebook.com/checkpoint/1501092823525282/',
      'https://www.facebook.com/two_step_verification/authentication/',
      'https://www.facebook.com/recover/initiate/',
      'https://www.facebook.com/r.php',
      'https://www.facebook.com/',
      'https://www.facebook.com/1486598477868133/',
      'https://evil.test/profile.php?id=61596875050054'
    ]) {
      expect(landingIsPlace(PAGE, page, FB_HOSTS), page).toBe(false)
    }
    expect(isSignInAddress('https://www.facebook.com/login/')).toBe(true)
    expect(isSignInAddress('https://www.instagram.com/accounts/login/')).toBe(true)
    expect(isSignInAddress('https://www.instagram.com/challenge/')).toBe(true)
    expect(isSignInAddress(PAGE_PROFILE)).toBe(false)
  })

  it('lets a post mission open the address the site sent the channel to only once it was learned, and never for a reply', () => {
    expect(destinationMatches(PAGE_PROFILE, PAGE, 'post', FB_HOSTS)).toBe(false)
    expect(destinationMatches(PAGE_PROFILE, PAGE, 'post', FB_HOSTS, [LEARNED])).toBe(true)
    expect(destinationMatches('https://www.facebook.com/profile.php?id=61596875050054&sk=about', PAGE, 'post', FB_HOSTS, [LEARNED])).toBe(true)
    // Another profile.php is another place.
    expect(destinationMatches('https://www.facebook.com/profile.php?id=100000000000001', PAGE, 'post', FB_HOSTS, [LEARNED])).toBe(false)
    // A reply goes to a thread: a place of the channel never stands for it.
    expect(destinationMatches(PAGE_PROFILE, 'https://www.facebook.com/1486598477868133/posts/pfbid02abc', 'reply', FB_HOSTS, [LEARNED])).toBe(false)
    // The channel's own address still matches, and the composer exception of the front page is kept.
    expect(destinationMatches(PAGE, PAGE, 'post', FB_HOSTS, [LEARNED])).toBe(true)
    expect(destinationMatches('https://www.facebook.com/', PAGE, 'post', FB_HOSTS, [LEARNED])).toBe(true)
  })
})

describe('who a channel posts as', () => {
  it('is the profile a Facebook Page\'s address names, with the numbers of the places it was sent to, and the name its page shows', () => {
    expect(facebookPage()).toEqual({ handle: null, name: 'VIVAA', profileUrl: 'https://facebook.com/1486598477868133', ids: ['1486598477868133', '61596875050054'], how: 'target' })
  })

  it('is the handle an Instagram address names, and the account\'s own user on Reddit', () => {
    expect(expectedIdentity({ platform: 'instagram', own: true, url: 'https://www.instagram.com/natalmystic/', target: '@natalmystic', accountIdentity: null, places: [], placeName: null, kept: null })).toMatchObject({
      handle: 'natalmystic',
      ids: ['natalmystic'],
      how: 'target'
    })
    expect(expectedIdentity({ platform: 'reddit', own: false, url: 'https://www.reddit.com/r/astrology', target: 'r/astrology', accountIdentity: 'Natal_Bot', places: [], placeName: null, kept: null })).toMatchObject({
      handle: 'natal_bot',
      how: 'target'
    })
  })

  it('is what a first check kept when nothing else tells it, and nobody before that', () => {
    const sources = { platform: 'fake', own: false, url: 'https://fake.test/r/astrology', target: 'r/astrology', accountIdentity: null, places: [], placeName: null }
    expect(expectedIdentity({ ...sources, kept: null })).toBeNull()
    expect(expectedIdentity({ ...sources, kept: { name: 'Boris Marenko', profileUrl: 'https://fake.test/u/boris', how: 'first_check' } })).toEqual({
      handle: null,
      name: 'Boris Marenko',
      profileUrl: 'https://fake.test/u/boris',
      ids: ['boris'],
      how: 'first_check'
    })
  })

  it('is never a stranger\'s page the channel only watches or replies on: then it is what a first check kept, or nobody yet', () => {
    // Live 2026-12-04: @catchmyparty, a Page the product watches, was checked as if the browser had to act as it.
    const stranger = { platform: 'facebook', own: false, url: 'https://www.facebook.com/catchmyparty', target: '@catchmyparty', accountIdentity: null, places: [], placeName: 'Catch My Party' }
    expect(expectedIdentity({ ...stranger, kept: null })).toBeNull()
    expect(expectedIdentity({ ...stranger, kept: { name: 'Boris Marenko', profileUrl: 'https://www.facebook.com/boris.marenko', how: 'first_check' } })).toMatchObject({ name: 'Boris Marenko', how: 'first_check' })
  })

  it('names a mistyped address, not a switch, when the browser acts as the account itself and the address names another handle', () => {
    // Live 2026-12-04: the channel "@natalmystic.offical" of the account "@natalmystic.official".
    const expected = expectedIdentity({ platform: 'instagram', own: true, url: 'https://www.instagram.com/natalmystic.offical/', target: '@natalmystic.offical', accountIdentity: null, places: [], placeName: null, kept: null })
    if (!expected) throw new Error('an Instagram address names a profile')
    const seen = { name: 'natalmystic.official', profileUrl: 'https://www.instagram.com/natalmystic.official/' }
    expect(addressMisnamesAccount('instagram', expected, seen, '@natalmystic.official')).toBe(true)
    expect(addressWords(expected, '@natalmystic.official')).toBe("The channel's address names @natalmystic.offical, but this account is @natalmystic.official. Check the channel's address, or press Correct the channel's address on the channel's card.")
    // The browser acts as somebody else than the account: that is a wrong login, and the check switches or signs in as before.
    expect(addressMisnamesAccount('instagram', expected, { name: 'someone', profileUrl: 'https://www.instagram.com/someone/' }, '@natalmystic.official')).toBe(false)
    // The account's identity is not known, or is the handle the address names: nothing tells the address is wrong.
    expect(addressMisnamesAccount('instagram', expected, seen, null)).toBe(false)
    expect(addressMisnamesAccount('instagram', expected, seen, '@natalmystic.offical')).toBe(false)
    // An identity a first check kept is not the address's: it is never "misnamed".
    expect(addressMisnamesAccount('instagram', { handle: null, how: 'first_check' }, seen, '@natalmystic.official')).toBe(false)
  })

  it('is named to the owner by its name, else its handle, else the address of its profile', () => {
    expect(describeIdentity({ name: '  Boris   Marenko ' })).toBe('Boris Marenko')
    expect(describeIdentity({ handle: '@NatalMystic' })).toBe('@natalmystic')
    expect(describeIdentity({ profileUrl: PAGE_PROFILE })).toBe('facebook.com/profile.php?id=61596875050054')
    expect(describeIdentity({})).toBe('an unknown profile')
  })
})

describe('sameIdentity', () => {
  it('takes the profile the site sent the Page to as the Page, once that place is known, and not before', () => {
    expect(sameIdentity(facebookPage() as NonNullable<ReturnType<typeof facebookPage>>, { name: 'VIVAA', profileUrl: PAGE_PROFILE }, 'facebook')).toBe(true)
    expect(sameIdentity(facebookPage([]) as NonNullable<ReturnType<typeof facebookPage>>, { name: 'VIVAA', profileUrl: PAGE_PROFILE }, 'facebook')).toBe(false)
  })

  it('goes by the profile\'s address: a profile with the same name at another address is another profile', () => {
    const page = facebookPage() as NonNullable<ReturnType<typeof facebookPage>>
    expect(sameIdentity(page, { name: 'Boris Marenko', profileUrl: 'https://www.facebook.com/boris.marenko' }, 'facebook')).toBe(false)
    expect(sameIdentity(page, { name: 'VIVAA', profileUrl: 'https://www.facebook.com/vivaa.copy' }, 'facebook')).toBe(false)
    expect(sameIdentity(page, { name: 'Something else', profileUrl: 'https://m.facebook.com/1486598477868133/' }, 'facebook')).toBe(true)
    expect(sameIdentity(page, { name: 'VIVAA', profileUrl: null }, 'facebook')).toBe(false)
  })

  it('reads handles whatever their case, and a Reddit user by its own address only', () => {
    const insta = { handle: 'natalmystic', name: null, profileUrl: 'https://instagram.com/natalmystic', ids: ['natalmystic'] }
    expect(sameIdentity(insta, { name: 'Natal Mystic', profileUrl: 'https://www.instagram.com/NatalMystic/' }, 'instagram')).toBe(true)
    expect(sameIdentity(insta, { name: 'natalmystic', profileUrl: 'https://www.instagram.com/natal.mystic/' }, 'instagram')).toBe(false)
    const reddit = { handle: 'natal_bot', name: null, profileUrl: null, ids: ['natal_bot'] }
    expect(sameIdentity(reddit, { name: 'u/natal_bot', profileUrl: 'https://www.reddit.com/user/natal_bot/' }, 'reddit')).toBe(true)
    expect(sameIdentity(reddit, { name: 'natal_bot', profileUrl: 'https://www.reddit.com/user/someone_else/' }, 'reddit')).toBe(false)
  })

  it('compares names, exactly but for case and spaces, only when nothing else is known of the expected identity', () => {
    const named = { handle: null, name: 'Boris Marenko', profileUrl: null, ids: [] }
    expect(sameIdentity(named, { name: '  boris   MARENKO ', profileUrl: 'https://fake.test/u/whoever' }, 'fake')).toBe(true)
    expect(sameIdentity(named, { name: 'Boris', profileUrl: null }, 'fake')).toBe(false)
    expect(sameIdentity({ handle: null, name: null, profileUrl: null, ids: [] }, { name: '', profileUrl: null }, 'fake')).toBe(false)
  })

  it('judges a name the application read on the account control, where the site shows no link, by the expected name or handle; a bare name proves nothing', () => {
    const page = facebookPage() as NonNullable<ReturnType<typeof facebookPage>>
    // Facebook's account menu names the acting profile without a link that names it: the name read there decides.
    expect(sameIdentity(page, { name: 'vivaa', profileUrl: null, readFrom: 'account_menu' }, 'facebook')).toBe(true)
    expect(sameIdentity(page, { name: 'Boris Marenko', profileUrl: null, readFrom: 'account_menu' }, 'facebook')).toBe(false)
    expect(sameIdentity(page, { name: 'VIVAA', profileUrl: null }, 'facebook')).toBe(false)
    const insta = { handle: 'natalmystic', name: 'Natal Mystic', profileUrl: 'https://instagram.com/natalmystic', ids: ['natalmystic'] }
    expect(sameIdentity(insta, { name: '@NatalMystic', profileUrl: null, readFrom: 'top_bar' }, 'instagram')).toBe(true)
    expect(sameIdentity(insta, { name: 'natal mystic', profileUrl: null, readFrom: 'top_bar' }, 'instagram')).toBe(true)
    expect(sameIdentity(insta, { name: 'natalmystic.shop', profileUrl: null, readFrom: 'top_bar' }, 'instagram')).toBe(false)
    // A link, when the site gives one, still decides before any name.
    expect(sameIdentity(page, { name: 'VIVAA', profileUrl: 'https://www.facebook.com/vivaa.copy', readFrom: 'account_menu' }, 'facebook')).toBe(false)
    // The account itself, named by its handle without a link, while the channel's address names another handle.
    const mistyped = { handle: 'natalmystic.offical', how: 'target' as const }
    expect(addressMisnamesAccount('instagram', mistyped, { name: 'natalmystic.official', profileUrl: null, readFrom: 'top_bar' }, 'natalmystic.official')).toBe(true)
    expect(addressMisnamesAccount('instagram', mistyped, { name: 'natalmystic.official', profileUrl: null }, 'natalmystic.official')).toBe(false)
  })

  it('never takes an address that leads to whoever is signed in as a profile', () => {
    expect(profileKey('facebook', 'https://www.facebook.com/me')).toBeNull()
    expect(profileKey('fake', 'https://fake.test/settings/profile')).toBeNull()
    expect(profileKey('facebook', 'https://www.facebook.com/people/Vivaa/61596875050054/')).toBe('61596875050054')
    expect(profileKey('facebook', PAGE_PROFILE)).toBe('61596875050054')
  })
})

const facts = (over: Partial<ControlFacts> = {}): ControlFacts => ({ label: '', text: '', links: [], popup: '', topBar: false, avatar: false, inMenu: false, card: null, ...over })
const button = (name: string, role = 'button') => ({ role, name })
const SEEN_BORIS = { name: 'Boris Marenko', profileUrl: 'https://facebook.com/boris.marenko' }

describe('what the check presses as the account menu', () => {
  const page = facebookPage()

  it.each(['Your profile', 'Account menu', 'See all profiles', 'Switch accounts', 'Switch profiles', 'Ваш профиль', 'Все профили'])('presses a control named %j wherever it is', (name) => {
    expect(menuControlProblem('facebook', button(name), facts(), page)).toBeNull()
    expect(menuControlProblem('facebook', button(name), facts({ inMenu: true }), page)).toBeNull()
  })

  it('presses the avatar that opens a menu in the top bar, the word "Profile" there, and "More" of the side bar, but none of them inside an open menu', () => {
    expect(menuControlProblem('facebook', button(''), facts({ popup: 'menu', topBar: true, avatar: true }), page)).toBeNull()
    expect(menuControlProblem('instagram', button('Profile', 'link'), facts({ topBar: true }), null)).toBeNull()
    expect(menuControlProblem('instagram', button('More', 'link'), facts({ topBar: true }), null)).toBeNull()
    expect(menuControlProblem('instagram', button('More', 'link'), facts({ topBar: true, inMenu: true }), null)).toMatch(/not the account or profile menu/)
    expect(menuControlProblem('facebook', button('Profile'), facts({ topBar: false }), page)).toMatch(/not the account or profile menu/)
    expect(menuControlProblem('facebook', button(''), facts({ popup: 'menu', topBar: true, avatar: false }), page)).toMatch(/not the account or profile menu/)
  })

  it.each([
    'Log out',
    'Log Out',
    'Sign out',
    'Settings',
    'Settings & privacy',
    'Privacy Center',
    'Accounts Center',
    'Add account',
    'Add another profile',
    'Create new profile or Page',
    'Create',
    'Help & support',
    'Report a problem',
    'Manage profiles',
    'Log in',
    'Выйти',
    'Настройки и конфиденциальность',
    'Добавить аккаунт',
    'Your profile settings'
  ])('never presses %j, even where an account menu would be', (name) => {
    expect(menuControlProblem('facebook', button(name), facts({ topBar: true, popup: 'menu', avatar: true }), page)).toMatch(/never presses it/)
  })

  it('reads the aria label and the words inside the control too: a settings cog with an empty name is still a setting', () => {
    expect(menuControlProblem('facebook', button(''), facts({ label: 'Settings', topBar: true, popup: 'menu', avatar: true }), page)).toMatch(/never presses it/)
    expect(menuControlProblem('facebook', button('Your profile'), facts({ text: 'Your profile Log out' }), page)).toMatch(/never presses it/)
  })

  it('sends a control that names the profile the channel posts as to identity_switch: a press on it may switch', () => {
    expect(menuControlProblem('facebook', button('VIVAA'), facts({ topBar: true }), page)).toMatch(/use identity_switch/)
    expect(menuControlProblem('facebook', button('Open profile'), facts({ links: [PAGE_PROFILE] }), page)).toMatch(/use identity_switch/)
  })
})

describe('where the check reads a profile shown as a name without a link', () => {
  it('takes the entry of the account menu the application opened in this look, and the account control of the top bar', () => {
    expect(actingControl('Boris Marenko', button('Boris Marenko', 'link'), facts({ inMenu: true }), true)).toEqual({ from: 'account_menu' })
    expect(actingControl('boris marenko', button('', 'link'), facts({ inMenu: true, text: 'Boris Marenko See all profiles' }), true)).toEqual({ from: 'account_menu' })
    // X: the account switcher of the side bar is named "Account menu" and shows the name and the handle.
    expect(actingControl('Natal Mystic', button('Account menu'), facts({ topBar: true, text: 'Natal Mystic @natalmystic' }), false)).toEqual({ from: 'top_bar' })
    expect(actingControl('Natal Mystic', button('Natal Mystic'), facts({ topBar: true, popup: 'menu', avatar: true }), false)).toEqual({ from: 'top_bar' })
  })

  it('never takes a name from the content of the page, from a menu the application did not open, or from a control that does not show it', () => {
    // The heading and the posts of a stranger's Page name the stranger, not the browser's profile.
    expect(actingControl('Kara\'s Party Ideas', button('Kara\'s Party Ideas', 'link'), facts(), false)).toMatchObject({ problem: expect.stringMatching(/not the account control of the site/) })
    expect(actingControl('Kara\'s Party Ideas', button('Kara\'s Party Ideas', 'link'), facts({ topBar: true }), false)).toMatchObject({ problem: expect.stringMatching(/not the account control of the site/) })
    expect(actingControl('Kara\'s Party Ideas', button('Kara\'s Party Ideas', 'link'), facts({ inMenu: true }), false)).toMatchObject({ problem: expect.stringMatching(/did not open in this look/) })
    expect(actingControl('Boris Marenko', button('Your profile'), facts({ topBar: true, popup: 'menu', avatar: true }), false)).toMatchObject({ problem: expect.stringMatching(/does not show the name/) })
    expect(actingControl('B', button('B'), facts({ inMenu: true }), true)).toMatchObject({ problem: expect.stringMatching(/does not show the name/) })
  })

  it('never takes an entry that switches to a profile as the acting one, unless the words are the profile\'s own name', () => {
    expect(actingControl('VIVAA', button('Switch to VIVAA'), facts({ inMenu: true }), true)).toMatchObject({ problem: expect.stringMatching(/switches to a profile/) })
    expect(actingControl('Switch Studio', button('Switch Studio', 'link'), facts({ inMenu: true }), true)).toEqual({ from: 'account_menu' })
  })
})

describe('the brief of a check', () => {
  const brief = (own: boolean): string => accountCheckPrompt({ platform: 'facebook', address: PAGE, own, expected: own ? facebookPage() : null, rejected: null, again: false })

  it('sends the AI to the site\'s account control and never to the content of the page, and lets it name a control when there is no link', () => {
    for (const text of [brief(true), brief(false)]) {
      expect(text).toContain('never by the content of the page')
      expect(text).toContain('When the top bar does not name the profile (an avatar alone, "Your profile"), open the account menu: call account_menu_open')
      expect(text).toContain('give ref instead of profile_url')
    }
  })

  it('says a page that is not the owner\'s own is somebody else\'s, so its name and links are not looked at', () => {
    expect(brief(false)).toContain("- This page is NOT the owner's own")
    expect(brief(false)).toContain('Nobody is known yet as the profile this channel posts as')
    expect(brief(true)).not.toContain("NOT the owner's own")
  })
})

describe('what the check presses as the switch', () => {
  const page = facebookPage() as NonNullable<ReturnType<typeof facebookPage>>

  it('presses the entry of the profile the channel posts as in the list of profiles, by its name or a link to it', () => {
    expect(switchControlProblem('facebook', button('VIVAA', 'menuitemradio'), facts({ inMenu: true }), page, SEEN_BORIS)).toBeNull()
    expect(switchControlProblem('facebook', button('Page', 'link'), facts({ inMenu: true, links: [PAGE_PROFILE] }), page, SEEN_BORIS)).toBeNull()
  })

  it('presses "Switch" in a card that names that profile: Facebook\'s "You\'re switching to VIVAA" card counts', () => {
    expect(switchControlProblem('facebook', button('Switch'), facts({ card: { text: "Switch to VIVAA's Page? You'll be able to post as VIVAA. Switch Cancel", links: [] } }), page, SEEN_BORIS)).toBeNull()
    expect(switchControlProblem('facebook', button('Switch Now'), facts({ card: { text: 'VIVAA', links: [PAGE_PROFILE] } }), page, SEEN_BORIS)).toBeNull()
  })

  it('refuses a control that names another identity, or the one the browser acts as now', () => {
    expect(switchControlProblem('facebook', button('Natal Mystic Shop', 'menuitemradio'), facts({ inMenu: true }), page, SEEN_BORIS)).toMatch(/Neither this control nor the card/)
    expect(switchControlProblem('facebook', button('Switch'), facts({ card: { text: 'Switch to Natal Mystic Shop', links: [] } }), page, SEEN_BORIS)).toMatch(/Neither this control nor the card/)
    expect(switchControlProblem('facebook', button('Boris Marenko', 'menuitemradio'), facts({ inMenu: true }), page, SEEN_BORIS)).toMatch(/the profile the browser acts as now/)
  })

  it('refuses a card that names both, a control with no switch words beside a card that names it, and a press that signs out', () => {
    expect(switchControlProblem('facebook', button('Switch'), facts({ card: { text: 'Boris Marenko VIVAA Switch', links: [] } }), page, SEEN_BORIS)).toMatch(/names both/)
    expect(switchControlProblem('facebook', button('Learn more'), facts({ card: { text: 'Switch to VIVAA', links: [] } }), page, SEEN_BORIS)).toMatch(/neither a switch/)
    expect(switchControlProblem('facebook', button('Log out of VIVAA'), facts(), page, SEEN_BORIS)).toMatch(/never presses it/)
    expect(switchControlProblem('facebook', button('Add VIVAA to Accounts Center'), facts(), page, SEEN_BORIS)).toMatch(/never presses it/)
  })

  it('confirms a switch only with a button whose whole name confirms, in a card that names that profile and not the current one', () => {
    const card = { text: "You're switching to VIVAA. Switch Cancel", links: [] }
    expect(confirmControlProblem('facebook', button('Switch'), facts({ card }), page, SEEN_BORIS)).toBeNull()
    expect(confirmControlProblem('facebook', button('Cancel'), facts({ card }), page, SEEN_BORIS)).toMatch(/only the button that confirms it/)
    expect(confirmControlProblem('facebook', button('Switch'), facts({ card: { text: 'Switch to Natal Mystic Shop', links: [] } }), page, SEEN_BORIS)).toMatch(/does not name/)
    expect(confirmControlProblem('facebook', button('Switch'), facts({ card: { text: 'Boris Marenko → VIVAA', links: [] } }), page, SEEN_BORIS)).toMatch(/names both/)
    expect(confirmControlProblem('facebook', button('Switch'), facts(), page, SEEN_BORIS)).toMatch(/does not name/)
  })
})

describe('the toolbox of a check', () => {
  const toolbox = (over: Partial<AccountCheckSetup> = {}) => {
    const page = new FakePage()
    page.currentUrl = PAGE_PROFILE
    const session = new ControlledSession('acc', async () => page, new TicketAuthority(new FakeClock()))
    const setup: AccountCheckSetup = { platform: 'facebook', expected: facebookPage(), rejected: null, state: newCheckState(), ...over }
    const box = new BrowserToolbox({
      withPage: (work) => session.withAgentControl('check', work),
      hosts: FB_HOSTS,
      values: {},
      sleep: async () => undefined,
      say: () => undefined,
      ask: async () => 'Nobody can be asked in this check.',
      note: () => undefined,
      report: () => undefined,
      maxCalls: 30,
      check: setup
    })
    return { page, box, setup }
  }

  it('has exactly the six tools: three that read and the three the application answers itself', () => {
    const { box } = toolbox()
    expect(box.tools.map((tool) => tool.name)).toEqual(['browser_snapshot', 'browser_scroll', 'browser_wait_for', 'account_menu_open', 'identity_record', 'identity_switch'])
    expect(ACCOUNT_CHECK_TOOLS.map((tool) => tool.name)).toEqual(['account_menu_open', 'identity_record', 'identity_switch'])
  })

  it.each(['browser_click', 'browser_type', 'browser_navigate', 'browser_evaluate', 'browser_submit', 'report_result', 'ask_owner'])('refuses %s', async (name) => {
    const { box, page } = toolbox()
    const result = await box.call(name, { ref: 'e1', text: 'x', url: PAGE })
    expect(result.isError).toBe(true)
    expect(page.steps).toEqual([])
  })

  it('refuses a profile link that is not on the page, off the site, or one that names nobody, and keeps nothing', async () => {
    const { box, page, setup } = toolbox()
    page.responses = [{ match: 'profile-links', value: ['https://www.facebook.com/boris.marenko', 'https://www.facebook.com/me'] }]
    expect(await box.call('identity_record', { name: 'VIVAA', profile_url: PAGE_PROFILE })).toMatchObject({ isError: true, text: expect.stringMatching(/No link with this address is on the page/) })
    expect(await box.call('identity_record', { name: 'VIVAA', profile_url: 'https://evil.test/profile.php?id=61596875050054' })).toMatchObject({ isError: true, text: expect.stringMatching(/must be on the platform/) })
    expect(await box.call('identity_record', { name: 'Me', profile_url: 'https://www.facebook.com/me' })).toMatchObject({ isError: true, text: expect.stringMatching(/does not name one profile/) })
    expect(await box.call('identity_record', { name: 'Login', profile_url: 'https://www.facebook.com/login/' })).toMatchObject({ isError: true })
    expect(setup.state.seen).toBeNull()
    expect(await box.call('identity_record', { name: 'Boris Marenko', profile_url: '/boris.marenko' })).toMatchObject({ text: expect.stringMatching(/the browser acts as "Boris Marenko", and the channel posts as VIVAA/) })
    expect(setup.state.seen).toEqual({ name: 'Boris Marenko', profileUrl: 'https://facebook.com/boris.marenko' })
  })

  const snapshotOf = (elements: { ref: string; role: string; name: string }[]) => ({ url: PAGE_PROFILE, title: 'VIVAA', text: 'VIVAA', alerts: [], humanCheck: '', elements })
  const control = (over: Partial<ControlFacts> & { text: string }) => ({ found: true, label: '', links: [], popup: '', topBar: false, avatar: false, inMenu: false, card: null, ...over })

  it('records a profile the account menu shows as a name without a link, by the control that shows it, once the application opened that menu', async () => {
    const { box, page, setup } = toolbox()
    page.responses = [
      { match: 'agent-snapshot', value: snapshotOf([{ ref: 'e1', role: 'button', name: 'Your profile' }, { ref: 'e7', role: 'link', name: 'VIVAA' }]) },
      { match: 'profile-links', value: ['https://www.facebook.com/me/'] }
    ]
    const answers = new Map([
      ['e1', control({ text: '', label: 'Your profile', topBar: true, popup: 'menu', avatar: true })],
      ['e7', control({ text: 'VIVAA', inMenu: true, links: ['https://www.facebook.com/me/'] })]
    ])
    const read = page.read.bind(page)
    page.read = async <T>(script: string): Promise<T> => (script.includes('account-control') ? (answers.get(/data-ppd-ref=\\"([^"\\]+)/.exec(script)?.[1] ?? '') as T) : read<T>(script))
    await box.call('browser_snapshot', {})

    // Before the menu was opened by the application an open dialog is not known to be the account menu; /me alone names nobody.
    expect(await box.call('identity_record', { name: 'VIVAA', ref: 'e7' })).toMatchObject({ isError: true, text: expect.stringMatching(/did not open in this look/) })
    expect(await box.call('identity_record', { name: 'VIVAA', profile_url: '/me/' })).toMatchObject({ isError: true, text: expect.stringMatching(/give ref instead/) })
    expect(await box.call('identity_record', { name: 'VIVAA' })).toMatchObject({ isError: true, text: expect.stringMatching(/Give profile_url/) })
    expect(await box.call('identity_record', { name: 'VIVAA', ref: 'e99' })).toMatchObject({ isError: true, text: expect.stringMatching(/not in your last browser_snapshot/) })
    expect(setup.state.seen).toBeNull()

    expect(await box.call('account_menu_open', { ref: 'e1' })).toMatchObject({ text: expect.stringMatching(/^Pressed/) })
    await box.call('browser_snapshot', {})
    // The link of the entry leads to whoever is signed in: the control that shows the name is read instead.
    expect(await box.call('identity_record', { name: 'VIVAA', profile_url: 'https://www.facebook.com/me/', ref: 'e7', how_seen: 'the account menu' })).toMatchObject({
      text: expect.stringMatching(/this is the profile the channel posts as/)
    })
    expect(setup.state.seen).toEqual({ name: 'VIVAA', profileUrl: null, readFrom: 'account_menu' })
    expect(page.steps.map((s) => s.step)).toEqual([{ do: 'click', ref: 'e1' }])
  })

  it('never takes a link to a stranger\'s page itself for the acting profile, while the owner\'s own page may be named by its own link', async () => {
    const strangers = toolbox({ expected: null, strangersPage: PAGE })
    strangers.page.responses = [{ match: 'profile-links', value: [PAGE_PROFILE, 'https://www.facebook.com/boris.marenko'] }]
    expect(await strangers.box.call('identity_record', { name: 'VIVAA', profile_url: PAGE_PROFILE })).toMatchObject({ isError: true, text: expect.stringMatching(/that page is somebody else's/) })
    expect(strangers.setup.state.seen).toBeNull()
    expect(await strangers.box.call('identity_record', { name: 'Boris Marenko', profile_url: 'https://www.facebook.com/boris.marenko' })).toMatchObject({ text: expect.stringMatching(/^Recorded\. The check is done/) })

    const own = toolbox()
    own.page.responses = [{ match: 'profile-links', value: [PAGE_PROFILE] }]
    expect(await own.box.call('identity_record', { name: 'VIVAA', profile_url: PAGE_PROFILE })).toMatchObject({ text: expect.stringMatching(/this is the profile the channel posts as/) })
  })

  it('presses nothing for a label that was not in the last snapshot', async () => {
    const { box, page } = toolbox()
    expect(await box.call('account_menu_open', { ref: 'e3' })).toMatchObject({ isError: true, text: expect.stringMatching(/not in your last browser_snapshot/) })
    expect(await box.call('identity_switch', { ref: 'e3' })).toMatchObject({ isError: true })
    expect(page.steps).toEqual([])
  })
})

describe('the brief of a post mission', () => {
  const request = (kind: 'post' | 'reply'): PostMissionRequest => {
    const content = { kind, title: null, text: 'A caption.', link: null, destination: kind === 'post' ? PAGE : `${PAGE}/posts/1` }
    return { accountId: 'a1', accountLabel: 'VIVAA', authority: { content } as unknown as PostAuthority, hosts: FB_HOSTS, platform: 'Facebook', facts: [] }
  }

  it('is as it was when no check ran (a mission about no channel)', () => {
    const text = postMissionPrompt(request('post'), '2026-12-04')
    expect(text).toContain(`- Start by opening this address with browser_navigate: ${PAGE}`)
    expect(text).not.toContain('checked that the browser acts as')
  })

  it('says the application opened the channel and checked the account, and lets the AI start by looking, when a check ran', () => {
    const post = postMissionPrompt(request('post'), '2026-12-04', true)
    expect(post).toContain(`The application has opened this address and checked that the browser acts as the profile this channel posts as: ${PAGE}`)
    expect(post).toContain('Start with browser_snapshot.')
    expect(post).toContain('the other addresses the site gives it')
    expect(post).not.toContain('Start by opening this address')
    const reply = postMissionPrompt(request('reply'), '2026-12-04', true)
    expect(reply).toContain(`Open the thread with browser_navigate: ${PAGE}/posts/1`)
    // Everything else of the brief is the same: the rules of publishing are not touched.
    const strip = (text: string) => text.split('\n').filter((line) => !/opening this address|has opened|^\s+(Then call|Start with) browser_snapshot/.test(line))
    expect(strip(post)).toEqual(strip(postMissionPrompt(request('post'), '2026-12-04')))
  })
})

describe('the name a channel page shows', () => {
  it('is read from the title before the heading, which can be a banner of the page', () => {
    expect(nameOfPlace({ heading: 'Manage Page', title: 'Boris Marenko | Facebook' })).toBe('Boris Marenko')
    expect(nameOfPlace({ heading: 'Boris Marenko', title: '(3) Facebook' })).toBe('Boris Marenko')
    expect(nameOfPlace({ heading: '', title: 'Boris (@borisbuildsparties) • Instagram photos and videos' })).toBe('Boris')
    expect(nameOfPlace({ heading: '', title: 'Facebook' })).toBeNull()
  })
})
