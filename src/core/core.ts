import { ApiError } from '../shared/api'
import type { Account } from '../shared/types'
import { AiActivity } from './ai-activity'
import { Connectors } from './connector-registry'
import { openDatabase, type Db } from './db/database'
import { EngineRegistry } from './engines'
import { EventBus } from './events'
import { Logger } from './logger'
import type { AgentBridge } from './mcp/protocol'
import {
  systemClock,
  type AiEngine,
  type BrowserService,
  type Clock,
  type Connector,
  type ConnectorContext,
  type HttpPort,
  type ImageShrinker,
  type MailPort,
  type MediaTools,
  type SecretClipboard,
  type ReelTools,
  type SecretStore,
  type TicketVerifier,
  type TranscriptionTools
} from './ports'
import { UnavailableSecretStore, apiKeyKey } from './vault'
import { createHttpPort } from './net/http'
import { createSignInListener, type SignInListener } from './net/sign-in-listener'
import { Repos } from './repos'
import { RunRecorder } from './runs'
import { ApiRouter } from './api/router'
import type { CoreServices } from './services'
import { SettingsStore } from './settings'
import { TicketAuthority } from './tickets'
import { registerModules } from './modules'
import type { OutreachMailPort } from './outreach/mail-port'
import type { SiteProbe } from './outreach/site'
import type { ModelFile } from './transcribe/models'
import type { CloudSetup } from './cloud/setup'

export interface CoreDeps {
  /** SQLite file path, or ':memory:'. */
  dbPath: string
  dataDir: string
  appVersion: string
  clock?: Clock
  engines: AiEngine[]
  /** The browser service, or a factory receiving the core's ticket verifier (write actions need tickets). */
  browser: BrowserService | ((tickets: TicketVerifier) => BrowserService)
  connectors: Connector[]
  secret?: Buffer
  /** Where passwords are kept; without one the vault is unavailable and says so (DEC-014). */
  secrets?: SecretStore
  /** The network for API connectors; absent means the real one. Tests hand in a fake. */
  http?: HttpPort
  clipboard?: SecretClipboard
  /** Offers the AI's tools to an engine run through the app's MCP server (DEC-018); without it the AI browser agent is unavailable. */
  agentBridge?: AgentBridge
  /** Makes a smaller copy of a picture when a site refuses it for its size; without it the AI cannot shrink one. */
  imageShrinker?: ImageShrinker
  /** The address on this Mac a platform answers a sign-in to; tests supply one on a free port. */
  signInListener?: SignInListener
  /** The file dialog, thumbnails and the file manager for the post editor (DEC-030); without it the editor has no dialog. */
  mediaTools?: MediaTools
  /** Read-only IMAP mail client (REQ-013, DEC-100); absent means IMAP sync/reading is unavailable in this environment. */
  mail?: MailPort
  /** The working mailbox of the work with companies, apart from the read-only channel (REQ-030); absent means it cannot be connected here. */
  outreachMail?: OutreachMailPort
  /** Opens a site and asks its domain's records, to check what a letter names (REQ-028). */
  siteProbe?: SiteProbe
  /** The program that turns speech into text on the computer and what it needs (Studio, DEC-103); without it transcription says it is unavailable. */
  transcription?: TranscriptionTools
  /** The program and the drawing that put an AI video together; without it a video says it cannot be made here. */
  reel?: ReelTools
  /** The files of the speech model, when they are not the published ones: a test points them at a server of its own. */
  speechModelFiles?: { speech: ModelFile; vad: ModelFile }
  /** Waits for a page to react between steps; tests supply one that does not wait. */
  sleep?: (ms: number) => Promise<void>
  /** A channel is checked a few minutes earlier or later than its interval says, so channels never start together (DEC-040). The application turns it on; tests leave it off for exact times. */
  scheduleJitter?: boolean
  echoLogs?: boolean
  /** The cloud copy (one copy of the work in the cloud, one active computer); without it the computer works on its own, as before. */
  cloud?: CloudSetup
}

/** The application core: no Electron imports, fully testable with fakes (DEC-005). */
export class Core {
  readonly db: Db
  readonly clock: Clock
  readonly events = new EventBus()
  readonly log: Logger
  readonly settings: SettingsStore
  readonly repos: Repos
  readonly runs: RunRecorder
  readonly engines: EngineRegistry
  /** What every AI run is doing, for the progress panel. */
  readonly aiActivity: AiActivity
  readonly connectors: Connectors
  readonly browser: BrowserService
  readonly secrets: SecretStore
  readonly http: HttpPort
  readonly clipboard: SecretClipboard | null
  readonly agentBridge: AgentBridge | null
  readonly imageShrinker: ImageShrinker | null
  readonly signInListener: SignInListener
  readonly mediaTools: MediaTools | null
  readonly mail: MailPort | null
  readonly outreachMail: OutreachMailPort | null
  readonly siteProbe: SiteProbe | null
  readonly transcriptionTools: TranscriptionTools | null
  readonly reelTools: ReelTools | null
  readonly speechModelFiles: { speech: ModelFile; vad: ModelFile } | null
  readonly sleep: (ms: number) => Promise<void>
  /** One switch for every writer of a channel's next check (the scheduler and the monitor), so they never disagree. */
  readonly scheduleJitter: boolean
  readonly tickets: TicketAuthority
  readonly router = new ApiRouter()
  readonly services: CoreServices = {}
  readonly dataDir: string
  readonly appVersion: string
  /** The cloud copy's pieces made by the main process before the core (a restore runs before the database opens); null without one. */
  readonly cloud: CloudSetup | null
  /** Set by the main process: the state of the optional loopback web mode (DEC-006). */
  webMode: { enabled: boolean; url: string | null } = { enabled: false, url: null }
  /** Set by the main process: true while no application window is open. */
  background = false

