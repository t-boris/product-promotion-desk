// DEC-105: the account check before a mission, run by the AI agent service on a site that behaves like Facebook (a Page reached by its number, which
// the site sends to a profile.php address; an account menu with the login's profiles; a "You're switching to …" card) and a scripted engine that uses
// the tools of the check as the AI would. What it presses, what it erases and how, when it signs in, what it keeps, and when the mission does not start.

import { describe, expect, it } from 'vitest'
import { AiError } from '../ports'
import type { ChannelAccountView } from '../../shared/channel-account'
import type { ControlFacts } from '../browser-agent/account-check'
import type { ApprovedContent, PostMissionOutcome, PostMissionRequest } from '../browser-agent/post-submit'
import { TestAuthority } from '../browser-agent/post-test-helpers'
import { translateText } from '../../shared/i18n/translate'
import type { WatchOutcome } from '../browser-agent/watch'
import { newId } from '../db/database'
import type { ConnectorContext, LoginState, PageStep, PageStepResult, SignInForm, SignInStatus } from '../ports'
import { FakeConnector } from '../testing/fake-connector'
import { FakePage } from '../testing/fakes'
import { makeReadyWorld, type World } from './test-helpers'

const PAGE = 'https://www.facebook.com/1486598477868133'
const PAGE_PROFILE = 'https://www.facebook.com/profile.php?id=61596875050054'

interface Profile {
  name: string
  url: string
}
const VIVAA: Profile = { name: 'VIVAA', url: PAGE_PROFILE }
const BORIS: Profile = { name: 'Boris Marenko', url: 'https://www.facebook.com/boris.marenko' }
const SHOP: Profile = { name: 'Natal Mystic Shop', url: 'https://www.facebook.com/natalmysticshop' }
const STRANGER: Profile = { name: 'Someone Else', url: 'https://www.facebook.com/someone.else' }

interface Control {
  ref: string
  role: string
  name: string
  href?: string
  facts?: Partial<ControlFacts>
  press?: () => void
}

/** The account's browser on a site like Facebook. One login has several profiles; the account menu lists them; a fresh sign-in acts as the first. */
class Site extends FakePage {
  signedIn = true
  captcha = false
  actingAs: Profile = VIVAA
  /** The profiles of the login signed in now: the account menu lists the others. */
  login: Profile[] = [VIVAA, BORIS]
  /** What a sign-in with the saved password signs in to; null when the site still asks after it. */
  signsInTo: Profile[] | null = [VIVAA, BORIS]
  /** Facebook asks to confirm a switch: the entry of a profile opens a "You're switching to …" card. */
  confirmFirst = false
  confirming: Profile | null = null
  menuOpen = false
  heading = 'VIVAA'
  /** What the page's title and first heading say instead of the profile's name: an admin banner such as "Manage Page". */
  banner: string | null = null
  /**
   * The site shows the acting profile as Facebook does on a Page: an avatar alone in the top bar, and in the account menu the name on an entry whose
   * link leads to whoever is signed in (/me/). No link on the page names the acting profile; the page's own heading links to the page.
   */
  linkless = false
  readonly redirects = new Map<string, string>([[PAGE, PAGE_PROFILE]])
  readonly pressed: string[] = []

  constructor(readonly home = 'https://www.facebook.com') {
    super()
  }

  controls(): Control[] {
    const list: Control[] = [
      { ref: 'e1', role: 'button', name: 'Your profile', facts: { topBar: true, popup: 'menu', avatar: true }, press: () => void (this.menuOpen = true) },
      this.linkless
        ? { ref: 'e5', role: 'link', name: this.heading, href: this.currentUrl, facts: { links: [this.currentUrl] } }
        : { ref: 'e2', role: 'link', name: this.actingAs.name, href: this.actingAs.url, facts: { topBar: true, links: [this.actingAs.url] } },
      { ref: 'e3', role: 'button', name: 'Settings & privacy', facts: { topBar: true } },
      { ref: 'e4', role: 'button', name: 'Log out', facts: { topBar: true }, press: () => void (this.signedIn = false) }
    ]
    if (this.menuOpen) {
      if (this.linkless) list.push({ ref: 'e9', role: 'link', name: this.actingAs.name, href: `${this.home}/me/`, facts: { inMenu: true, links: [`${this.home}/me/`] } })
      this.login
        .filter((profile) => profile !== this.actingAs)
        .forEach((profile, index) =>
          list.push({
            ref: `e${10 + index}`,
            role: 'menuitemradio',
            name: profile.name,
            // Where the site names profiles without links, an entry of another profile has none either.
            ...(this.linkless ? { facts: { inMenu: true } } : { href: profile.url, facts: { inMenu: true, links: [profile.url] } }),
            press: () => this.choose(profile)
          })
        )
      list.push({ ref: 'e20', role: 'menuitem', name: 'Create new profile or Page', facts: { inMenu: true } })
    }
    if (this.confirming) {
      const card = { text: `You're switching to ${this.confirming.name}. Switch Cancel`, links: [] }
      list.push(
        { ref: 'e30', role: 'button', name: 'Switch', facts: { inMenu: true, card }, press: () => this.switchTo(this.confirming as Profile) },
        { ref: 'e31', role: 'button', name: 'Cancel', facts: { inMenu: true, card }, press: () => void (this.confirming = null) }
      )
    }
    return list
  }

