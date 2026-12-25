// Shared set-up for the tests of the account check run by the AI agent service: a site that behaves like Facebook, the AI that works on it,
// and short ways to run the check and read what it left. Not imported by production code.

import type { ChannelAccountView } from '../../shared/channel-account'
import type { ControlFacts } from '../browser-agent/account-check'
import type { ApprovedContent, PostMissionOutcome, PostMissionRequest } from '../browser-agent/post-submit'
import { TestAuthority } from '../browser-agent/post-test-helpers'
import { newId } from '../db/database'
import type { ConnectorContext, LoginState, PageStep, PageStepResult, SignInForm, SignInStatus } from '../ports'
import { FakeConnector } from '../testing/fake-connector'
import { FakePage } from '../testing/fakes'
import { makeReadyWorld, type World } from './test-helpers'

export const PAGE = 'https://www.facebook.com/1486598477868133'
export const PAGE_PROFILE = 'https://www.facebook.com/profile.php?id=61596875050054'

export interface Profile {
  name: string
  url: string
}
export const VIVAA: Profile = { name: 'VIVAA', url: PAGE_PROFILE }
export const BORIS: Profile = { name: 'Boris Marenko', url: 'https://www.facebook.com/boris.marenko' }
export const SHOP: Profile = { name: 'Natal Mystic Shop', url: 'https://www.facebook.com/natalmysticshop' }
export const STRANGER: Profile = { name: 'Someone Else', url: 'https://www.facebook.com/someone.else' }

export interface Control {
  ref: string
  role: string
  name: string
  href?: string
  facts?: Partial<ControlFacts>
  press?: () => void
}