  private readonly shutdownHooks: (() => void | Promise<void>)[] = []

  constructor(deps: CoreDeps) {
    this.clock = deps.clock ?? systemClock
    this.db = openDatabase(deps.dbPath)
    this.dataDir = deps.dataDir
    this.appVersion = deps.appVersion
    this.cloud = deps.cloud ?? null
    this.log = new Logger(this.db, this.events, this.clock, deps.echoLogs ?? false)
    this.settings = new SettingsStore(this.db)
    this.repos = new Repos(this.db, (connectorId) => this.connectors.get(connectorId)?.api !== undefined)
    this.runs = new RunRecorder(this.db, this.events, this.clock)
    this.aiActivity = new AiActivity(this.events, this.clock)
    this.engines = new EngineRegistry(deps.engines, this.settings, this.aiActivity)
    this.connectors = new Connectors(deps.connectors)
    this.tickets = new TicketAuthority(this.clock, deps.secret, () => this.isActiveComputer())
    this.secrets = deps.secrets ?? new UnavailableSecretStore()
    this.http = deps.http ?? createHttpPort()
    this.clipboard = deps.clipboard ?? null
    this.agentBridge = deps.agentBridge ?? null
    this.imageShrinker = deps.imageShrinker ?? null
    this.signInListener = deps.signInListener ?? createSignInListener()
    this.mediaTools = deps.mediaTools ?? null
    this.mail = deps.mail ?? null
    this.outreachMail = deps.outreachMail ?? null
    this.siteProbe = deps.siteProbe ?? null
    this.transcriptionTools = deps.transcription ?? null
    this.reelTools = deps.reel ?? null
    this.speechModelFiles = deps.speechModelFiles ?? null
    this.sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
    this.scheduleJitter = deps.scheduleJitter ?? false
    this.browser = typeof deps.browser === 'function' ? deps.browser(this.tickets) : deps.browser
    this.router.register({
      'ai.activity': () => this.aiActivity.list(),
      'ai.stop': (args) => this.aiActivity.stop(args.id)
    })
    registerModules(this)
  }

  /** Builds what a connector needs for one channel. Throws ApiError if the connector is missing. */
  connectorContext(channelId: string): { connector: Connector; ctx: ConnectorContext } {
    const channel = this.repos.channel(channelId)
    const account = this.repos.account(channel.accountId)
    const connector = this.connectors.get(channel.connectorId)
    if (!connector) throw new ApiError('connector_missing', `Connector not available: ${channel.connectorId}`)
    return {
      connector,
      ctx: {
        channel,
        account,
        session: this.browser.session(account),
        // Only the verifier: the authority's issue() must stay with the SendGate.
        tickets: { assertValid: (ticket, expect) => this.tickets.assertValid(ticket, expect) },
        clock: this.clock,
        ...this.apiAccess(account)
      }
    }
  }

  /** The network and the account's own key, as a connector context carries them (DEC-055). The key is read when asked, never kept. */
  apiAccess(account: Account): Pick<ConnectorContext, 'http' | 'apiKey' | 'pause' | 'publicFiles'> {
    return {
      http: this.http,
      // A key that ends within hours is renewed here when it has ended (one account at a time); every other key is only read.
      apiKey: async () => (account.access === 'api' ? (this.services.keys ? this.services.keys.current(account) : this.secrets.get(apiKeyKey(account.id))) : null),
      pause: (ms) => this.sleep(ms),
      publicFiles: async () => (account.access === 'api' ? ((await this.services.publicFiles?.open()) ?? null) : null)
    }
  }

  /**
   * One active computer (the cloud copy): true when this computer may act on the outside world (signed out of the cloud copy, or the holder
   * of the work). Every press that publishes asks it through its ticket, right before it happens.
   */
  isActiveComputer(): boolean {
    return this.services.desk?.isActiveComputer() ?? true
  }

  /** True when new work may start here: the active computer, and not handing the work over. The scheduler and the send gate ask it. */
  acceptsNewWork(): boolean {
    return this.services.desk?.acceptsNewWork() ?? true
  }

  onShutdown(hook: () => void | Promise<void>): void {
    this.shutdownHooks.push(hook)
  }

  /** Runs shutdown hooks (persist progress, stop scheduler) and closes the database. */
  async shutdown(): Promise<void> {
    for (const hook of this.shutdownHooks.reverse()) {
      try {
        await hook()
      } catch (error) {
        this.log.error('core', `Shutdown hook failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    this.shutdownHooks.length = 0
    this.db.close()
  }
}

export function createCore(deps: CoreDeps): Core {
  return new Core(deps)
}