  private choose(profile: Profile): void {
    this.menuOpen = false
    if (this.confirmFirst) this.confirming = profile
    else this.switchTo(profile)
  }

  private switchTo(profile: Profile): void {
    this.actingAs = profile
    this.confirming = null
  }

  /** The owner switches by hand in a window of their own. */
  switchByHand(profile: Profile): void {
    this.actingAs = profile
  }

  override async goto(url: string): Promise<void> {
    this.log.push(`goto ${url}`)
    this.menuOpen = false
    this.confirming = null
    this.currentUrl = this.signedIn ? (this.redirects.get(url) ?? url) : `${this.home}/login/?next=${encodeURIComponent(url)}`
  }

  override async read<T>(script: string): Promise<T> {
    this.log.push(`read ${script.slice(0, 40)}`)
    const answer = (value: unknown): T => value as T
    if (script.includes('agent-snapshot')) {
      return answer({ url: this.currentUrl, title: this.heading, text: this.heading, alerts: [], humanCheck: '', elements: this.controls().map(({ ref, role, name, href }) => ({ ref, role, name, ...(href ? { href } : {}) })) })
    }
    if (script.includes('account-control')) {
      const ref = /data-ppd-ref=\\"([^"\\]+)/.exec(script)?.[1]
      const control = this.controls().find((c) => c.ref === ref)
      return answer(control ? { found: true, label: '', text: control.name, links: [], popup: '', topBar: false, avatar: false, inMenu: false, card: null, ...control.facts } : { found: false })
    }
    if (script.includes('profile-links')) return answer(this.controls().flatMap((c) => (c.href ? [c.href] : [])))
    if (script.includes('place-name')) return answer({ heading: this.banner ?? this.heading, title: `${this.banner ?? this.heading} | Facebook` })
    if (script.includes('session-probe')) return answer({ signedOut: !this.signedIn, signal: this.signedIn ? '' : 'a password field', textLength: 900 })
    if (script.includes('prove your humanity')) return answer({ captcha: this.captcha, blocked: false, title: 'Facebook', signal: this.captcha ? 'a visible CAPTCHA frame' : '' })
    return super.read<T>(script)
  }

  override async pageStep(step: PageStep, hosts: string[]): Promise<PageStepResult> {
    this.steps.push({ step, hosts })
    if (step.do === 'click') {
      this.pressed.push(step.ref)
      this.controls()
        .find((c) => c.ref === step.ref)
        ?.press?.()
    }
    return { status: 'done', detail: 'ok' }
  }

  override async signIn(form: SignInForm): Promise<{ status: SignInStatus }> {
    this.signIns.push(form)
    if (this.signsInTo) {
      this.signedIn = true
      this.login = [...this.signsInTo]
      this.actingAs = this.signsInTo[0] as Profile
    }
    return { status: 'submitted' }
  }
}

/** The platform's login check, as the universal connector of a browser account answers it: signed in or not, and no identity. */
class SiteConnector extends FakeConnector {
  constructor(private readonly site: Site) {
    super({ platform: 'facebook' })
  }
  override async checkLogin(_ctx: ConnectorContext): Promise<LoginState> {
    return { loggedIn: this.site.signedIn, identity: null, captcha: false }
  }
}

interface Checking {
  w: World
  site: Site
  channelId: string
}