/** The account's browser on a site like Facebook. One login has several profiles; the account menu lists them; a fresh sign-in acts as the first. */
export class Site extends FakePage {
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
    return [...this.topBar(), ...(this.menuOpen ? this.accountMenu() : []), ...(this.confirming ? this.switchCard(this.confirming) : [])]
  }

  private topBar(): Control[] {
    return [
      { ref: 'e1', role: 'button', name: 'Your profile', facts: { topBar: true, popup: 'menu', avatar: true }, press: () => void (this.menuOpen = true) },
      this.linkless
        ? { ref: 'e5', role: 'link', name: this.heading, href: this.currentUrl, facts: { links: [this.currentUrl] } }
        : { ref: 'e2', role: 'link', name: this.actingAs.name, href: this.actingAs.url, facts: { topBar: true, links: [this.actingAs.url] } },
      { ref: 'e3', role: 'button', name: 'Settings & privacy', facts: { topBar: true } },
      { ref: 'e4', role: 'button', name: 'Log out', facts: { topBar: true }, press: () => void (this.signedIn = false) }
    ]
  }

  /** The open account menu: the other profiles of the login, and on a linkless site the acting one by its name. */
  private accountMenu(): Control[] {
    const me = `${this.home}/me/`
    const acting: Control = { ref: 'e9', role: 'link', name: this.actingAs.name, href: me, facts: { inMenu: true, links: [me] } }
    const others = this.login.filter((profile) => profile !== this.actingAs).map((profile, index) => this.menuEntry(profile, index))
    return [...(this.linkless ? [acting] : []), ...others, { ref: 'e20', role: 'menuitem', name: 'Create new profile or Page', facts: { inMenu: true } }]
  }

  private menuEntry(profile: Profile, index: number): Control {
    const entry: Control = { ref: `e${10 + index}`, role: 'menuitemradio', name: profile.name, facts: { inMenu: true }, press: () => this.choose(profile) }
    // Where the site names profiles without links, an entry of another profile has none either.
    return this.linkless ? entry : { ...entry, href: profile.url, facts: { inMenu: true, links: [profile.url] } }
  }

  private switchCard(profile: Profile): Control[] {
    const facts = { inMenu: true, card: { text: `You're switching to ${profile.name}. Switch Cancel`, links: [] } }
    return [
      { ref: 'e30', role: 'button', name: 'Switch', facts, press: () => this.switchTo(profile) },
      { ref: 'e31', role: 'button', name: 'Cancel', facts, press: () => void (this.confirming = null) }
    ]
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

  /** What the site answers to each script of the application, by the mark the script carries. */
  private readonly answers: [mark: string, answer: (script: string) => unknown][] = [
    ['agent-snapshot', () => this.snapshot()],
    ['account-control', (script) => this.controlFacts(script)],
    ['profile-links', () => this.controls().flatMap((c) => (c.href ? [c.href] : []))],
    ['place-name', () => ({ heading: this.banner ?? this.heading, title: `${this.banner ?? this.heading} | Facebook` })],
    ['session-probe', () => ({ signedOut: !this.signedIn, signal: this.signedIn ? '' : 'a password field', textLength: 900 })],
    ['prove your humanity', () => ({ captcha: this.captcha, blocked: false, title: 'Facebook', signal: this.captcha ? 'a visible CAPTCHA frame' : '' })]
  ]

  private snapshot(): unknown {
    const elements = this.controls().map(({ ref, role, name, href }) => ({ ref, role, name, ...(href ? { href } : {}) }))
    return { url: this.currentUrl, title: this.heading, text: this.heading, alerts: [], humanCheck: '', elements }
  }

  private controlFacts(script: string): unknown {
    const ref = /data-ppd-ref=\\"([^"\\]+)/.exec(script)?.[1]
    const control = this.controls().find((c) => c.ref === ref)
    if (!control) return { found: false }
    return { found: true, label: '', text: control.name, links: [], popup: '', topBar: false, avatar: false, inMenu: false, card: null, ...control.facts }
  }

  override async read<T>(script: string): Promise<T> {
    this.log.push(`read ${script.slice(0, 40)}`)
    const known = this.answers.find(([mark]) => script.includes(mark))
    return known ? (known[1](script) as T) : super.read<T>(script)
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
export class SiteConnector extends FakeConnector {
  constructor(private readonly site: Site) {
    super({ platform: 'facebook' })
  }
  override async checkLogin(_ctx: ConnectorContext): Promise<LoginState> {
    return { loggedIn: this.site.signedIn, identity: null, captcha: false }
  }
}

export interface Checking {
  w: World
  site: Site
  channelId: string
}

export async function ready(options: { password?: boolean; platform?: string; url?: string; target?: string; site?: Site; own?: boolean; identity?: string | null } = {}): Promise<Checking> {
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
export function publishedOn(w: Checking['w'], channelId: string): void {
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

export type Call = (name: string, args?: Record<string, unknown>) => Promise<{ text: string; isError?: boolean }>

/** What the AI does in a look of the check: a script that uses the tools through the host the application offered, as the engine would. */
export const checkAs = (x: Checking, work: (call: Call) => Promise<void>): void => {
  x.w.t.engine.on('agent.accountCheck', async () => {
    const host = x.w.t.bridge.host
    await work((name, args = {}) => host.call(name, args))
    return 'Checked.'
  })
}

/** The AI as it should work: looks, records who the browser acts as, and when that is not the channel's profile opens the account menu and switches to the entry of `wanted`. */
export const honest =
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
export const honestByName =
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

export const CONTENT: ApprovedContent = { kind: 'post', title: null, text: 'A caption.', link: null, destination: PAGE }

export function post(x: Checking, over: Partial<PostMissionRequest> = {}): Promise<PostMissionOutcome> {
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

export const labels = (x: Checking): string[] => x.w.t.engine.calls.map((call) => call.label)
export const count = (x: Checking, label: string): number => labels(x).filter((l) => l === label).length
export const view = (x: Checking): Promise<ChannelAccountView> => x.w.call('channels.accountCheck', { channelId: x.channelId })
export const run = (x: Checking) => x.w.call('agent.state', { accountId: x.w.account.id })
export const identity = (x: Checking): unknown => (x.w.core.db.prepare('SELECT identity FROM accounts WHERE id = ?').get(x.w.account.id) as { identity: unknown }).identity
export const minutes = (n: number): number => n * 60 * 1000
