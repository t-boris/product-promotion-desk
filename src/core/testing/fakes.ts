// Test doubles shared by all module tests. Not imported by production code.

import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Account, EngineId, EngineModel, EngineStatus, PageReport, VaultUnavailable } from '../../shared/types'
import { ControlledSession, type RawPage } from '../browser-session'
import { isSessionAddress, type AddressUse } from '../session-address'
import { Core, type CoreDeps } from '../core'
import type { AgentBridge, McpLaunch, McpToolHost } from '../mcp/protocol'
import {
  AiError,
  type AiEngine,
  type AiRunOptions,
  type AiTask,
  type BrowserPage,
  type BrowserService,
  type Clock,
  type Connector,
  type OwnerPage,
  type SecretClipboard,
  SecretOpenError,
  type SecretStore,
  type PageStep,
  type PageStepResult,
  type SignInForm,
  type SignInStatus,
  type VisitFrame,
  type VisitPage
} from '../ports'

/**
 * A vault in memory, for tests. `encryptable = false` plays a keychain that cannot be used (`cause` says why); `unreadable` lists keys whose
 * value cannot be opened although the keychain answers. `touches` counts every call that would ask the real keychain (`available`, `get`,
 * `set`): a test that says "this does not touch the keychain" asserts it did not move. Like the real vault, `blocked` only changes when
 * something asks.
 */
export class MemorySecretStore implements SecretStore {
  readonly values = new Map<string, string>()
  readonly unreadable = new Set<string>()
  encryptable = true
  cause: VaultUnavailable = 'refused'
  touches = 0
  /** What the last question found, as the real vault remembers it: null until something asks, and null again after a yes. */
  private block: VaultUnavailable | null = null
  private ask(): void {
    this.touches++
    this.block = this.encryptable ? null : this.cause
  }
  async available(): Promise<boolean> {
    this.ask()
    return this.encryptable
  }
  blocked(): VaultUnavailable | null {
    return this.block
  }
  has(key: string): boolean {
    return this.values.has(key)
  }
  async get(key: string): Promise<string | null> {
    // Like the real vault: no value, no question to the keychain.
    if (!this.values.has(key)) return null
    this.ask()
    if (!this.encryptable) throw new SecretOpenError(this.cause)
    if (this.unreadable.has(key)) throw new SecretOpenError(null)
    return this.values.get(key) ?? null
  }
  async set(key: string, value: string): Promise<void> {
    this.ask()
    if (!this.encryptable) throw new Error('The password vault is not available on this system.')
    this.values.set(key, value)
  }
  delete(key: string): void {
    this.values.delete(key)
  }
  keys(): string[] {
    return [...this.values.keys()]
  }
  fingerprint(include: (key: string) => boolean): string {
    const chosen = [...this.values.entries()].filter(([key]) => include(key)).sort(([a], [b]) => a.localeCompare(b))
    return JSON.stringify(chosen)
  }
}

export class FakeClipboard implements SecretClipboard {
  readonly copies: { text: string; clearAfterMs: number }[] = []
  copy(text: string, clearAfterMs: number): void {
    this.copies.push({ text, clearAfterMs })
  }
}

export class FakeClock implements Clock {
  constructor(private current: Date = new Date('2026-11-08T12:00:00.000Z')) {}
  now(): Date {
    return new Date(this.current)
  }
  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms)
  }
  set(iso: string): void {
    this.current = new Date(iso)
  }
}

type Script = string | ((task: AiTask) => string | Promise<string>)

/** AI engine whose answers are scripted by task label. Unscripted labels fail like a crashed engine process. */
export class FakeEngine implements AiEngine {
  readonly calls: AiTask[] = []
  readonly scripts = new Map<string, Script>()
  installed = true
  /** Tests flip this to prove that automatic replies are refused for engines that are not tool-free. */
  toolFree = true
  /** Tests flip this to prove that an agent mission is refused for an engine that cannot run one. */
  supportsAgent = true
  /** Tests flip this to prove that a mission runs an engine that cannot be held to the application's tools without asking it to be (it is quiet, not confined). */
  confinesAgent = true
  /** Tests flip this to prove that a picture is refused for an engine that cannot make one. */
  makesImages = true