async function ready(options: { password?: boolean; platform?: string; url?: string; target?: string; site?: Site; own?: boolean; identity?: string | null } = {}): Promise<Checking> {
  const site = options.site ?? new Site()
  const w = await makeReadyWorld({ fake: new SiteConnector(site) })
  w.t.browser.pages.set(w.account.id, site)
  w.core.db.prepare("UPDATE accounts SET status = 'ready', identity = ? WHERE id = ?").run(options.identity ?? null, w.account.id)
  if (options.password ?? true) await w.call('vault.savePassword', { accountId: w.account.id, loginName: 'vivaa.owner', password: 'secret' })
  const channelId = newId()
  w.core.db
    .prepare("INSERT INTO channels (id, product_id, account_id, platform, connector_id, target, url, mode, settings_json, capabilities_json, created_at) VALUES (?, ?, ?, ?, 'fake', ?, ?, 'approval', '{}', '[]', ?)")
    .run(channelId, w.productId, w.account.id, options.platform ?? 'facebook', options.target ?? 'VIVAA', options.url ?? PAGE, w.core.clock.now().toISOString())
  // The channel is the owner's own Page unless a test says otherwise: the owner has published on it (`ownPlace`), as on the live VIVAA Page.
  if (options.own ?? true) publishedOn(w, channelId)
  w.t.engine.on('agent.post', async () => 'Done.')
  return { w, site, channelId }
}

/** One post the owner published on the channel earlier (a confirmed standalone send), which makes it the owner's own place. */
function publishedOn(w: Checking['w'], channelId: string): void {
  const at = w.core.clock.now().toISOString()
  const [opportunity, draft, approval] = [newId(), newId(), newId()]
  const destination = w.core.repos.channel(channelId).url
  w.core.db
    .prepare("INSERT INTO opportunities (id, channel_id, product_id, kind, state, destination, created_at, updated_at) VALUES (?, ?, ?, 'standalone', 'sent', ?, ?, ?)")
    .run(opportunity, channelId, w.productId, destination, at, at)
  w.core.db.prepare("INSERT INTO drafts (id, opportunity_id, text, author, created_at) VALUES (?, ?, 'An earlier post.', 'owner', ?)").run(draft, opportunity, at)
  w.core.db
    .prepare("INSERT INTO approvals (id, draft_id, content_hash, account_id, destination, approved_by, approved_at) VALUES (?, ?, 'hash', ?, ?, 'owner', ?)")
    .run(approval, draft, w.account.id, destination, at)
  w.core.db
    .prepare("INSERT INTO send_actions (id, opportunity_id, draft_id, approval_id, content_hash, account_id, destination, state, attempted_at, authorization_basis) VALUES (?, ?, ?, ?, 'hash', ?, ?, 'confirmed', ?, 'owner')")
    .run(newId(), opportunity, draft, approval, w.account.id, destination, at)
}

type Call = (name: string, args?: Record<string, unknown>) => Promise<{ text: string; isError?: boolean }>

/** What the AI does in a look of the check: a script that uses the tools through the host the application offered, as the engine would. */
const checkAs = (x: Checking, work: (call: Call) => Promise<void>): void => {
  x.w.t.engine.on('agent.accountCheck', async () => {
    const host = x.w.t.bridge.host
    await work((name, args = {}) => host.call(name, args))
    return 'Checked.'
  })
}

/** The AI as it should work: looks, records who the browser acts as, and when that is not the channel's profile opens the account menu and switches to the entry of `wanted`. */
const honest =
  (site: Site, wanted = 'VIVAA') =>
  async (call: Call): Promise<void> => {
    await call('browser_snapshot')
    const first = await call('identity_record', { name: site.actingAs.name, profile_url: site.actingAs.url, how_seen: 'the top bar' })
    if (!first.text.startsWith('Recorded: the browser acts as')) return
    await call('account_menu_open', { ref: 'e1' })
    await call('browser_snapshot')
    const entry = site.controls().find((c) => c.role === 'menuitemradio' && c.name === wanted)
    if (!entry) return
    await call('identity_switch', { ref: entry.ref })
    await call('browser_snapshot')
    if (site.confirming) {
      await call('identity_switch', { ref: 'e30' })
      await call('browser_snapshot')
    }
    await call('identity_record', { name: site.actingAs.name, profile_url: site.actingAs.url, how_seen: 'the top bar' })
  }

/**
 * The AI on a site that names the acting profile without a link (`Site.linkless`): opens the account menu, records the name by the entry that shows it,
 * and switches to the entry of `wanted` when the application says the profile is another one.
 */
const honestByName =
  (site: Site, wanted = 'VIVAA') =>
  async (call: Call): Promise<void> => {
    const record = async () => {
      await call('account_menu_open', { ref: 'e1' })
      await call('browser_snapshot')
      return call('identity_record', { name: site.actingAs.name, ref: 'e9', how_seen: 'the account menu' })
    }
    await call('browser_snapshot')
    const first = await record()
    if (!first.text.startsWith('Recorded: the browser acts as')) return
    const entry = site.controls().find((c) => c.role === 'menuitemradio' && c.name === wanted)
    if (!entry) return
    await call('identity_switch', { ref: entry.ref })
    await call('browser_snapshot')
    await record()
  }

const CONTENT: ApprovedContent = { kind: 'post', title: null, text: 'A caption.', link: null, destination: PAGE }

function post(x: Checking, over: Partial<PostMissionRequest> = {}): Promise<PostMissionOutcome> {
  const request: PostMissionRequest = {
    accountId: x.w.account.id,
    accountLabel: x.w.account.label,
    authority: new TestAuthority(x.w.core.tickets, CONTENT, x.w.account.id),
    hosts: ['facebook.com'],
    platform: 'Facebook',
    facts: [],
    channelId: x.channelId,
    ...over
  }
  return (x.w.core.services.postMissions as NonNullable<typeof x.w.core.services.postMissions>).run(request)
}

const labels = (x: Checking): string[] => x.w.t.engine.calls.map((call) => call.label)
const count = (x: Checking, label: string): number => labels(x).filter((l) => l === label).length
const view = (x: Checking): Promise<ChannelAccountView> => x.w.call('channels.accountCheck', { channelId: x.channelId })
const run = (x: Checking) => x.w.call('agent.state', { accountId: x.w.account.id })
const identity = (x: Checking): unknown => (x.w.core.db.prepare('SELECT identity FROM accounts WHERE id = ?').get(x.w.account.id) as { identity: unknown }).identity
const minutes = (n: number): number => n * 60 * 1000

describe('the account check when the browser is already right', () => {
  it('opens the channel, learns where Facebook sends the Page, presses nothing, keeps the result, and then lets the mission open that place', async () => {
    const x = await ready()
    checkAs(x, honest(x.site))
    let navigated: { text: string; isError?: boolean } | null = null
    x.w.t.engine.on('agent.post', async () => {
      navigated = await x.w.t.bridge.host.call('browser_navigate', { url: PAGE_PROFILE })
      return 'Done.'
    })

    const outcome = await post(x)

    expect(outcome.accountCheck).toBeUndefined()
    expect(labels(x)).toEqual(['agent.accountCheck', 'agent.post'])
    expect(x.site.log[0]).toBe(`goto ${PAGE}`)
    expect(x.site.pressed).toEqual([])
    expect(navigated).not.toBeNull()
    expect((navigated as unknown as { isError?: boolean }).isError).toBeFalsy()
    expect(x.w.t.engine.calls.at(-1)?.prompt).toContain('The application has opened this address and checked that the browser acts as the profile this channel posts as')
    expect(await view(x)).toMatchObject({
      places: [{ address: 'https://facebook.com/profile.php?id=61596875050054', how: 'redirect' }],
      postsAs: { label: 'VIVAA', how: 'target' },
      canReject: false,
      lastCheck: { passed: true, result: 'The browser acts as "VIVAA", the profile this channel posts as.', seenName: 'VIVAA' }
    })
    expect((await run(x))?.lines).toEqual(expect.arrayContaining(['Opening the channel to check the account', 'Reading who the browser acts as', 'Recorded who the browser acts as (the top bar)']))
    // Who the channel posts as is the channel's: the account's identity, which approvals are bound to, is not written.
    expect(identity(x)).toBeNull()
  })

  it('names the channel after the profile a passing check saw, not after a banner the page shows ("Manage Page")', async () => {
    const x = await ready()
    x.site.banner = 'Manage Page'
    checkAs(x, honest(x.site))
    x.w.t.engine.on('agent.post', async () => 'Done.')
    await post(x)
    expect((await view(x)).postsAs).toMatchObject({ label: 'VIVAA', how: 'target' })
  })

  it('refuses the place Facebook sends the Page to in a mission about no channel: nothing was learned for it', async () => {
    const x = await ready()
    let navigated: { text: string; isError?: boolean } | null = null
    x.w.t.engine.on('agent.post', async () => {
      navigated = await x.w.t.bridge.host.call('browser_navigate', { url: PAGE_PROFILE })
      return 'Done.'
    })
    await post(x, { channelId: undefined })
    expect(labels(x)).toEqual(['agent.post'])
    expect((navigated as unknown as { isError?: boolean }).isError).toBe(true)
  })

  it('never learns a sign-in page as a place, and never a page the AI opened', async () => {
    const x = await ready()
    x.site.redirects.set(PAGE, 'https://www.facebook.com/login/?next=x')
    checkAs(x, honest(x.site))
    await post(x)
    expect((await view(x)).places).toEqual([])
    // The AI's own navigation in the mission after the check is not a redirect of the channel's address.
    x.site.redirects.delete(PAGE)
    x.w.t.engine.on('agent.post', async () => {
      await x.w.t.bridge.host.call('browser_navigate', { url: 'https://www.facebook.com/1486598477868133/about' })
      return 'Done.'
    })
    x.w.t.clock.advance(minutes(31))
    await post(x)
    expect((await view(x)).places).toEqual([])
  })

  it('stops for a human check before any look, and says so', async () => {
    const x = await ready()
    x.site.captcha = true
    checkAs(x, honest(x.site))
    const outcome = await post(x)
    expect(outcome.accountCheck).toEqual({ message: 'CAPTCHA required: the site asks for a human check before the account can be checked.', auth: 'captcha' })
    expect(labels(x)).toEqual([])
  })
})