  constructor(
    readonly id: EngineId = 'claude',
    readonly label = 'Fake engine'
  ) {}

  on(label: string, script: Script): this {
    this.scripts.set(label, script)
    return this
  }

  /** The models this engine offers, in the order it lists them; tests set it, or make `listing` throw. */
  modelList: EngineModel[] = [
    { id: 'opus', label: 'Opus', description: 'For complex work' },
    { id: 'sonnet', label: 'Sonnet', description: 'Most efficient' }
  ]
  listed = 0
  async models(): Promise<EngineModel[]> {
    this.listed += 1
    if (!this.installed) throw new AiError('unavailable', 'not installed')
    return this.modelList
  }

  async check(): Promise<EngineStatus> {
    return {
      id: this.id,
      label: this.label,
      installed: this.installed,
      version: '0.0-test',
      path: '/fake/bin',
      ready: this.installed,
      detail: this.installed ? 'ok' : 'not installed',
      checkedAt: new Date().toISOString()
    }
  }

  async run(task: AiTask, options?: AiRunOptions): Promise<string> {
    this.calls.push(task)
    if (options?.signal?.aborted) throw new AiError('cancelled', 'cancelled')
    if (!this.installed) throw new AiError('unavailable', 'not installed')
    const script = this.scripts.get(task.label)
    if (script === undefined) throw new AiError('failed', `No scripted answer for ${task.label}`)
    options?.onProgress?.(`running ${task.label}`)
    return typeof script === 'function' ? script(task) : script
  }
}

/** Stands in for the main process's socket: remembers the tool host of each run and says it was closed; tests call the tools through `host`. */
export class FakeAgentBridge implements AgentBridge {
  readonly opened: McpToolHost[] = []
  closed = 0
  get host(): McpToolHost {
    const host = this.opened.at(-1)
    if (!host) throw new Error('no run has opened its tools yet')
    return host
  }
  async open(host: McpToolHost): Promise<{ launch: McpLaunch; close: () => void }> {
    this.opened.push(host)
    return { launch: { command: '/fake/ppd', args: ['/fake/shim.js'], env: { PPD_MCP_TOKEN: 'fake-token' } }, close: () => void (this.closed += 1) }
  }
}

/** A raw page that records every operation; `responses` maps a read() script substring to its result. */
export class FakePage implements RawPage {
  readonly log: string[] = []
  responses: { match: string; value: unknown }[] = []
  selectors = new Set<string>()
  currentUrl = 'about:blank'
  /** Told when a window of the page is shown to the owner. */
  onReveal: ((focus: boolean, title?: string) => void) | null = null
  /** How many times the page was closed: a mission's page is closed when it ends. */
  disposed = 0

  reveal(focus: boolean, title?: string): void {
    this.onReveal?.(focus, title)
  }
  dispose(): void {
    this.disposed += 1
  }

  async goto(url: string): Promise<void> {
    this.log.push(`goto ${url}`)
    this.currentUrl = url
  }
  async url(): Promise<string> {
    return this.currentUrl
  }
  async read<T>(script: string): Promise<T> {
    this.log.push(`read ${script.slice(0, 40)}`)
    const hit = this.responses.find((r) => script.includes(r.match))
    return hit?.value as T
  }
  async waitForSelector(selector: string): Promise<boolean> {
    this.log.push(`wait ${selector}`)
    return this.selectors.has(selector)
  }
  async fill(selector: string, text: string): Promise<void> {
    this.log.push(`fill ${selector} ${text}`)
  }
  async click(selector: string): Promise<void> {
    this.log.push(`click ${selector}`)
  }
  async uploadFile(selector: string, path: string): Promise<void> {
    this.log.push(`upload ${selector} ${path}`)
  }
  /** Page steps carried out on this page (tests read them) and what each one answers; the last answer repeats. */
  readonly steps: { step: PageStep; hosts: string[] }[] = []
  stepAnswers: PageStepResult[] = [{ status: 'done', detail: 'ok' }]
  async pageStep(step: PageStep, hosts: string[]): Promise<PageStepResult> {
    this.log.push(`pageStep ${step.do} ${'ref' in step ? step.ref : 'key' in step ? step.key : `${step.direction} ${step.amount}`}`)
    this.steps.push({ step, hosts })
    return this.stepAnswers.length > 1 ? (this.stepAnswers.shift() as PageStepResult) : (this.stepAnswers[0] ?? { status: 'done', detail: 'ok' })
  }
  /** What the sign-in step received (the password is deliberately kept out of `log`), and the statuses it answers with, in order. */
  readonly signIns: SignInForm[] = []
  signInAnswers: SignInStatus[] = ['submitted']
  async signIn(form: SignInForm): Promise<{ status: SignInStatus }> {
    this.log.push(`signIn ${form.username} on ${form.hosts.join(',')}`)
    this.signIns.push(form)
    return { status: this.signInAnswers.length > 1 ? (this.signInAnswers.shift() as SignInStatus) : (this.signInAnswers[0] ?? 'submitted') }
  }
}

export class FakeBrowserService implements BrowserService {
  readonly pages = new Map<string, FakePage>()
  readonly sessions = new Map<string, ControlledSession>()
  readonly opened: { accountId: string; url?: string }[] = []
  readonly plainOpened: { accountId: string; url: string }[] = []
  /** Accounts whose browser was shown to the owner while the AI worked in it. */
  readonly agentShown: string[] = []
  private core: Core | null = null

  attach(core: Core): void {
    this.core = core
  }

  page(accountId: string): FakePage {
    let page = this.pages.get(accountId)
    if (!page) {
      page = new FakePage()
      page.onReveal = (focus, title) => {
        this.agentShown.push(accountId)
        this.agentTitles.push(title ?? '')
        if (focus) this.agentFocused.push(accountId)
      }
      this.pages.set(accountId, page)
    }
    return page
  }

  session(account: Account): ControlledSession {
    let session = this.sessions.get(account.id)
    if (!session) {
      if (!this.core) throw new Error('FakeBrowserService.attach(core) must be called first')
      session = new ControlledSession(account.id, async () => this.page(account.id), this.core.tickets)
      this.sessions.set(account.id, session)
    }
    return session
  }

  /** Whether Google Chrome counts as installed (tests set it), and the accounts that were let go of for the other browser. */
  chromeInstalled = true
  readonly released: string[] = []
  chromeFound(): boolean {
    return this.chromeInstalled
  }
  async releaseAccount(account: Account): Promise<void> {
    this.released.push(account.id)
  }

  /** The sites whose data was erased in an account's browser (DEC-105), in order; `onClearSite` lets a test change what the page shows next. */
  readonly clearedSites: { accountId: string; hosts: string[] }[] = []
  onClearSite: ((account: Account, hosts: string[]) => void) | null = null
  async clearSiteData(account: Account, hosts: string[]): Promise<void> {
    this.clearedSites.push({ accountId: account.id, hosts: [...hosts] })
    this.onClearSite?.(account, hosts)
  }

  /** The addresses of the owner's open windows of each account (DEC-038: any number), and how many times a window was brought to the front. */
  readonly windows = new Map<string, string[]>()
  readonly shown: string[] = []
  onUserWindowChange?: (accountId: string, change: 'opened' | 'closed') => void
  onPageNote?: (accountId: string, note: string) => void
  /** What the page of an account shows right now (tests set it); an account without an entry has no page open. */
  readonly pageReports = new Map<string, PageReport>()

  async pageReport(account: Account): Promise<PageReport | null> {
    return this.pageReports.get(account.id) ?? null
  }

  /** What the page of the owner's window reports (tests set it, keyed by account id); the real services answer only while the owner holds the window. */
  readonly ownerPages = new Map<string, OwnerPage>()
  async ownerPage(account: Account): Promise<OwnerPage | null> {
    return this.ownerPages.get(account.id) ?? null
  }