describe('a signed-out account', () => {
  it('is signed in once with the saved password, and the hourly rule of the automatic sign-in holds', async () => {
    const x = await ready()
    x.site.signedIn = false
    checkAs(x, honest(x.site))

    expect((await post(x)).accountCheck).toBeUndefined()
    expect(x.site.signIns).toHaveLength(1)
    expect((await run(x))?.lines).toContain('Signing in with the saved password')

    x.site.signedIn = false
    x.w.t.clock.advance(minutes(10))
    const again = await post(x)
    expect(again.accountCheck).toEqual({
      message: 'Sign-in required: the account is signed out on the site. The saved password was not tried: it was tried less than an hour ago, and it is tried at most once an hour.',
      auth: 'login'
    })
    expect(x.site.signIns).toHaveLength(1)
    expect(count(x, 'agent.post')).toBe(1)

    x.w.t.clock.advance(minutes(61))
    expect((await post(x)).accountCheck).toBeUndefined()
    expect(x.site.signIns).toHaveLength(2)
    expect(identity(x)).toBeNull()
  })

  it('stops with the sign-in words when the saved password does not sign it in', async () => {
    const x = await ready()
    x.site.signedIn = false
    x.site.signsInTo = null
    checkAs(x, honest(x.site))
    const outcome = await post(x)
    expect(outcome.accountCheck).toMatchObject({ message: expect.stringMatching(/^Sign-in required: the account is signed out on the site\./), auth: 'login' })
    expect(labels(x)).toEqual([])
  })
})

describe('a wrong profile of the right login', () => {
  it('is switched by one press on the entry that names the Page, after one press on the account menu', async () => {
    const x = await ready()
    x.site.actingAs = BORIS
    x.site.login = [BORIS, SHOP, VIVAA]
    checkAs(x, honest(x.site))

    const outcome = await post(x)

    expect(outcome.accountCheck).toBeUndefined()
    expect(x.site.pressed).toEqual(['e1', 'e11'])
    expect(x.site.actingAs).toBe(VIVAA)
    expect(labels(x)).toEqual(['agent.accountCheck', 'agent.post'])
    expect(x.w.t.browser.clearedSites).toEqual([])
    expect((await run(x))?.lines).toEqual(expect.arrayContaining(['Pressed the account menu', 'Pressed the switch to the profile this channel posts as']))
    expect(identity(x)).toBeNull()
  })

  it('confirms the switch once in the card that names the Page ("You\'re switching to VIVAA")', async () => {
    const x = await ready()
    x.site.actingAs = BORIS
    x.site.confirmFirst = true
    checkAs(x, honest(x.site))
    expect((await post(x)).accountCheck).toBeUndefined()
    expect(x.site.pressed).toEqual(['e1', 'e10', 'e30'])
    expect((await run(x))?.lines).toContain('Confirmed the switch to the profile this channel posts as')
  })

  it('refuses a switch control that names another identity: nothing more is pressed, and the mission does not start', async () => {
    const x = await ready({ password: false })
    x.site.actingAs = BORIS
    x.site.login = [BORIS, SHOP]
    let refused: { text: string; isError?: boolean } | null = null
    checkAs(x, async (call) => {
      await honest(x.site, 'nobody')(call)
      refused = await call('identity_switch', { ref: 'e10' }) // "Natal Mystic Shop"
    })

    const outcome = await post(x)

    expect(refused).toMatchObject({ isError: true, text: expect.stringMatching(/Neither this control nor the card it is in names VIVAA/) })
    expect(x.site.pressed).toEqual(['e1'])
    expect(outcome.accountCheck).toEqual({
      message: `The browser is acting as "Boris Marenko", and this channel posts as "VIVAA". The application could not switch: signing in again needs the saved password, and no password is saved for ${x.w.account.label}.`
    })
    expect(labels(x)).toEqual(['agent.accountCheck'])
    expect(x.w.t.browser.clearedSites).toEqual([])
    expect(await run(x)).toMatchObject({ status: 'needs_owner', summary: outcome.accountCheck?.message })
    expect((await view(x)).lastCheck).toMatchObject({ passed: false, result: outcome.accountCheck?.message, seenName: 'Boris Marenko' })
  })

  it('never presses a sign-out, a setting or "Create" as the account menu', async () => {
    const x = await ready()
    const answers: { text: string; isError?: boolean }[] = []
    checkAs(x, async (call) => {
      await call('browser_snapshot')
      answers.push(await call('account_menu_open', { ref: 'e4' }))
      answers.push(await call('account_menu_open', { ref: 'e3' }))
      await call('account_menu_open', { ref: 'e1' })
      await call('browser_snapshot')
      answers.push(await call('account_menu_open', { ref: 'e20' }))
      await call('identity_record', { name: 'VIVAA', profile_url: PAGE_PROFILE })
    })
    expect((await post(x)).accountCheck).toBeUndefined()
    for (const answer of answers) expect(answer).toMatchObject({ isError: true, text: expect.stringMatching(/never presses it/) })
    expect(x.site.pressed).toEqual(['e1'])
    expect(x.site.signedIn).toBe(true)
  })
})