  /** Accounts whose browser was brought to the front for the owner to act in it. */
  readonly agentFocused: string[] = []
  /** The title each shown window was given (empty when none). */
  readonly agentTitles: string[] = []
  showAgentBrowser(account: Account, focus = false): void {
    // The windows of the account's open tasks come to the front; each one reports itself (`FakePage.reveal`).
    void this.session(account).revealTasks(focus)
  }

  async openPlainBrowser(account: Account, url: string): Promise<{ tabId: string }> {
    this.plainOpened.push({ accountId: account.id, url })
    return { tabId: `plain-${account.id}` }
  }

  /**
   * Like the real services (DEC-038): one more window of the account's session, nothing waits and nobody takes control. A window that already
   * shows this address is brought to the front instead. The core is told when the first window opens.
   */
  async openForUser(account: Account, url?: string): Promise<{ tabId: string }> {
    this.opened.push({ accountId: account.id, url })
    const open = this.windows.get(account.id) ?? []
    const address = url ?? ''
    if (open.includes(address)) {
      this.shown.push(account.id)
      return { tabId: `tab-${account.id}` }
    }
    this.windows.set(account.id, [...open, address])
    this.ownerNavigated(account, address)
    if (open.length === 0) this.onUserWindowChange?.(account.id, 'opened')
    return { tabId: `tab-${account.id}` }
  }

  /**
   * The owner's window went to an address (a test says so). Like the real services, an address that signs in, signs out or switches account
   * moves the session's identity epoch, which is what a mission in progress is checked against.
   */
  ownerNavigated(account: Account, url: string, kind: AddressUse = 'page'): void {
    if (isSessionAddress(url, kind)) this.session(account).noteIdentityActivity()
  }

  hasUserWindow(account: Account): boolean {
    return (this.windows.get(account.id)?.length ?? 0) > 0
  }

  showUserWindow(account: Account): boolean {
    if (!this.hasUserWindow(account)) return false
    this.shown.push(account.id)
    return true
  }

  /** The owner closes the window on `url`, or every window of the account without one: the core is told when the last one is gone. */
  closeUserWindow(account: Account, url?: string): void {
    const open = this.windows.get(account.id)
    if (!open || open.length === 0) return
    const left = url === undefined ? [] : open.filter((address) => address !== url)
    if (left.length === open.length) return
    if (left.length === 0) this.windows.delete(account.id)
    else this.windows.set(account.id, left)
    if (left.length === 0) this.onUserWindowChange?.(account.id, 'closed')
  }
}

export interface TestCore {
  core: Core
  clock: FakeClock
  engine: FakeEngine
  browser: FakeBrowserService
  secrets: MemorySecretStore
  clipboard: FakeClipboard
  bridge: FakeAgentBridge
}

/** In-memory core with a fake clock, a scripted AI engine and a fake browser. */
export function makeTestCore(overrides: Partial<CoreDeps> & { connectors?: Connector[] } = {}): TestCore {
  const clock = new FakeClock()
  const engine = new FakeEngine()
  const browser = new FakeBrowserService()
  const secrets = new MemorySecretStore()
  const clipboard = new FakeClipboard()
  const bridge = new FakeAgentBridge()
  const core = new Core({
    dbPath: ':memory:',
    dataDir: mkdtempSync(join(tmpdir(), 'ppd-test-')),
    appVersion: '0.0.0-test',
    clock,
    engines: [engine],
    browser,
    connectors: [],
    secrets,
    clipboard,
    agentBridge: bridge,
    sleep: async () => undefined,
    // No test reaches the real network: one that needs a platform's API hands in its own fake.
    http: {
      request: async () => {
        throw new Error('This test has no network.')
      }
    },
    ...overrides
  })
  browser.attach(core)
  core.settings.updateApp({ engineId: engine.id })
  return { core, clock, engine, browser, secrets, clipboard, bridge }
}

/** The bytes of a small MP4 the application takes as a video (its first box is `ftyp`); a different `tag` gives a different file. */
export const mp4Bytes = (tag = ''): Buffer => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.from(tag), Buffer.alloc(40)])