describe('a wrong login', () => {
  it('erases the site\'s data in the account\'s browser by a call, never by "Log out", signs in with the saved password and looks again', async () => {
    const x = await ready()
    x.site.actingAs = STRANGER
    x.site.login = [STRANGER]
    x.site.signsInTo = [VIVAA, BORIS]
    x.w.t.browser.onClearSite = () => {
      x.site.signedIn = false
      x.site.login = []
    }
    checkAs(x, honest(x.site))

    const outcome = await post(x)

    expect(outcome.accountCheck).toBeUndefined()
    expect(x.w.t.browser.clearedSites).toEqual([{ accountId: x.w.account.id, hosts: ['facebook.com'] }])
    expect(x.site.pressed).not.toContain('e4')
    expect(x.site.pressed).toEqual(['e1'])
    expect(x.site.signIns).toHaveLength(1)
    expect(labels(x)).toEqual(['agent.accountCheck', 'agent.accountCheck', 'agent.post'])
    expect((await run(x))?.lines).toEqual(expect.arrayContaining(['Erasing this site’s data in the account’s browser', 'Signing in with the saved password']))
    expect(x.w.core.log.list(50).some((e) => /no control of its account menu names "VIVAA": the site's data is erased/.test(e.message))).toBe(true)
  })

  it('erases nothing when the AI did not look in the account menu: it may only have read the page wrong', async () => {
    const x = await ready()
    x.site.actingAs = STRANGER
    checkAs(x, async (call) => {
      await call('browser_snapshot')
      await call('identity_record', { name: STRANGER.name, profile_url: STRANGER.url })
    })
    const outcome = await post(x)
    expect(outcome.accountCheck?.message).toBe('The browser is acting as "Someone Else", and this channel posts as "VIVAA". The application could not switch: the AI did not open the account menu, so nothing was switched.')
    expect(x.w.t.browser.clearedSites).toEqual([])
    expect(x.site.signIns).toEqual([])
  })

  it('still wrong after signing in again: the mission does not start, and the owner is told why in plain words', async () => {
    const x = await ready()
    x.site.actingAs = STRANGER
    x.site.login = [STRANGER]
    x.site.signsInTo = [STRANGER]
    checkAs(x, honest(x.site))

    const outcome = await post(x)

    const message =
      "The browser is acting as \"Someone Else\", and this channel posts as \"VIVAA\". The application could not switch: it signed this site out of the account's browser and in again with the saved password, and the browser still acts as the other one."
    expect(outcome.accountCheck).toEqual({ message })
    expect(outcome.committed).toBe(false)
    expect(count(x, 'agent.post')).toBe(0)
    expect(x.w.t.browser.clearedSites).toHaveLength(1)
    expect(await run(x)).toMatchObject({ status: 'needs_owner', summary: message })
    expect((await view(x)).lastCheck).toMatchObject({ passed: false, result: message })
    expect(x.w.core.log.list(50).some((e) => e.message === `Account check of VIVAA (${x.w.account.label}): stopped. ${message}`)).toBe(true)
  })
})

describe('a check that passed', () => {
  it('is trusted for half an hour (the channel is still opened), and not after the owner used a sign-in page of the account', async () => {
    const x = await ready()
    checkAs(x, honest(x.site))
    await post(x)
    expect(count(x, 'agent.accountCheck')).toBe(1)

    x.w.t.clock.advance(minutes(10))
    await post(x)
    expect(count(x, 'agent.accountCheck')).toBe(1)
    expect(x.site.log.filter((line) => line === `goto ${PAGE}`)).toHaveLength(2)
    expect(x.w.core.log.list(50).some((e) => /passed less than half an hour ago/.test(e.message))).toBe(true)

    x.w.t.browser.ownerNavigated(x.w.account, 'https://www.facebook.com/login/')
    await post(x)
    expect(count(x, 'agent.accountCheck')).toBe(2)

    x.w.t.clock.advance(minutes(31))
    await post(x)
    expect(count(x, 'agent.accountCheck')).toBe(3)
  })

  it('is not trusted when the page asks to sign in again', async () => {
    const x = await ready()
    checkAs(x, honest(x.site))
    await post(x)
    x.site.signedIn = false
    x.w.t.clock.advance(minutes(61))
    expect((await post(x)).accountCheck).toBeUndefined()
    expect(x.site.signIns).toHaveLength(1)
    expect(count(x, 'agent.accountCheck')).toBe(2)
  })
})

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

describe('looks at the owner\'s own place', () => {
  const watch = (x: Checking, checkAccount: boolean): Promise<WatchOutcome> =>
    (x.w.core.services.watchMissions as NonNullable<typeof x.w.core.services.watchMissions>).watch({
      accountId: x.w.account.id,
      channelId: x.channelId,
      hosts: ['facebook.com'],
      checkAccount,
      brief: {
        platform: 'Facebook',
        languages: ['en'],
        channelTarget: 'VIVAA',
        channelUrl: PAGE,
        accountLabel: 'Main',
        accountIdentity: null,
        product: { name: 'Natal Mystic', websiteUrl: null, description: null },
        goals: [],
        topics: [],
        queries: [],
        places: [{ label: 'The channel', url: PAGE }],
        firstLook: false,
        lookBackDays: 30,
        since: '2026-11-01T00:00:00.000Z',
        known: [],
        maxPosts: 10,
        maxCalls: 20
      },
      record: () => ({ stored: 0, known: 0 })
    })

  it('are checked first when the flow says the look is of the owner\'s own place, and a stop is the owner\'s to see', async () => {
    const x = await ready()
    x.w.t.engine.on('agent.watch', async () => 'Looked.')
    checkAs(x, honest(x.site))
    await watch(x, false)
    expect(labels(x)).toEqual(['agent.watch'])
    await watch(x, true)
    expect(labels(x)).toEqual(['agent.watch', 'agent.accountCheck', 'agent.watch'])

    x.site.actingAs = STRANGER
    x.w.t.clock.advance(minutes(31))
    checkAs(x, async (call) => {
      await call('browser_snapshot')
      await call('identity_record', { name: STRANGER.name, profile_url: STRANGER.url })
    })
    const stopped = await watch(x, true)
    expect(stopped.account?.message).toMatch(/^The browser is acting as "Someone Else", and this channel posts as "VIVAA"/)
    expect(stopped.reported).toMatchObject({ status: 'needs_owner' })
    expect(count(x, 'agent.watch')).toBe(2)
  })
})

describe('"Check the account now" (the check alone, on the owner\'s press)', () => {
  const checkNow = (x: Checking): Promise<ChannelAccountView> => x.w.call('channels.runAccountCheck', { channelId: x.channelId })
  const activity = (x: Checking) => x.w.core.aiActivity.list().filter((task) => task.title === 'Checking the account in the browser')

  it('runs the step in a window of its own, starts no mission, publishes nothing and answers with the channel\'s rows', async () => {
    const x = await ready()
    const titles: (string | undefined)[] = []
    x.site.onReveal = (_focus, title) => void titles.push(title)
    x.site.actingAs = BORIS
    checkAs(x, honest(x.site))

    const shown = await checkNow(x)

    expect(labels(x)).toEqual(['agent.accountCheck'])
    expect(titles).toEqual(['the AI is checking the account of VIVAA'])
    // The check switched the profile, and it is left that way: nothing is put back, and the window it worked in is closed, as a mission's is.
    expect(x.site.actingAs).toBe(VIVAA)
    expect(x.site.disposed).toBeGreaterThan(0)
    expect(shown).toMatchObject({ cannotCheck: null, lastCheck: { passed: true, result: 'The browser acts as "VIVAA", the profile this channel posts as.' } })
    expect(await run(x)).toMatchObject({ kind: 'check', channelId: x.channelId, status: 'done', summary: 'The browser acts as "VIVAA", the profile this channel posts as.' })
    expect(activity(x)).toHaveLength(1)
    // Only the owner's earlier post that makes the Page the owner's own: the check sent nothing.
    expect(x.w.core.db.prepare("SELECT COUNT(*) AS n FROM send_actions WHERE draft_id NOT IN (SELECT id FROM drafts WHERE text = 'An earlier post.')").get()).toEqual({ n: 0 })
  })

  it('does not take a pass of the last half hour on trust: the owner asked for a check now', async () => {
    const x = await ready()
    checkAs(x, honest(x.site))
    await post(x)
    expect(labels(x)).toEqual(['agent.accountCheck', 'agent.post'])

    x.w.t.clock.advance(minutes(5))
    x.site.actingAs = STRANGER
    checkAs(x, async (call) => {
      await call('browser_snapshot')
      await call('identity_record', { name: STRANGER.name, profile_url: STRANGER.url })
    })
    const shown = await checkNow(x)

    expect(labels(x)).toEqual(['agent.accountCheck', 'agent.post', 'agent.accountCheck'])
    expect(shown.lastCheck).toMatchObject({ passed: false, seenName: 'Someone Else' })
    expect(await run(x)).toMatchObject({ kind: 'check', status: 'needs_owner' })
    // The pass of five minutes ago is forgotten with the failed check: the next post is checked again, and it is not sent as the wrong profile.
    expect((await post(x)).accountCheck?.message).toMatch(/^The browser is acting as "Someone Else"/)
    expect(count(x, 'agent.post')).toBe(1)
  })

  it('is refused in a plain sentence for an account connected through its key, and nothing is opened', async () => {
    const x = await ready()
    x.w.core.db.prepare("UPDATE accounts SET access = 'api' WHERE id = ?").run(x.w.account.id)
    const refusal = `${x.w.account.label} is connected through its key, not through a browser, so there is no browser to check.`

    expect((await view(x)).cannotCheck).toBe(refusal)
    await expect(checkNow(x)).rejects.toThrow(refusal)
    expect(labels(x)).toEqual([])
    expect(x.site.log).toEqual([])
    expect(await run(x)).toBeNull()
  })

  it('is stopped from the AI activity panel: the run says so, the press is answered in words, and the last check is kept as it was', async () => {
    const x = await ready()
    x.w.t.engine.on('agent.accountCheck', async () => {
      const [task] = activity(x)
      x.w.core.aiActivity.stop(task?.id as string)
      // The engine process ends when its run is stopped; the fake says what a real one says.
      throw new AiError('cancelled', 'cancelled')
    })

    await expect(checkNow(x)).rejects.toThrow("You stopped the account check. Nothing more was done in the account's browser.")

    expect(await run(x)).toMatchObject({ kind: 'check', status: 'stopped' })
    expect(activity(x)[0]?.status).toBe('stopped')
    expect((await view(x)).lastCheck).toBeNull()
    expect(labels(x)).toEqual(['agent.accountCheck'])
  })

  it('cannot be started as a mission of the owner\'s: only the channel\'s button starts it', async () => {
    const x = await ready()
    await expect(x.w.call('agent.start', { accountId: x.w.account.id, kind: 'check' as never })).rejects.toThrow('This kind of task is not known.')
  })
})