/** The matrix of a track as it is stored (a, b, c, d of the 16.16 matrix), and the quarter-turn a phone writes for a video filmed upright. */
export const UPRIGHT: [number, number, number, number] = [0x10000, 0, 0, 0x10000]
export const QUARTER_TURN: [number, number, number, number] = [0, 0x10000, -0x10000, 0]

/**
 * A track header box (`tkhd`) of `width` × `height` pixels: its matrix lies 40 bytes into the body (52 in the version 1 header, whose times are
 * 64-bit), and the width and height (16.16) 36 and 40 bytes after the matrix begins.
 */
export function mp4Tkhd(width: number, height: number, matrix = UPRIGHT, version: 0 | 1 = 0): Buffer {
  const at = version === 1 ? 52 : 40
  const body = Buffer.alloc(at + 44)
  body[0] = version
  const [a, b, c, d] = matrix
  body.writeInt32BE(a, at)
  body.writeInt32BE(b, at + 4)
  body.writeInt32BE(c, at + 12)
  body.writeInt32BE(d, at + 16)
  body.writeInt32BE(0x40000000, at + 32)
  body.writeUInt32BE(width * 65536, at + 36)
  body.writeUInt32BE(height * 65536, at + 40)
  return mp4Box('tkhd', body)
}

/** An MP4 box: its size, its type and its body. */
export const mp4Box = (type: string, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts)
  const head = Buffer.alloc(8)
  head.writeUInt32BE(body.length + 8, 0)
  head.write(type, 4, 'latin1')
  return Buffer.concat([head, body])
}

/**
 * The bytes of a small MP4 whose header says the size of its picture: `ftyp`, then a `moov` box with one video track (`tkhd` and a `vide` handler).
 * `turned`: stored on its side with a quarter-turn matrix, as a phone films upright. A different `tag` gives a different file.
 */
export function sizedMp4Bytes(width: number, height: number, options: { turned?: boolean; tag?: string } = {}): Buffer {
  const hdlr = mp4Box('hdlr', Buffer.alloc(8), Buffer.from('vide', 'latin1'), Buffer.alloc(12))
  const moov = mp4Box('moov', mp4Box('mvhd', Buffer.alloc(100)), mp4Box('trak', mp4Tkhd(width, height, options.turned ? QUARTER_TURN : UPRIGHT), mp4Box('mdia', hdlr)))
  return Buffer.concat([mp4Box('ftyp', Buffer.from('isom\0\0\0\0isom', 'latin1')), mp4Box('free', Buffer.from(options.tag ?? '', 'utf8')), moov])
}

/** The page of a visit to a website for a video: its camera counts what it was told, and `now` is the length of the recording (tests move it on). */
export class FakeVisitPage implements VisitPage {
  readonly log: string[] = []
  readonly page = new FakePage()
  now = 0
  password = false
  recordedFrames: VisitFrame[] = []
  closed = 0

  async withPage<T>(work: (page: BrowserPage) => Promise<T>): Promise<T> {
    if (this.closed > 0) throw new Error('The page of the site was closed.')
    return work(this.page as unknown as BrowserPage)
  }
  async screenshot(path: string): Promise<{ width: number; height: number } | null> {
    this.log.push(`screenshot ${path.split('/').at(-1)}`)
    return this.password ? null : { width: 1080, height: 1920 }
  }
  async record(): Promise<void> {
    this.log.push('record')
  }
  async pause(): Promise<void> {
    this.log.push('pause')
  }
  async resume(): Promise<void> {
    this.log.push('resume')
  }
  recordedMs(): number {
    return this.now
  }
  frames(): VisitFrame[] {
    return this.recordedFrames
  }
  async passwordShown(): Promise<boolean> {
    return this.password
  }
  show(focus: boolean): void {
    this.log.push(`show ${focus}`)
  }
  async picture(): Promise<string | null> {
    return this.password ? null : 'data:image/jpeg;base64,'
  }
  async close(): Promise<void> {
    this.closed += 1
  }
}
