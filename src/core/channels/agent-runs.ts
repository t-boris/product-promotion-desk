// The AI agent on an account (DEC-018): the owner gives an account its e-mail and password, the AI does the rest in the account's own browser.
// This service starts a mission, keeps what the AI is doing where the UI can read it, passes the AI's questions to the owner and the owner's
// answers back, and stops it. The AI itself is a real Claude Code or Codex run that owns the goal and works the browser through the
// application's MCP tools (src/core/browser-agent/toolbox.ts); here is what only the application knows: which account, which engine, which
// secrets, which hosts.
//
// Rules held here: the password is read from the vault for the one mission and handed over by name; one mission per account, except that missions
// which only look (a watch of a channel, a search for trends) may run side by side, each in a window of its own, and never beside a mission that
// acts (a sign-in, a profile, a join, a publication); how many looks run at once is the scheduler's limit, not this service's; the browser is shown
// to the owner while the AI works in it; the owner may take the browser between two tool calls (a CAPTCHA) and the AI waits; after the
// engine ends, the site's own answer decides (the connector's login check), not the AI's opinion.
//
// Who goes first on an account (2026-12-04: the owner's Send failed twice at once because a scheduled look had just started): the owner's action
// comes first, reading waits. A mission that acts stops the looks of its account through the owner's own Stop path, waits up to a minute for them to
// let go of the browser, and starts; a stopped look ends as "busy", nobody's failure, and the schedule tries it again. A send that finds another
// mission that acts (or the owner's own check of the account) waits its turn, up to a quarter of an hour, instead of failing at once. A scheduled
// look never starts beside another run of its account, nor while a mission that acts runs or waits for it, nor in the few minutes after one ended.

import { statSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join as pathJoin } from 'node:path'
import { ApiError } from '../../shared/api'
import type { Account, Channel, Profile, AgentAsk, AgentReadiness, AgentRun, AgentTaskKind, MissionKind } from '../../shared/types'
import { AiError, TakeoverError, type AgentTask, type AiEngine } from '../ports'
import { ACCOUNT_CHECK_MAX_CALLS, ACCOUNT_CHECK_TIMEOUT_MS, type AccountCheckVerdict } from '../browser-agent/account-check'
import { joinMissionPrompt } from '../browser-agent/join'
import { missionPrompt, type Mission } from '../browser-agent/mission'
import { postMissionPrompt } from '../browser-agent/post-mission'
import { SENDING_BOUND_MS, SENDING_BOUND_VIDEO_MS, hasVideo, lookAtSending, sendingNeedle, stillSendingWords, waitForSending, type SendingWait } from '../browser-agent/post-sending'
import type { AccountCheckStop, PostMissionOutcome, PostMissionRequest, PostMissionService } from '../browser-agent/post-submit'
import { BrowserToolbox, type MissionStatus, type Rhythm } from '../browser-agent/toolbox'
import { WATCH_MAX_CALLS, WATCH_MAX_FINDINGS, WATCH_MIN_GAP_MS, WATCH_TIMEOUT_MS, type WatchMissionRequest, type WatchMissionService, type WatchOutcome, type WatchSetup } from '../browser-agent/watch'
import { watchMissionPrompt } from '../browser-agent/watch-mission'
import { RESEARCH_MAX_CALLS, RESEARCH_MAX_TOPICS, RESEARCH_MIN_GAP_MS, RESEARCH_TIMEOUT_MS, type ResearchMissionRequest, type ResearchMissionService, type ResearchOutcome, type ResearchSetup } from '../browser-agent/research'
import { researchMissionPrompt } from '../browser-agent/research-mission'
import type { Core } from '../core'
import type { Connector, Membership } from '../ports'
import type { LessonService } from './lessons'
import type { PersonProfileService } from './person-profile'
import { CHECK_PASSED, type AccountCheckService } from './account-checks'
import type { AccountsService } from './accounts'
import type { ChannelService } from './channel-service'
import { BROWSER_BUSY, browserError, found } from './errors'
import { presetFor } from './presets'
import type { VaultService } from './vault'

const MAX_LINES = 80
/** How much of the AI's last words a failed look keeps (for the log and the channel's status). */
const LAST_WORDS_MAX = 200
const MAX_FACT = 400
/** A mission is minutes, not hours: a run that has not ended after this long is stopped. */
const RUN_TIMEOUT_MS = 30 * 60 * 1000
const SERVER_NAME = 'ppd'

/** A publication is one form: a quarter of an hour and a hundred calls are generous, and the owner may need that long for a CAPTCHA. */
const POST_TIMEOUT_MS = 15 * 60 * 1000
const POST_MAX_CALLS = 100
/** Joining is one press: ten minutes and forty calls are generous (a CAPTCHA, a sign-in), and the pause between actions is that of a post. */
const JOIN_TIMEOUT_MS = 10 * 60 * 1000
const JOIN_MAX_CALLS = 40
/** The pause between two actions of a join, and how long the application waits before it reads the membership a second time. */
const JOIN_MIN_GAP_MS = 2000
const JOIN_RECHECK_MS = 2500
const JOIN_TIMED_OUT = 'The AI did not finish in ten minutes and was stopped. Its window is closed: open the browser to continue yourself.'
const NEEDS_YOU_FIRST = (target: string): string =>
  `The last check of ${target} says Membership needs you first (a private community needs an invitation; a sign-in or a check has to be done by a person). Look at Membership in the table, then assess the channel again.`
const PRIVATE_COMMUNITY = (target: string): string => `${target} is private: joining needs an invitation or approval, and the AI does not ask for it. Do it yourself in the account's browser.`
/** The least time between two actions on the page in a post mission: a person does not act in milliseconds, and a site notices. */
const POST_MIN_GAP_MS = 2000

/** How long a mission that acts waits for the looks it stopped to let go of the browser (their engine ended, their window closed) before it starts. */
const GIVE_WAY_WAIT_MS = 60_000
/** How long a send waits for another mission that acts on its account to end; past it the send is not made, and the post says what kept the account. */
const QUEUE_WAIT_MS = 15 * 60_000
/** How long scheduled looks keep off an account after a mission that acts ended there, so a stopped look is not started again at once. */
const LOOK_REST_MS = 5 * 60_000
/** How often a mission that waits for its account looks again, besides being woken when a run there ends: the bound is noticed by this. */
const RECHECK_MS = 500

/**
 * What a kind of mission is: who starts it, how long and how many calls it has, what it says while it opens. A new kind (creating an
 * account, connecting a channel, scanning one) is one more row here and, if its tools differ, a toolset in the toolbox: the engine run,
 * the questions to the owner and the stopping are the same for all.
 */
interface MissionSpec {
  /**
   * `owner`: through `agent.start`. `send_flow`: only the send flow starts it, with a ticket for one approved publication in hand. `watch_flow`: only the
   * monitor's watch flow starts it, for one channel the app reads through the browser (DEC-042). `quick_help`: only the quick-post composer's trend
   * search starts it, when the owner asks for it (REQ-004). `channel_page`: only "Check the account now" on a channel's page starts it (DEC-105).
   */
  startedBy: 'owner' | 'send_flow' | 'watch_flow' | 'quick_help' | 'channel_page'
  timeoutMs: number
  /** Tool calls the mission has; the toolbox's own default when not given. */
  maxCalls?: number
  /** What the run says before the AI has said anything. */
  opening: string
  /** The log's verb: "The AI started to <doing> <account>". */
  doing: string
  /** What the AI is busy with, for a send that waited too long behind it: "The AI was still busy with <busyWith> on <account>…". */
  busyWith: string
}

const MISSIONS: Record<MissionKind, MissionSpec> = {
  signup: { startedBy: 'owner', timeoutMs: RUN_TIMEOUT_MS, opening: 'The AI is opening the registration page.', doing: 'register', busyWith: 'creating the account' },
  profile: { startedBy: 'owner', timeoutMs: RUN_TIMEOUT_MS, opening: 'The AI is opening the profile page.', doing: 'fill in the profile of', busyWith: 'filling in the profile' },
  signin: { startedBy: 'owner', timeoutMs: RUN_TIMEOUT_MS, opening: 'The AI is opening the sign-in page.', doing: 'sign in to', busyWith: 'signing in' },
  join: { startedBy: 'owner', timeoutMs: JOIN_TIMEOUT_MS, maxCalls: JOIN_MAX_CALLS, opening: 'The AI is opening the community page.', doing: 'join a community with', busyWith: 'joining a community' },
  create_page: { startedBy: 'owner', timeoutMs: RUN_TIMEOUT_MS, opening: 'The AI is opening Facebook’s Create a Page form.', doing: 'create a Facebook Page with', busyWith: 'creating a Facebook Page' },
  fill_page: { startedBy: 'owner', timeoutMs: RUN_TIMEOUT_MS, opening: 'The AI is opening your Facebook Page to fill in its details.', doing: 'fill in a Facebook Page with', busyWith: 'filling in a Facebook Page' },
  post: { startedBy: 'send_flow', timeoutMs: POST_TIMEOUT_MS, maxCalls: POST_MAX_CALLS, opening: 'The AI is opening the page to publish.', doing: 'publish for', busyWith: 'publishing another post' },
  watch: { startedBy: 'watch_flow', timeoutMs: WATCH_TIMEOUT_MS, maxCalls: WATCH_MAX_CALLS, opening: 'The AI is opening the page to look at.', doing: 'watch a channel of', busyWith: 'looking at a channel' },
  research: { startedBy: 'quick_help', timeoutMs: RESEARCH_TIMEOUT_MS, maxCalls: RESEARCH_MAX_CALLS, opening: 'The AI is opening the search to look at.', doing: 'search for trends with', busyWith: 'searching for trends' },
  check: { startedBy: 'channel_page', timeoutMs: ACCOUNT_CHECK_TIMEOUT_MS, maxCalls: ACCOUNT_CHECK_MAX_CALLS, opening: 'Opening the channel to check the account', doing: 'check the account of a channel with', busyWith: 'the account check you asked for' }
}

/** What a look that gave way says in its run and in the log, for the kind of mission it gave way to. */
function gaveWayWords(target: string | null, kind: MissionKind): string {
  const what = target === null ? 'Stopped the search for trends' : `Stopped looking at ${target}`
  return `${what} so that ${kind === 'post' ? "the owner's post could be sent" : "the owner's task could start"}.`
}

/**
 * What a run asks of its account before the engine is checked. `act`: a mission the owner pressed, refused at once beside another mission that acts
 * (looks are stopped for it later). `send`: a publication, which waits its turn instead. `look`: a look on the owner's press, beside other looks.
 * `scheduled look`: a look the schedule started, alone on its account.
 */
type Room = 'act' | 'send' | 'look' | 'scheduled look'

/** Whether a run could start now: the refusal of `check`, if any, in its own words. */
async function readiness(check: () => Promise<unknown>): Promise<AgentReadiness> {
  try {
    await check()
    return { ready: true, reason: null }
  } catch (error) {
    if (error instanceof ApiError) return { ready: false, reason: error.message }
    throw error
  }
}

/** A mission that acts waiting in its account's line: compared by identity, and named by its kind when the wait runs out behind it. */
interface Place {
  kind: MissionKind
}

/** What differs between the two missions that only look: what is said when the owner takes the browser, when the time is up, and what the log says it did. */
const LOOKS = {
  watch: {
    busy: 'The owner has the browser, so the check stops here and is made again later.',
    timeout: 'The AI did not finish in twenty minutes and was stopped.',
    did: 'The AI looked at a channel of'
  },
  research: {
    busy: 'You have the browser, so the search stops here. Ask again when you are done.',
    timeout: 'The AI did not finish in ten minutes and was stopped.',
    did: 'The AI searched for trends with'
  }
} as const

interface Live {
  run: AgentRun
  abort: AbortController
  /** Set while the AI waits for the owner. */
  answer: { resolve: (text: string) => void; reject: (error: Error) => void } | null
  /** What the AI said about how it ended. */
  reported: { status: MissionStatus; reason: string } | null
  /** The last question the AI asked and the owner's answer: the source of a rule the AI keeps from it. */
  exchange: { question: string; answer: string } | null
  /** The mission's own page and window in the account's browser: made when it starts, closed when it ends, and never the page of anything else. */
  task: AgentTask | null
  /** The look was stopped so that a mission that acts could start: it ends as `busy`, nobody's failure, and the schedule tries it again. */
  gaveWay: boolean
  /** True once the mission's work has let go of its page and window; `over` resolves at that moment. */
  done: boolean
  over: Promise<void>
  end: () => void
}

export class AgentRunService implements PostMissionService, WatchMissionService, ResearchMissionService {
  /** The mission of an account that acts (a sign-in, a profile, a join, a publication): one at a time, and never beside a look. */
  private readonly runs = new Map<string, Live>()
  /** The looks of an account: the ones running and the last one that ended (the screen reads how it ended). They only read and nobody is asked anything. */
  private readonly looks = new Map<string, Live[]>()
  /** When a page was last opened on an account by any look of it: the least time between two openings holds for all the looks together. */
  private readonly rhythms = new Map<string, Rhythm>()
  /** The missions that act and wait for their account, first come first served; while one waits, no look starts there. */
  private readonly lines = new Map<string, Place[]>()
  /** Who waits for a change on an account: a run there ending, or a place in its line freed. */
  private readonly sleepers = new Map<string, Set<() => void>>()
  /** Until when (clock milliseconds) scheduled looks keep off an account, after a mission that acts ended there. */
  private readonly restUntil = new Map<string, number>()
  /** The page of a publication the site was still sending when its wait ended (`leaveOpen`), by account: at most one, closed by the next mission that acts. */
  private readonly leftOpen = new Map<string, AgentTask>()

  constructor(
    private readonly core: Core,
    private readonly accounts: AccountsService,
    private readonly vault: VaultService,
    private readonly profiles: PersonProfileService,
    private readonly lessons: LessonService,
    /** Reads the channel again once the account has joined, so every row of the table is current (DEC-029). */
    private readonly channels: Pick<ChannelService, 'assess'>,
    /** The account check before a mission on a channel (DEC-105); without it no mission is checked, as before. */
    private readonly checks?: AccountCheckService
  ) {}

  /** What the AI is doing on the account: the mission that acts, else the look that began last (running ones first), else how the last one ended. */
  state(accountId: unknown): AgentRun | null {
    const account = this.accounts.account(accountId)
    const live = this.liveOf(account.id)
    return live ? snapshot(live.run) : null
  }

  /** Stops everything the AI is doing on the account: Stop is the owner's word for the account, not for one window. */
  stop(accountId: unknown): AgentRun | null {
    const account = this.accounts.account(accountId)
    const lives = this.lives(account.id)
    if (lives.length === 0) return null
    for (const live of lives) {
      if (live.run.status !== 'running') continue
      this.halt(live, 'You stopped the AI. Its window was closed; open the browser to continue yourself.')
    }
    const shown = this.liveOf(account.id)
    return shown ? snapshot(shown.run) : null
  }

  /** A run that begins now: running, with the opening words of its kind, and not yet over. */
  private newLive(accountId: string, kind: MissionKind, channelId?: string): Live {
    let end = (): void => undefined
    const live: Live = {
      abort: new AbortController(),
      answer: null,
      reported: null,
      exchange: null,
      task: null,
      gaveWay: false,
      done: false,
      over: new Promise<void>((resolve) => (end = resolve)),
      end: () => {
        live.done = true
        end()
      },
      run: {
        accountId,
        kind,
        ...(channelId ? { channelId } : {}),
        status: 'running',
        summary: MISSIONS[kind].opening,
        lines: [],
        typed: [],
        question: null,
        learned: [],
        startedAt: this.core.clock.now().toISOString(),
        finishedAt: null
      }
    }
    return live
  }

  /** The Stop of one run: its engine is ended, a question it waits on is dropped, and it is finished as stopped with the words given. */
  private halt(live: Live, summary: string): void {
    live.abort.abort()
    this.dropQuestion(live, 'The owner stopped this task.')
    this.finish(live, 'stopped', summary)
  }

  /** Every run of the account that is kept: the one that acts, then the looks. */
  private lives(accountId: string): Live[] {
    const acting = this.runs.get(accountId)
    return [...(acting ? [acting] : []), ...(this.looks.get(accountId) ?? [])]
  }

  private liveOf(accountId: string): Live | undefined {
    const all = this.lives(accountId)
    const running = all.filter((live) => live.run.status === 'running')
    return (running.length > 0 ? running : all).reduce<Live | undefined>((latest, live) => (!latest || live.run.startedAt >= latest.run.startedAt ? live : latest), undefined)
  }
  /** Brings the browser the AI works in to the front: the owner acts in the very page the AI waits on (a CAPTCHA). */
  showBrowser(accountId: unknown): { shown: boolean } {
    const account = this.accounts.account(accountId)
    const show = this.core.browser.showAgentBrowser
    if (!show || !this.working(account.id)) return { shown: false }
    show.call(this.core.browser, account, true)
    return { shown: true }
  }

  /** The owner answers the question the AI is waiting on (the pop-up). */
  answer(args: { accountId: string; answer: string }): AgentRun | null {
    const account = this.accounts.account(args.accountId)
    const live = this.runs.get(account.id)
    if (!live) return null
    if (live.run.status === 'running' && live.answer) {
      const { resolve } = live.answer
      live.exchange = { question: live.run.question?.text ?? '', answer: args.answer.trim().slice(0, 500) }
      live.answer = null
      live.run.question = null
      this.core.events.changed('accounts', 'attention')
      resolve(args.answer.trim().slice(0, 500) || 'done')
    }
    return snapshot(live.run)
  }

  /** True while a mission, or a look, is running on the account. */
  working(accountId: string): boolean {
    return this.lives(accountId).some((live) => live.run.status === 'running')
  }

  /** Every question an AI is waiting on now, for the pop-up that appears on any screen. */
  questions(): AgentAsk[] {
    const asks: AgentAsk[] = []
    for (const [accountId, live] of this.runs) {
      if (live.run.status !== 'running' || !live.run.question) continue
      const account = this.accounts.account(accountId)
      asks.push({ accountId, accountLabel: account.label, ...live.run.question })
    }
    return asks
  }

  /** Whether a run can start now; the same checks as `start`, with the reason in words instead of an error, and nothing done. */
  async canStart(args: { accountId: string; kind: AgentTaskKind | 'watch'; channelId?: string; sourceAccountId?: string }): Promise<AgentReadiness> {
    return readiness(async () => {
      const account = this.accounts.account(args.accountId)
      if (args.kind === 'watch') await this.watchPrerequisites(account, false)
      else await this.prerequisites(account, args.kind, args.channelId, args.sourceAccountId)
    })
  }

  /**
   * What a run needs: a known kind, no run going, an engine that can work the browser and is ready, an e-mail and a saved password, and the
   * profile the owner approved (DEC-019): the AI invents no personal detail, it types the owner's decision. Nothing here asks the keychain:
   * that the password is saved is a lookup in the vault file, and `mission()` reads it, which only `start` calls (BUG-041).
   */
  private async prerequisites(account: Account, kind: AgentTaskKind, channelId?: string, sourceAccountId?: string): Promise<{ engine: AiEngine; mission: () => Promise<Mission> }> {
    // Only a kind the owner starts: `post` is the send flow's, and anything else is not a kind at all.
    const spec = Object.hasOwn(MISSIONS, kind) ? MISSIONS[kind] : undefined
    if (!spec || spec.startedBy !== 'owner') throw new ApiError('invalid_input', 'This kind of task is not known.')
    if (kind === 'join') return this.joinPrerequisites(account, channelId)
    if (channelId !== undefined) throw new ApiError('invalid_input', 'Only a task of joining a community is about a channel.')
    if (kind === 'create_page') return this.createPagePrerequisites(account, sourceAccountId)
    if (kind === 'fill_page') return this.fillPagePrerequisites(account, sourceAccountId)
    if (sourceAccountId !== undefined) throw new ApiError('invalid_input', 'sourceAccountId is only used when creating or filling a Facebook Page.')
    const engine = await this.readyEngine(account, 'act')

    if (kind === 'signup') return { engine, mission: this.signUpMission(account) }
    if (kind === 'signin') return { engine, mission: this.signInMission(account) }
    const mission = this.profileMission(account)
    return { engine, mission: async () => mission }
  }

  /** Resolves the Facebook Page name, linked profile, and product for `create_page` and `fill_page` missions. */
  private resolveFacebookPageContext(account: Account, sourceAccountId?: string) {
    if (account.platform !== 'facebook') {
      throw new ApiError('invalid_input', 'Choose a signed-in personal Facebook browser account (or a Facebook account’s browser) to create or fill a Facebook Page.')
    }
    if (account.access === 'browser' && account.status !== 'ready') {
      throw new ApiError('not_ready', `${account.label} is not signed in. Sign in to Facebook in that account’s browser first.`)
    }
    const source = sourceAccountId ? this.accounts.account(sourceAccountId) : account
    const profile = source.profileId ? this.profiles.get(source.profileId) : null
    const productId = profile?.productId ?? source.productId ?? account.productId
    const product = productId ? found(() => this.core.repos.product(productId), 'The product') : null
    const personalName = profile ? profile.displayName.trim() || `${profile.firstName} ${profile.lastName}`.trim() || profile.label.trim() : ''
    const pageName =
      profile?.kind === 'personal'
        ? personalName
        : profile?.displayName.trim() || product?.name.trim() || ''
    if (!pageName) {
      throw new ApiError('profile_incomplete', 'Fill in the profile name (or link a product) first so the AI knows what Page name to enter.')
    }
    return { source, profile, product, pageName }
  }

  /** Creates a Facebook Page (Business product Page OR Personal Founder/Public Figure Page) using a Facebook account's browser session. */
  private async createPagePrerequisites(account: Account, sourceAccountId?: string): Promise<{ engine: AiEngine; mission: () => Promise<Mission> }> {
    const { source, profile, product, pageName } = this.resolveFacebookPageContext(account, sourceAccountId)
    const engine = await this.readyEngine(account, 'act')
    const mission = this.createPageMission(account, source, profile, product, pageName)
    return { engine, mission: async () => mission }
  }

  /** Fills or updates an existing Facebook Page's bio, website, location, avatar and cover banner using a Facebook account's browser session. */
  private async fillPagePrerequisites(account: Account, sourceAccountId?: string): Promise<{ engine: AiEngine; mission: () => Promise<Mission> }> {
    const { source, profile, product, pageName } = this.resolveFacebookPageContext(account, sourceAccountId)
    const engine = await this.readyEngine(account, 'act')
    const mission = this.fillPageMission(account, source, profile, product, pageName)
    return { engine, mission: async () => mission }
  }

  private facebookPageFacts(
    account: Account,
    source: Account,
    profile: Profile | null,
    product: { name: string; websiteUrl: string | null; description: string | null } | null,
    pageName: string
  ): string[] {
    const isPersonalPage = profile?.kind === 'personal'
    const bio = profile?.about.trim() || (isPersonalPage ? profile?.purpose.trim() : product?.description?.trim()) || ''
    const website = profile?.website.trim() || product?.websiteUrl?.trim() || ''
    const place = profile?.place.trim() || ''
    const browserDetails = [
      account.browser === 'chrome' ? 'Google Chrome' : 'Internal browser',
      account.email ? `account e-mail: ${account.email}` : '',
      account.identity ? `recorded identity: ${account.identity}` : ''
    ]
      .filter(Boolean)
      .join(', ')
    const facts = [
      `Browser session account managing the Page: "${account.label}" (${browserDetails}).`,
      `Target account in app: "${source.label}"${profile ? ` · profile "${profile.label}"` : ''}.`,
      `Page type: ${isPersonalPage ? 'Personal Founder / Public Figure Page (individual person speaking as co-founder/creator)' : 'Official Product / Brand Page'}.`,
      `Page name: ${pageName}`
    ]
    if (profile?.role) facts.push(`Role / voice: ${profile.role.name}${profile.role.voice ? ` — ${profile.role.voice}` : ''}`)
    if (profile?.purpose) facts.push(`What this Page is for: ${profile.purpose}`)
    if (bio) facts.push(`Bio / About description: ${bio.slice(0, MAX_FACT)}`)
    if (website) facts.push(`Website: ${website}`)
    if (place) facts.push(`Location / region: ${place}`)
    if (product && product.name !== pageName) facts.push(`Product: ${product.name}`)
    return facts
  }

  private createPageMission(
    account: Account,
    source: Account,
    profile: Profile | null,
    product: { name: string; websiteUrl: string | null; description: string | null } | null,
    pageName: string
  ): Mission {
    const isPersonalPage = profile?.kind === 'personal'
    const facts = this.facebookPageFacts(account, source, profile, product, pageName)
    const files = profile ? this.pageMediaFiles(profile) : undefined
    const categoryRule = isPersonalPage
      ? 'This is a personal founder / public figure Page (NOT a company Page). For Category, type "Entrepreneur" first (or "Public Figure" / "Digital Creator" if Entrepreneur is unavailable) and pick the closest match from Facebook’s dropdown suggestions.'
      : 'For Category, type a short descriptive category fitting the product (for example Software, Mobile App, Website, Art, Consulting) and pick the closest match from Facebook’s dropdown suggestions.'
    return {
      goal: `Create a Facebook Page named "${pageName}" under the signed-in Facebook browser session of "${account.label}". First confirm who is signed into Facebook in this browser, then open https://www.facebook.com/pages/create, enter the Page name (${pageName}), pick the closest matching Category from Facebook’s autocomplete dropdown, enter the Bio/About text, Website (when the wizard shows it), and upload the profile avatar (PICTURE) and wide cover photo (COVER) if provided. Record the signed-in Facebook account, created Page name, and public URL with note_value.`,
      facts: [`Page name to enter: ${pageName}`, ...facts],
      startUrl: 'https://www.facebook.com/pages/create',
      hosts: ['facebook.com', 'fb.com'],
      values: {},
      files,
      lessons: this.lessons.forPlatform('facebook').map((l) => l.rule),
      rules: [
        `FIRST, before typing or creating anything, verify that Facebook is signed in (NOT a sign-in screen, checkpoint, or security check) and check who is signed in (top-right profile menu / account switcher). Record the signed-in Facebook account name with note_value (label "Signed-in Facebook"). If Facebook is currently switched into an existing Page instead of the personal profile, switch back to the personal profile before creating a new Page. If Facebook shows a login screen, checkpoint, or a different person’s Facebook account than expected for "${account.label}", STOP immediately without creating anything and report needs_owner stating which account is signed in.`,
        'If Facebook asks whether to create a Public Page vs another type, choose Public Page.',
        'Use ONLY the values in the facts above. Never invent phone numbers, street addresses, business hours, credentials, or unsupported claims.',
        categoryRule,
        'Skip optional steps such as phone number, WhatsApp, inviting friends, or promotional notifications unless explicitly provided in the facts.',
        'If PICTURE (profile photo/avatar) or COVER (cover photo/banner) files are provided and the Page wizard shows file inputs (input:file), upload each into the matching input through browser_upload. Never click a button that opens a native file chooser.',
        'NEVER publish any post on the new Page, and NEVER change any personal Facebook profile settings.',
        'When the Page is created and visible (or if Facebook needs the owner to confirm the final step or solve a check), record the Page name and URL with note_value and report done (or needs_owner if the owner must finish a step).'
      ]
    }
  }

  private fillPageMission(
    account: Account,
    source: Account,
    profile: Profile | null,
    product: { name: string; websiteUrl: string | null; description: string | null } | null,
    pageName: string
  ): Mission {
    const facts = this.facebookPageFacts(account, source, profile, product, pageName)
    const files = profile ? this.pageMediaFiles(profile) : undefined
    const connected = this.core.repos
      .listChannels()
      .find((ch) => ch.accountId === source.id && /^https?:\/\/(?:www\.|m\.)?facebook\.com\//i.test(ch.url))
    const startUrl = connected?.url ?? 'https://www.facebook.com/pages/?category=your_pages'
    return {
      goal: `Open the Facebook Page "${pageName}" using the signed-in Facebook browser session of "${account.label}", verify the signed-in Facebook account, switch into the exact Page "${pageName}" if Facebook shows a "Switch" / "Switch Now" control, and fill in or update its public details from the facts below: Bio / Intro / About text, Website, Location, profile picture (PICTURE), and cover photo (COVER) if provided. Confirm the saved details on the Page and record the signed-in account and what was updated with note_value.`,
      facts,
      startUrl,
      hosts: ['facebook.com', 'fb.com'],
      values: {},
      files,
      lessons: this.lessons.forPlatform('facebook').map((l) => l.rule),
      rules: [
        `FIRST, verify that Facebook is signed in (NOT a sign-in screen, checkpoint, or security check) and record the signed-in Facebook account name with note_value (label "Signed-in Facebook"). If Facebook shows a login screen, checkpoint, or a different person’s Facebook account than expected for "${account.label}", STOP immediately and report needs_owner stating which account is signed in.`,
        `Make sure you open and switch into the exact target Facebook Page "${pageName}" (NOT another Page and NOT the owner's personal profile). If you start on the Pages list, click "${pageName}" and switch into it before editing. If "${pageName}" is not listed among this account's Pages, STOP and report needs_owner — never edit a different Page.`,
        'Use ONLY the values in the facts above. Never invent phone numbers, addresses, hours, credentials, or claims.',
        'Upload PICTURE (profile avatar) and COVER (cover banner) through browser_upload into input:file elements (never trigger a native file picker dialog).',
        'Skip any field that is empty in the facts or unavailable on the Page. Save changes and verify they appear on the Page.',
        'NEVER publish any post or story on the Page, and NEVER change the personal Facebook profile or any security/privacy settings.'
      ]
    }
  }

  /**
   * What joining a community needs (DEC-029): a channel of this account on a platform that can say whether the account joined (so the
   * application, not the AI, decides whether it worked), an account that is signed in, an engine that can work the browser,
   * and a channel the account has not joined. `canStart` goes only by what the last assessment stored; `start` reads the
   * community once more, in the function it gets back, and refuses a banned account and a private community there.
   */
  private async joinPrerequisites(account: Account, channelId: string | undefined): Promise<{ engine: AiEngine; mission: () => Promise<Mission> }> {
    if (!channelId) throw new ApiError('invalid_input', 'Say which channel to join.')
    const channel = found(() => this.core.repos.channel(channelId), 'The channel')
    if (channel.accountId !== account.id) throw new ApiError('invalid_input', 'This channel belongs to another account.')
    const connector = this.core.connectors.get(channel.connectorId)
    if (!connector?.membership) {
      throw new ApiError('not_supported', `${connector?.label ?? channel.platform} cannot tell whether an account has joined, so the AI is not asked to join there. Join in the account's browser yourself.`)
    }
    if (account.status !== 'ready') throw new ApiError('not_ready', `${account.label} is not signed in. Sign in first, then join.`)
    const known = channel.capabilities.find((c) => c.key === 'membership')
    if (known?.status === 'verified') throw new ApiError('already_member', `${account.label} has already joined ${channel.target}.`)
    if (known?.status === 'restricted') throw new ApiError('cannot_join', known.detail)
    // Membership "needs you" in the last assessment (a private community, or a sign-in or a check first): the button would only be refused later
    if (known?.status === 'needs_user' && known.checkedAt !== null) throw new ApiError('cannot_join', NEEDS_YOU_FIRST(channel.target))
    const engine = await this.readyEngine(account, 'act')
    return { engine, mission: () => this.joinMission(account, channel, connector) }
  }

  /** The live check before the AI is asked to join, and the brief it gets. Throws when joining is not possible or not something a button does. */
  private async joinMission(account: Account, channel: Channel, connector: Connector): Promise<Mission> {
    let state: Membership
    try {
      state = await connector.membership!(this.core.connectorContext(channel.id).ctx)
    } catch (error) {
      throw browserError(error, { code: 'read_failed', message: (reason) => `Could not check whether ${account.label} has joined ${channel.target}: ${reason}` })
    }
    if (state.banned) throw new ApiError('cannot_join', `${account.label} is banned from ${channel.target}.`)
    if (state.member === true) throw new ApiError('already_member', `${account.label} has already joined ${channel.target}.`)
    if (state.access === 'private') {
      throw new ApiError('cannot_join', PRIVATE_COMMUNITY(channel.target))
    }
    const platform = presetFor(account.platform)?.label ?? connector.label ?? account.platform
    const join = { channelId: channel.id, community: channel.target.replace(/^\/?r\//i, ''), destination: channel.url, platform, accountLabel: account.label }
    return { goal: `Join ${channel.target} on ${platform} with ${account.label}.`, facts: [], startUrl: channel.url, hosts: this.accounts.signInTarget(account).hosts, values: {}, join }
  }

  /** The mission that acts running on the account now, if any. */
  private acting(accountId: string): Live | null {
    const live = this.runs.get(accountId)
    return live?.run.status === 'running' ? live : null
  }

  /** Whether a mission that acts waits in the account's line. */
  private queued(accountId: string): boolean {
    return (this.lines.get(accountId)?.length ?? 0) > 0
  }

  /**
   * A mission the owner pressed needs the account free of another mission that acts, and of one waiting its turn; the looks running there give way
   * when it claims the account (`claim`). Synchronous on purpose: the caller claims the account in the same turn, with nothing awaited in between.
   */
  private assertNoActing(account: Account): void {
    if (this.acting(account.id) || this.queued(account.id)) throw new ApiError('agent_running', `The AI is already working on ${account.label}.`)
  }

  /**
   * A look needs the account free of a mission that acts, and of one waiting for it: the owner's action comes first. The owner's own looks may run beside
   * each other (the owner has several channels on one account, and looking at them one after another took the best part of an hour). A look the schedule
   * started runs alone, and not in the few minutes after a mission that acts ended there: two looks of one account at once ran two account checks at once,
   * and a look stopped for a send would otherwise start again the moment the send ended. Such a look is refused, not made to wait: it would hold one of the
   * scheduler's places for the whole look of another, and the refusal costs nothing, since the schedule tries the channel again in a few minutes.
   * The least time between two openings of a page is shared by all the looks of the account (`rhythmOf`). Synchronous: the caller claims its place in the same turn.
   */
  private assertRoomToLook(account: Account, scheduled: boolean): void {
    if (this.acting(account.id) || this.queued(account.id)) throw new ApiError('agent_running', `The AI is already working on ${account.label}.`)
    if (!scheduled) return
    if (this.lives(account.id).some((live) => live.run.status === 'running')) throw new ApiError('agent_running', `The AI is already working on ${account.label}.`)
    if (this.core.clock.now().getTime() < (this.restUntil.get(account.id) ?? 0))
      throw new ApiError('agent_running', `The AI has just worked on ${account.label}: its channels are looked at again in a few minutes.`)
  }

  /**
   * Claims the account for a mission that acts. The looks running there are stopped through the owner's Stop path and waited for, up to a minute, so
   * that their engines and windows are gone before this one starts. A send that finds another mission that acts (or one already waiting) waits its turn,
   * first come first served, up to a quarter of an hour; past that it is refused in words that name what kept the account. `waiting` is told when the
   * wait begins and when it ends, so the post can say it is waiting. The owner's own presses (`queue` false) are refused at once instead, as before.
   */
  private async claim(account: Account, live: Live, how: { queue: boolean; waiting?: (on: boolean) => void }): Promise<void> {
    if (!how.queue) this.assertNoActing(account)
    const place: Place = { kind: live.run.kind }
    this.lines.set(account.id, [...(this.lines.get(account.id) ?? []), place])
    const deadline = this.core.clock.now().getTime() + QUEUE_WAIT_MS
    let told = false
    try {
      for (;;) {
        const ahead = this.lines.get(account.id)?.[0]
        const blocker = this.acting(account.id)
        if (ahead === place && !blocker) {
          await this.giveWay(account, live.run.kind)
          // The looks are gone and nothing that acts started meanwhile (a waiting mission keeps others off): the account is this mission's.
          if (!this.acting(account.id)) {
            this.runs.set(account.id, live)
            return
          }
          continue
        }
        if (!told) {
          told = true
          how.waiting?.(true)
        }
        if (this.core.clock.now().getTime() >= deadline) {
          const kind = blocker?.run.kind ?? (ahead && ahead !== place ? ahead.kind : null)
          const what = kind ? MISSIONS[kind].busyWith : 'another task'
          throw new ApiError('agent_running', `The AI was still busy with ${what} on ${account.label} after 15 minutes of waiting.`)
        }
        await this.pause(account.id, RECHECK_MS)
      }
    } finally {
      const rest = (this.lines.get(account.id) ?? []).filter((other) => other !== place)
      if (rest.length > 0) this.lines.set(account.id, rest)
      else this.lines.delete(account.id)
      this.wake(account.id)
      if (told) how.waiting?.(false)
    }
  }

  /**
   * Stops the looks running on the account so that a mission that acts can start: through the same path as the owner's Stop, with words that say why,
   * in the run and in the log. Each look then ends as `busy`, nobody's failure. Waits up to a minute for them to let go of the browser; a look that has
   * not by then is left to end on its own, and the mission goes on (its engine was told to stop, and its window is the look's own).
   */
  private async giveWay(account: Account, forKind: MissionKind): Promise<void> {
    const running = this.lives(account.id).filter((live) => live.run.status === 'running' && (live.run.kind === 'watch' || live.run.kind === 'research'))
    for (const look of running) {
      const words = gaveWayWords(look.run.kind === 'watch' ? this.channelName(look.run.channelId) : null, forKind)
      look.gaveWay = true
      this.halt(look, words)
      this.core.log.info('accounts', words, look.run.channelId)
    }
    const lingering = this.lives(account.id).filter((live) => !live.done && (live.run.kind === 'watch' || live.run.kind === 'research'))
    if (lingering.length === 0) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<'late'>((resolve) => {
      timer = setTimeout(() => resolve('late'), GIVE_WAY_WAIT_MS)
      timer.unref?.()
    })
    const ended = await Promise.race([Promise.all(lingering.map((live) => live.over)).then(() => 'ended' as const), late])
    clearTimeout(timer)
    if (ended === 'late') this.core.log.warn('accounts', `A look stopped on ${account.label} had not ended after a minute; the owner's task goes on.`)
  }

  /** The channel's name as the owner knows it, for words about a look of it; a channel removed meanwhile is "a channel". */
  private channelName(channelId: string | undefined): string {
    if (!channelId) return 'a channel'
    try {
      return this.core.repos.channel(channelId).target
    } catch {
      return 'a channel'
    }
  }

  /** Waits until something changes on the account (a run ends, a place in its line is freed) or `ms` pass, whichever comes first. */
  private pause(accountId: string, ms: number): Promise<void> {
    return new Promise((resolve) => {
      const sleepers = this.sleepers.get(accountId) ?? new Set<() => void>()
      this.sleepers.set(accountId, sleepers)
      const wake = (): void => {
        clearTimeout(timer)
        sleepers.delete(wake)
        resolve()
      }
      const timer = setTimeout(wake, ms)
      timer.unref?.()
      sleepers.add(wake)
    })
  }

  private wake(accountId: string): void {
    for (const wake of [...(this.sleepers.get(accountId) ?? [])]) wake()
  }

  private claimLook(account: Account, live: Live): void {
    const kept = this.looks.get(account.id) ?? []
    const lastEnded = kept.filter((other) => other.run.status !== 'running').at(-1)
    this.looks.set(account.id, [...(lastEnded ? [lastEnded] : []), ...kept.filter((other) => other.run.status === 'running'), live])
  }

  private rhythmOf(accountId: string): Rhythm {
    let rhythm = this.rhythms.get(accountId)
    if (!rhythm) this.rhythms.set(accountId, (rhythm = { at: null, reserved: null }))
    return rhythm
  }

  /**
   * No run going on the account, and an engine that can work the browser and is ready: what every kind of mission needs first. Any selected
   * engine that can work the browser may do it, publishing included (the owner's decision of 2026-11-20, which replaced the refusal of an engine
   * that cannot be held to the application's tools): `runEngine` holds the engine to the tools when it can be, and what the send needs stays
   * the same for every engine (the send ticket, the content checked against the approval, the owner's own press).
   */
  private async readyEngine(account: Account, room: Room): Promise<AiEngine> {
    // A send asks nothing of the account here: it waits its turn when it claims it.
    if (room === 'act') this.assertNoActing(account)
    else if (room !== 'send') this.assertRoomToLook(account, room === 'scheduled look')

    const engine = this.core.engines.selected()
    if (!engine) throw new ApiError('no_engine', 'No AI engine is selected. Choose Claude Code or Codex in Settings.')
    if (!engine.supportsAgent) throw new ApiError('engine_cannot_drive', `${engine.label} cannot work the browser. Choose Claude Code or Codex in Settings (AI engine).`)
    if (!this.core.agentBridge) throw new ApiError('no_agent_bridge', 'The AI browser agent is not available in this build.')
    const status = await engine.check()
    if (!status.installed || !status.ready) throw new ApiError('engine_unavailable', status.detail || `${engine.label} is not available.`)
    return engine
  }

  /** Starts a mission and returns at once; it goes on in the background and is read with `state`. */
  async start(args: { accountId: string; kind: AgentTaskKind; channelId?: string; sourceAccountId?: string }): Promise<AgentRun> {
    const account = this.accounts.account(args.accountId)
    const { engine, mission: buildMission } = await this.prerequisites(account, args.kind, args.channelId, args.sourceAccountId)
    // The one place a password is read from the keychain; a refusal stops the start before anything is recorded.
    const mission = await buildMission()
    const kind = args.kind
    const live = this.newLive(account.id, kind, mission.join?.channelId)
    // The checks above and the password lookup awaited: another start may have taken the account meanwhile. The looks running there give way.
    await this.claim(account, live, { queue: false })
    this.lessons.markUsed(this.lessons.forPlatform(account.platform))
    this.core.log.info('accounts', `The AI started to ${MISSIONS[kind].doing} ${account.label} on ${mission.hosts[0] ?? 'the platform'} (${engine.label}).`)
    this.core.events.changed('accounts')
    try {
      await this.closeLeftOpen(account.id)
      // The owner watches the AI work in a window of its own, which the mission closes when it ends.
      await this.openTask(account, live, `agent-${kind}`)
    } catch (error) {
      this.finish(live, 'failed', `The AI could not open its window: ${error instanceof Error ? error.message : String(error)}`)
      live.end()
      throw error
    }
    void this.drive(account, live, mission, engine, kind)
    return snapshot(live.run)
  }

  /**
   * One approved publication, worked by the AI in the account's browser (B1). Only the send flow calls this, with an authority built from
   * a gate grant: without one there is no mission, and the mission has no tool that types, presses a key or runs a script (see the
   * toolbox). Unlike `start` it resolves when the mission is over. What the AI says about how it went is passed on as a note; whether the
   * control that publishes was pressed is the authority's word, and whether the text is on the site is for the send flow to read back.
   */
  async run(request: PostMissionRequest): Promise<PostMissionOutcome> {
    const account = this.accounts.account(request.accountId)
    const engine = await this.readyEngine(account, 'send')
    const spec = MISSIONS.post
    const live = this.newLive(account.id, 'post')
    // The owner's post comes first: a look on the account gives way to it, and another mission that acts is waited for (the post says so meanwhile).
    await this.claim(account, live, { queue: true, ...(request.waiting ? { waiting: request.waiting } : {}) })

    // The moment the owner presses Stop the mission loses the right to press, and so it does when the engine ends, however it ends: a
    // call of the AI that is still running (a submit in the middle of its typing) cannot press after this run has read `committed`.
    live.abort.signal.addEventListener('abort', () => request.authority.seal(), { once: true })
    let ended: PostMissionOutcome['ended'] = 'finished'
    let error: string | null = null
    let toolbox: BrowserToolbox | null = null
    let checkStop: AccountCheckStop | null = null
    try {
      // Everything after the claim is inside the try: whatever throws here ends the run as failed, and never leaves it "running".
      this.core.log.info('accounts', `The AI started to ${spec.doing} ${account.label} on ${request.hosts[0] ?? 'the platform'} (${engine.label}).`)
      this.core.events.changed('accounts')
      await this.closeLeftOpen(account.id)
      const task = await this.openTask(account, live, 'agent-post', 'publishing the approved post')
      // The account check first (DEC-105): the right place and the right identity, or the AI is never given the post.
      const verdict = await this.checkAccount(account, live, task, engine, request.channelId, request.hosts)
      if (verdict && !verdict.passed) checkStop = { message: verdict.message, ...(verdict.auth ? { auth: verdict.auth } : {}) }
      else {
        toolbox = new BrowserToolbox({
          withPage: (work) => task.withAgentControl(work),
          hosts: request.hosts,
          values: {},
          sleep: this.core.sleep,
          say: (line) => this.say(live, line),
          ask: (question) => this.ask(live, question),
          note: () => undefined,
          report: (result) => void (live.reported = result),
          signal: live.abort.signal,
          maxCalls: spec.maxCalls,
          // The other addresses the site gave the channel's place when the check opened it are the channel's page too.
          post: { authority: request.authority, minGapMs: POST_MIN_GAP_MS, now: () => this.core.clock.now().getTime(), places: this.placesFor(request.channelId, request.authority.content.destination) }
        })
        const said = await this.runEngine(live, engine, toolbox, 'agent.post', account.profileId ?? account.id, postMissionPrompt(request, this.core.clock.now().toISOString().slice(0, 10), verdict !== null), spec.timeoutMs, true)
        if (said.trim()) this.say(live, `The AI: ${said.trim().replace(/\s+/g, ' ').slice(0, 240)}`)
      }
    } catch (caught) {
      if (caught instanceof AiError && caught.kind === 'cancelled') ended = 'stopped'
      else if (caught instanceof AiError && caught.kind === 'timeout') ended = 'timeout'
      else {
        ended = 'error'
        error = caught instanceof TakeoverError || (caught instanceof ApiError && caught.code === 'browser_busy') ? BROWSER_BUSY : caught instanceof Error ? caught.message : String(caught)
      }
    } finally {
      // The engine has ended: nothing presses from here on, whatever is still looked at below.
      request.authority.seal()
      this.dropQuestion(live, 'The mission is over.')
    }
    // The control was pressed: the site may still be sending (a video uploads for minutes), and it does that in this very page. The application
    // looks at it until the site has finished, and only then lets the page go; whatever the AI reported meanwhile is a note and ends nothing.
    let sending: SendingWait | null = null
    try {
      if (request.authority.committed && live.run.status === 'running' && live.task) sending = await this.awaitSending(account, live, live.task, request)
    } finally {
      // A site that still sends when the time is up keeps its page: closing it would end the upload. Everything else is closed with the mission.
      if (sending?.state === 'still_sending' && live.run.status === 'running') this.leaveOpen(account, live)
      else await live.task?.close()
      live.end()
    }
    if (live.run.status !== 'running') ended = 'stopped' // the owner stopped it (its run was finished by `stop`)

    const committed = request.authority.committed
    const reported = live.reported ? { status: live.reported.status, reason: live.reported.reason } : null
    const observed: BrowserToolbox['observed'] = toolbox?.observed ?? { humanCheck: null, warning: null, required: null, topic: null }
    if (live.run.status === 'running') {
      if (checkStop) this.finish(live, 'needs_owner', checkStop.message)
      else if (sending?.state === 'still_sending') this.finish(live, 'needs_owner', stillSendingWords(sending.boundMs))
      else if (committed) this.finish(live, 'done', 'The AI pressed the button that publishes. The application is checking that the text is on the site.')
      else if (ended === 'timeout') this.finish(live, 'needs_owner', 'The AI did not finish in a quarter of an hour and was stopped. Nothing was published.')
      else if (ended === 'error') this.finish(live, 'failed', `The AI stopped because of an error: ${error}`)
      else this.finish(live, reported?.status === 'failed' ? 'failed' : 'needs_owner', reported?.reason || 'The AI did not publish anything.')
    }
    // The AI's own words are shown to the owner in the run; the log keeps a fixed phrase and the status it reported.
    this.core.log.info('accounts', `The AI ${committed ? 'pressed the button that publishes' : 'did not publish'} for ${account.label}${reported ? ` (it reported "${reported.status}")` : ''}.`)
    if (toolbox?.submitDiag) {
      this.core.log.info('send', `Submit diagnostics (${account.label}): ${toolbox.submitDiag}`)
    }
    return { ended, committed, reported, humanCheck: observed.humanCheck, warning: observed.warning, required: observed.required, topic: observed.topic, ...(observed.location ? { location: observed.location } : {}), error, steps: toolbox?.steps ?? null, ...(checkStop ? { accountCheck: checkStop } : {}), ...(sending ? { sending: { state: sending.state, waitedMs: sending.waitedMs, boundMs: sending.boundMs } } : {}) }
  }

  /**
   * The wait after the press that publishes: looks at the mission's own page, every few seconds, until the site has finished sending, and says so in
   * the run meanwhile. It reads only; the owner's Stop ends it (the run is then finished by `stop`, and its window closed).
   */
  private async awaitSending(account: Account, live: Live, task: AgentTask, request: PostMissionRequest): Promise<SendingWait> {
    const { content } = request.authority
    const video = hasVideo(content)
    const needle = sendingNeedle(content)
    const site = request.hosts[0] ?? account.platform
    let told = false
    const wait = await waitForSending({
      look: () => task.withAgentControl((page) => lookAtSending(page, needle)),
      sleep: this.core.sleep,
      signal: live.abort.signal,
      boundMs: video ? SENDING_BOUND_VIDEO_MS : SENDING_BOUND_MS,
      waiting: (waitedMs) => {
        if (live.run.status !== 'running') return
        const line = waitingWords(site, video)
        // One line in the run's steps; the time that passed is shown in the summary, which is replaced at every look.
        if (!told) this.say(live, line)
        told = true
        live.run.summary = `${line} ${elapsedWords(waitedMs)}`
        this.core.events.changed('accounts')
      }
    })
    this.core.log.info('send', `After the press the application waited ${Math.round(wait.waitedMs / 1000)} s for ${site} to finish sending (${wait.state}${wait.signs.length > 0 ? `: ${wait.signs.join(', ')}` : ''}).`, request.channelId)
    return wait
  }

  /**
   * Leaves the mission's page and window as they are, shown to the owner, because the site is still sending in it. The page stays the session's
   * task, so nothing leaks: it is closed by the next mission that acts on the account, when the account's browser is let go of, or by the owner.
   */
  private leaveOpen(account: Account, live: Live): void {
    const task = live.task
    if (!task) return
    live.task = null
    this.leftOpen.set(account.id, task)
    void task.show('still sending the post: left open so it can finish').catch(() => undefined)
  }

  /** Closes the page an earlier publication of the account was left to finish in: the next mission that acts has the account to itself. */
  private async closeLeftOpen(accountId: string): Promise<void> {
    const left = this.leftOpen.get(accountId)
    if (!left) return
    this.leftOpen.delete(accountId)
    await left.close().catch(() => undefined)
  }

  /**
   * The account check alone, on the owner's press of "Check the account now" on the channel's page (DEC-105): the step a mission begins with, in a window
   * of its own as a mission's, and no mission after it: nothing is published. A pass of the last half hour is not taken on trust, since the owner asked
   * for a check now. It acts on the account (it may sign in, switch the profile or erase the site's data), so it runs alone on the account, as every
   * mission that acts does; the browser is left as the check left it. Resolves when the check is over; how it went is the channel's last check and the
   * run's summary. Stopped like any run: from the AI activity panel while the AI reads the page, or with the account's Stop.
   */
  async checkNow(channelId: unknown): Promise<void> {
    const checks = this.checks
    if (!checks) throw new ApiError('not_supported', 'The account check is not available in this build.')
    const channel = found(() => this.core.repos.channel(String(channelId)), 'The channel')
    const account = this.accounts.account(channel.accountId)
    const refusal = checks.cannotCheckNow(channel, account)
    if (refusal) throw new ApiError('not_supported', refusal)
    const engine = await this.readyEngine(account, 'act')
    const spec = MISSIONS.check
    const live = this.newLive(account.id, 'check', channel.id)
    // The engine check above awaited: another start may have taken the account meanwhile. The looks running there give way to the owner's check.
    await this.claim(account, live, { queue: false })
    const hosts = checks.hostsOf(channel)
    this.core.log.info('accounts', `The AI started to ${spec.doing} ${account.label} on ${hosts[0] ?? 'the platform'} (${engine.label}).`)
    this.core.events.changed('accounts')
    let kept = false
    try {
      const task = await this.openTask(account, live, 'agent-check', `the AI is checking the account of ${channel.target}`)
      const verdict = await this.checkAccount(account, live, task, engine, channel.id, hosts, true)
      kept = verdict !== null
      if (verdict && live.run.status === 'running') this.finish(live, verdict.passed ? 'done' : 'needs_owner', verdict.passed ? (checks.view(channel.id).lastCheck?.result ?? CHECK_PASSED) : verdict.message)
    } catch (caught) {
      if (live.run.status === 'running') {
        if (caught instanceof AiError && caught.kind === 'cancelled') this.finish(live, 'stopped', CHECK_STOPPED)
        else if (caught instanceof TakeoverError || (caught instanceof ApiError && caught.code === 'browser_busy')) this.finish(live, 'needs_owner', BROWSER_BUSY)
        else this.finish(live, 'failed', `The account check stopped because of an error: ${caught instanceof Error ? caught.message : String(caught)}`)
      }
    } finally {
      live.end()
    }
    if (kept) return
    // A check that ended without a verdict (stopped, the browser taken, an error) leaves the channel's last check as it was: the log keeps why, and the
    // press is answered in words. A verdict is logged by the check itself.
    this.core.log.info('accounts', `The account check of ${channel.target} on ${account.label} ended without a verdict: ${live.run.summary}`, channel.id)
    throw new ApiError(live.run.status === 'stopped' ? 'cancelled' : 'check_failed', live.run.summary)
  }

  /** The other addresses of the place a mission goes to, when it is the channel's own (DEC-105); none without a channel. */
  private placesFor(channelId: string | undefined, destination: string): string[] {
    return channelId && this.checks ? this.checks.placesFor(channelId, destination) : []
  }

  /**
   * The account check before a mission in the account's browser (DEC-105), on the mission's own page: null when the mission is about no channel. Its look
   * is a run of the AI of its own, with the check's six tools, quiet and held to the application's tools like a publication.
   */
  private async checkAccount(account: Account, live: Live, task: AgentTask, engine: AiEngine, channelId: string | undefined, hosts: string[], fresh = false): Promise<AccountCheckVerdict | null> {
    if (!channelId || !this.checks) return null
    return this.checks.check({
      account,
      channelId,
      hosts,
      task,
      fresh,
      signal: live.abort.signal,
      say: (line) => this.say(live, line),
      look: async (setup, prompt) => {
        const toolbox = new BrowserToolbox({
          withPage: (work) => task.withAgentControl(work),
          hosts,
          values: {},
          sleep: this.core.sleep,
          say: (line) => this.say(live, line),
          ask: async () => 'Nobody can be asked in this check.',
          note: () => undefined,
          report: () => undefined,
          signal: live.abort.signal,
          maxCalls: ACCOUNT_CHECK_MAX_CALLS,
          check: setup
        })
        await this.runEngine(live, engine, toolbox, 'agent.accountCheck', account.profileId ?? account.id, prompt, ACCOUNT_CHECK_TIMEOUT_MS, true)
      }
    })
  }

  /**
   * What a look at a channel needs (DEC-042): an account that is signed in, room on it (`assertRoomToLook`: a look the schedule started runs alone), and
   * an engine that can work the browser.
   */
  private async watchPrerequisites(account: Account, scheduled: boolean): Promise<AiEngine> {
    if (account.status !== 'ready') throw new ApiError('not_ready', `${account.label} is not signed in, so its channels are not watched. Sign in first.`)
    return this.readyEngine(account, scheduled ? 'scheduled look' : 'look')
  }

  async watchReady(accountId: string, options: { scheduled?: boolean } = {}): Promise<AgentReadiness> {
    return readiness(() => this.watchPrerequisites(this.accounts.account(accountId), options.scheduled === true))
  }

  /**
   * One look at one channel, worked by the AI in the account's browser (DEC-042). Only the monitor's watch flow calls this. The AI only reads: its toolbox
   * has no tool that clicks, types or runs a script, and the posts it records go to the flow's own recorder as findings. Like `run` it resolves when
   * the mission is over. It throws (an ApiError) when the check cannot start: the account is busy, signed out or has no engine that can work the browser.
   * Whether the check counts as made is the flow's decision: what the AI said is only a note.
   */
  async watch(request: WatchMissionRequest): Promise<WatchOutcome> {
    const account = this.accounts.account(request.accountId)
    const scheduled = request.scheduled === true
    const engine = await this.watchPrerequisites(account, scheduled)
    const setup = { watch: { places: request.brief.places.map((place) => place.url), record: request.record, recordStats: request.recordStats, recordBody: request.recordBody, numbers: request.numbers, people: request.people, maxFindings: WATCH_MAX_FINDINGS, minGapMs: WATCH_MIN_GAP_MS, now: () => this.core.clock.now().getTime() } }
    // A reading of people is named in the AI panel by what it reads; the other looks keep the name they had.
    const reading = request.people ? (request.people.kind === 'followers' ? `Reading who follows ${request.brief.channelTarget}` : `Reading who liked the posts of ${request.brief.channelTarget}`) : undefined
    const title = request.people ? `the AI is ${(reading as string).replace(/^R/, 'r')}` : request.numbers ? `the AI is reading the numbers under your posts in ${request.brief.channelTarget}` : `the AI is looking at ${request.brief.channelTarget}`
    // The account check (DEC-105) comes before every look that reads the owner's own place; the flow that asks for the look says whether it does.
    return this.look('watch', account, engine, { channelId: request.channelId, scheduled, checkAccount: request.checkAccount === true, maxCalls: request.brief.maxCalls, title, ...(reading ? { aiTitle: reading } : {}), subject: account.profileId ?? account.id, hosts: request.hosts, prompt: watchMissionPrompt(request.brief, this.core.clock.now()), setup })
  }

  /** What a search for trends needs (REQ-004): an account that is signed in, no run going on it, and an engine that can work the browser. */
  private async researchPrerequisites(account: Account): Promise<AiEngine> {
    if (account.status !== 'ready') throw new ApiError('not_ready', `${account.label} is not signed in, so its browser cannot search for trends. Sign in first.`)
    // A search for trends is always the owner's press (the quick-post helper), so it may run beside the owner's other looks.
    return this.readyEngine(account, 'look')
  }

  async researchReady(accountId: string): Promise<AgentReadiness> {
    return readiness(() => this.researchPrerequisites(this.accounts.account(accountId)))
  }

  /**
   * One search for what the platform's people talk about, worked by the AI in the account's browser for the owner who is writing a post (REQ-004). Only the
   * quick-post helper calls this, on the owner's press. The AI only reads, with the very tools of a watch mission but for the record of topics, which go to
   * the helper's own list and are stored nowhere. Like `watch` it resolves when the mission is over and throws (an ApiError) when it cannot start.
   */
  async research(request: ResearchMissionRequest): Promise<ResearchOutcome> {
    const account = this.accounts.account(request.accountId)
    const engine = await this.researchPrerequisites(account)
    const research: ResearchSetup = { places: request.brief.places.map((place) => place.url), record: request.record, maxTopics: RESEARCH_MAX_TOPICS, minGapMs: RESEARCH_MIN_GAP_MS, now: () => this.core.clock.now().getTime() }
    return this.look('research', account, engine, { title: 'the AI is searching for what people talk about', subject: request.subject, hosts: request.hosts, prompt: researchMissionPrompt(request.brief, this.core.clock.now()), setup: { research } })
  }

  /**
   * A mission that only looks (a watch, a research): the AI has the six reading tools, nobody can be asked anything, and the run ends in a way the caller can
   * tell apart (finished, stopped, timeout, error, busy). Whether it counts as made is the caller's decision: what the AI said is only a note.
   */
  private async look(
    kind: 'watch' | 'research',
    account: Account,
    engine: AiEngine,
    options: { channelId?: string; scheduled?: boolean; checkAccount?: boolean; title: string; aiTitle?: string; subject: string; hosts: string[]; prompt: string; maxCalls?: number; setup: { watch: WatchSetup } | { research: ResearchSetup } }
  ): Promise<WatchOutcome> {
    const spec = MISSIONS[kind]
    const words = LOOKS[kind]
    const scheduled = options.scheduled === true
    const live = this.newLive(account.id, kind, options.channelId)
    // The engine check before awaited: another start may have taken the account, or the last place beside its looks, meanwhile.
    this.assertRoomToLook(account, scheduled)
    this.claimLook(account, live)
    let ended: WatchOutcome['ended'] = 'finished'
    let error: string | null = null
    let toolbox: BrowserToolbox | null = null
    let lastWords = ''
    let checkStop: AccountCheckStop | null = null
    try {
      this.core.log.info('accounts', `The AI started to ${spec.doing} ${account.label} on ${options.hosts[0] ?? 'the platform'} (${engine.label}).`)
      this.core.events.changed('accounts')
      const task = await this.openTask(account, live, `agent-${kind}`, options.title)
      const verdict = options.checkAccount ? await this.checkAccount(account, live, task, engine, options.channelId, options.hosts) : null
      if (verdict && !verdict.passed) throw new CheckStopped({ message: verdict.message, ...(verdict.auth ? { auth: verdict.auth } : {}) })
      toolbox = new BrowserToolbox({
        withPage: (work) => task.withAgentControl(work),
        hosts: options.hosts,
        values: {},
        sleep: this.core.sleep,
        say: (line) => this.say(live, line),
        ask: async () => 'Nobody can be asked in this mission.',
        note: () => undefined,
        report: (result) => void (live.reported = result),
        signal: live.abort.signal,
        maxCalls: options.maxCalls ?? spec.maxCalls,
        rhythm: this.rhythmOf(account.id),
        ...options.setup
      })
      const said = await this.runEngine(live, engine, toolbox, `agent.${kind}`, options.subject, options.prompt, spec.timeoutMs, true, options.aiTitle)
      lastWords = said.trim().replace(/\s+/g, ' ').slice(0, LAST_WORDS_MAX)
      if (lastWords) this.say(live, `The AI: ${lastWords.slice(0, 240)}`)
    } catch (caught) {
      if (caught instanceof CheckStopped) checkStop = caught.stop
      else if (caught instanceof AiError && caught.kind === 'cancelled') ended = 'stopped'
      else if (caught instanceof AiError && caught.kind === 'timeout') ended = 'timeout'
      else if (caught instanceof TakeoverError || (caught instanceof ApiError && caught.code === 'browser_busy')) ended = 'busy'
      else {
        ended = 'error'
        error = caught instanceof Error ? caught.message : String(caught)
      }
    } finally {
      this.dropQuestion(live, 'The check is over.')
      await live.task?.close()
      live.end()
    }
    if (toolbox?.watchPaused) ended = 'busy'
    if (live.run.status !== 'running') ended = 'stopped' // the owner stopped it (its run was finished by `stop`)
    // Stopped so that the owner's post or task could start: not tried, nobody's fault, and the schedule tries it again.
    if (live.gaveWay) ended = 'busy'

    // A check that stopped the look stands for the AI's report: the callers that know nothing of the check say "needs you" with its words.
    if (checkStop && live.run.status === 'running') live.reported = { status: 'needs_owner', reason: checkStop.message }
    const reported = live.reported ? { status: live.reported.status, reason: live.reported.reason } : null
    // A look that ended by itself without saying how it went: the log keeps how far it got and its last words, never what the pages said, so the next
    // look is not a guess (the owner saw this end six times in a row with nothing to go on).
    if (ended === 'finished' && !reported && live.run.status === 'running') this.logUnreported(account, live, toolbox, lastWords, words.did)
    if (live.run.status === 'running') {
      if (ended === 'busy') this.finish(live, 'stopped', words.busy)
      else if (ended === 'timeout') this.finish(live, 'failed', words.timeout)
      else if (ended === 'error') this.finish(live, 'failed', `The AI stopped because of an error: ${error}`)
      else this.finish(live, reported?.status ?? 'failed', reported?.reason || 'The AI ended without saying how it went.')
    }
    this.core.log.info('accounts', `${words.did} ${account.label}${reported ? ` (it reported "${reported.status}")` : ''}.`)
    return { ended, reported, humanCheck: toolbox?.observed.humanCheck ?? null, error, said: lastWords, outOfCalls: toolbox?.progress.outOfCalls ?? false, ...(toolbox?.observed.warning ? { warning: toolbox.observed.warning } : {}), ...(checkStop ? { account: checkStop } : {}) }
  }

  /** One line in the log for a look that ended without its report: the calls it made, what it recorded, the last page it was on and what it said last. */
  private logUnreported(account: Account, live: Live, toolbox: BrowserToolbox | null, lastWords: string, did: string): void {
    const progress = toolbox?.progress
    const where = progress?.address ? `${displayAddress(progress.address)}${progress.title ? ` ("${progress.title.replace(/\s+/g, ' ').slice(0, 80)}")` : ''}` : 'no page at all'
    const calls = progress ? `${progress.calls} tool call${progress.calls === 1 ? '' : 's'}, ${progress.recorded} post${progress.recorded === 1 ? '' : 's'} recorded` : 'no tool called'
    this.core.log.warn('accounts', `${did} ${account.label} ended without a report after ${calls}. The last page: ${where}. The AI's last words: ${lastWords ? `"${lastWords}"` : 'none'}.`, live.run.channelId)
  }

  /**
   * Checks what a registration needs and gathers everything but the password; the returned function reads the password from the vault (the
   * keychain is asked there and nowhere else) and completes the mission. That the password is saved is a lookup in the vault file.
   */
  private signUpMission(account: Account): () => Promise<Mission> {
    if (!account.email) throw new ApiError('no_email', `${account.label} has no e-mail yet. Add the e-mail address of the account first.`)
    if (!this.vault.has(account)) throw new ApiError('no_password', `No password is saved for ${account.label}. Save the password the account should have first.`)
    const email = account.email
    const target = this.accounts.signUpTarget(account)
    const platform = presetFor(account.platform)?.label ?? account.platform

    const profile = this.profiles.approved(account)

    const facts = this.contextFacts(account, platform)
    facts.push(...profileFacts(profile))
    facts.push('Use the same e-mail address and password everywhere. Do not tick optional boxes about ads, newsletters or contacts; tick only what the site requires to continue.')
    const files = this.pictureFiles(account, profile)
    const lessons = this.lessons.forPlatform(account.platform).map((l) => l.rule)

    return async () => {
      const password = await this.vault.password(account)
      if (password === null) throw new ApiError('no_password', `No password is saved for ${account.label}. Save the password the account should have first.`)
      const values: Mission['values'] = {
        EMAIL: { value: email, describe: 'the e-mail address of the account (use it wherever the site asks for an e-mail address or login)', secret: false },
        PASSWORD: { value: password, describe: 'the password of the account', secret: true },
        USERNAME: { value: profile.username, describe: 'the user name the account should have, if the site asks for one', secret: false }
      }
      return {
        goal: `Create a new account on ${platform} for the owner, with the profile below: fill in everything the site needs, and make sure the account exists and is signed in.`,
        facts,
        startUrl: target.url,
        hosts: target.hosts,
        values,
        files,
        lessons
      }
    }
  }

  /**
   * Signing in to an account that has no credentials of its own (DEC-027): Threads through its Instagram account. Everything but the
   * password is gathered here; the returned function reads the Instagram password from the vault for this one mission. The password is bound
   * to the hosts of the Instagram account's platform: the toolbox refuses to type it on any other page, Threads' own included.
   */
  private signInMission(account: Account): () => Promise<Mission> {
    if (!account.signsInVia) {
      const wanted = presetFor(account.platform)?.signsInWith
      // An account made before the platform signed in through another one has no link yet: the way on is to choose the account, not a password.
      if (wanted) throw new ApiError('no_via', `${account.label} signs in through a ${presetFor(wanted)?.label ?? wanted} account, and none is chosen yet. Choose it in the account first.`)
      throw new ApiError('invalid_input', `${account.label} has credentials of its own: sign in with its saved password, or in its browser.`)
    }
    const via = this.accounts.account(account.signsInVia)
    const login = via.loginName ?? via.email
    const viaPlatform = presetFor(via.platform)?.label ?? via.platform
    if (!login) throw new ApiError('no_email', `${via.label} has no login name or e-mail yet. ${account.label} signs in through it, so add that to ${via.label} first.`)
    if (!this.vault.has(via)) throw new ApiError('no_password', `No password is saved for ${via.label}. ${account.label} signs in through it, so save its password first.`)
    const target = this.accounts.signInTarget(account)
    const viaHosts = this.accounts.signInTarget(via).hosts
    const platform = presetFor(account.platform)?.label ?? account.platform
    const hosts = [...new Set([...target.hosts, ...viaHosts])]

    return async () => {
      const password = await this.vault.password(via)
      if (password === null) throw new ApiError('no_password', `No password is saved for ${via.label}. ${account.label} signs in through it, so save its password first.`)
      return {
        goal: `Sign in to ${platform} for the owner. ${platform} has no password of its own: it signs in through the owner's ${viaPlatform} account "${via.label}". Make sure ${platform} shows this account signed in.`,
        facts: [
          `${platform}'s sign-in page offers to continue with ${viaPlatform}; there is no ${platform} user name or password, and the owner is never asked for one.`,
          `The ${viaPlatform} account to use is "${via.label}"${via.identity ? `, signed in there as ${via.identity}` : ''}. Its login and its password are given as values below.`
        ],
        startUrl: target.url,
        hosts,
        values: {
          LOGIN: { value: login, describe: `the login of the ${viaPlatform} account (its user name or e-mail address), for ${viaPlatform}'s own sign-in page`, secret: false },
          PASSWORD: { value: password, describe: `the password of the ${viaPlatform} account; it is typed only on ${viaPlatform} pages (${viaHosts.join(', ')})`, secret: true, hosts: viaHosts }
        },
        lessons: this.lessons.forPlatform(account.platform).map((l) => l.rule),
        rules: [
          `On ${platform} take the way that continues with ${viaPlatform} (a button like "Continue with ${viaPlatform}" or "Log in with ${viaPlatform}"). Never take a way that asks for a ${platform} user name or password of its own.`,
          `You may go to the ${viaPlatform} sign-in pages (${viaHosts.join(', ')}) for this and nowhere else. On them sign in with {{LOGIN}} and {{PASSWORD}}, then approve what ${platform} asks, to continue as the account. If the page already offers "Continue as <name>" for the right account, use that.`,
          `{{PASSWORD}} goes only into a password field of a ${viaPlatform} page: the application refuses it anywhere else.`,
          'Change nothing in the account: no profile, privacy or security setting, and post nothing.',
          `The mission is done when ${platform} shows the account signed in (its feed, its profile or its menu), not when a button was pressed.`
        ]
      }
    }
  }

  /** The profile of an account that is already signed in: the about-text, the place, the website and the picture (DEC-019). */
  private profileMission(account: Account): Mission {
    const profile = this.profiles.approved(account)
    const target = this.accounts.signInTarget(account)
    const platform = presetFor(account.platform)?.label ?? account.platform
    const facts = this.contextFacts(account, platform)
    facts.push(...profileFacts(profile))
    return {
      goal: `The account on ${platform} already exists and is signed in. Find where this site lets the account edit its own profile (look for it yourself: the avatar or the account menu, "Profile", "Edit profile", "Settings", "Account"; no address is given) and fill in every profile field the site has from the profile below: the display name, the first and last name, the about-text (bio, description, headline), the place, the website, the birthday, the gender and the picture.`,
      facts,
      startUrl: target.url,
      hosts: target.hosts,
      values: {},
      files: this.pictureFiles(account, profile),
      lessons: this.lessons.forPlatform(account.platform).map((l) => l.rule),
      rules: [
        'Change only the profile fields named in the facts. Do not change the e-mail address, the password, the user name or any privacy or security setting.',
        'If the site shows a sign-in page instead of the account, the account is not signed in: report needs_owner and say so.',
        'Every site keeps its profile in another place and names the fields differently (bio, about, description, headline, location, link, avatar, photo): match each value of the profile to the site\'s field by its meaning, and put a value only where it fits.',
        'The picture goes through browser_upload into a file input of the page (listed as input:file, even when the site hides it behind a button). Never click a photo button that opens a file chooser.',
        'A field the site does not have is skipped without a word; do not hunt for it. Save the profile if the site has a save button, then open the public profile page again and confirm the values are shown. Record what you filled with note_value.'
      ]
    }
  }

  /** What the owner knows about the account, the role and the product: the strategy the profile serves. */
  private contextFacts(account: Account, platform: string): string[] {
    const facts = [`The account is called "${account.label}" by the owner. It is used on ${platform}.`]
    if (account.role) facts.push(`It speaks as "${account.role.name}": ${account.role.voice}`)
    if (account.productId) {
      const product = found(() => this.core.repos.product(account.productId as string), 'The product')
      facts.push(`It is first used to promote "${product.name}"${product.websiteUrl ? ` (${product.websiteUrl})` : ''}.${product.description ? ` ${product.description.slice(0, MAX_FACT)}` : ''}`)
    }
    return facts
  }

  /** The picture (and optional wide cover banner) of the profile: the AI uploads by logical key and never sees disk paths. */
  private pageMediaFiles(profile: Profile): Mission['files'] {
    const files: NonNullable<Mission['files']> = {}
    const picturePath = profile.hasPicture ? this.profiles.pictureFile(profile.id) : null
    if (picturePath) {
      const kb = sizeInKb(picturePath)
      files.PICTURE = {
        path: picturePath,
        describe: `the profile avatar/picture the owner approved${kb ? ` (${kb} KB)` : ''} (upload it where the site asks for a profile photo or avatar; when the site limits the size, upload it with shrink_to_kb)`
      }
    }
    const coverPath = profile.hasCover ? this.profiles.coverFile(profile.id) : null
    if (coverPath) {
      const kb = sizeInKb(coverPath)
      files.COVER = {
        path: coverPath,
        describe: `the wide Page cover banner the owner approved${kb ? ` (${kb} KB)` : ''} (upload it where the site asks for a cover photo or header banner; when the site limits the size, upload it with shrink_to_kb)`
      }
    }
    return Object.keys(files).length > 0 ? files : undefined
  }

  /** The picture of the profile, when there is one: the AI uploads it by name and never sees a path. */
  private pictureFiles(_account: Account, profile: Profile): Mission['files'] {
    return this.pageMediaFiles(profile)
  }

  private async drive(account: Account, live: Live, mission: Mission, engine: AiEngine, kind: AgentTaskKind): Promise<void> {
    const bridge = this.core.agentBridge
    if (!bridge) {
      this.finish(live, 'failed', 'The AI browser agent is not available in this build.')
      return live.end()
    }
    const session = this.core.browser.session(account)
    const join = mission.join
    // The owner may use a sign-in or sign-out page of the same session in a window of their own (DEC-038): a join is made by the account that was
    // signed in when the mission began, or by nobody.
    const startedAt = session.identityEpoch()
    // Smaller copies of a picture, for a site that limits its size; they are removed when the mission ends.
    const shrunkDir = pathJoin(this.core.dataDir, 'shrunk', account.id)
    // The other addresses of the community's place (DEC-105) are filled in after the account check, which may learn one, and before the AI's first call.
    const places: string[] = []
    const toolbox = new BrowserToolbox({
      // Each call holds the mission's page only for itself, so an explicit Take control can come between two calls.
      withPage: (work) => this.taskOf(live).withAgentControl(work),
      hosts: mission.hosts,
      values: mission.values,
      files: mission.files,
      sleep: this.core.sleep,
      say: (line) => this.say(live, line),
      ask: (question) => this.ask(live, question),
      note: (label, value) => this.note(live, label, value),
      remember: (rule, scope) => this.remember(account, live, rule, scope),
      shrink: this.core.imageShrinker ? (path, maxBytes) => this.core.imageShrinker!.shrink(path, maxBytes, shrunkDir) : undefined,
      report: (result) => void (live.reported = result),
      signal: live.abort.signal,
      // A join mission has its own seven tools, one allowed click and a pause between actions; the others are as they were.
      ...(join ? { maxCalls: MISSIONS[kind].maxCalls, join: { community: join.community, destination: join.destination, minGapMs: JOIN_MIN_GAP_MS, now: () => this.core.clock.now().getTime(), sessionMoved: () => session.identityEpoch() !== startedAt, places } } : {})
    })
    try {
      if (join) {
        // The account check (DEC-105): a join is made by the identity the channel's account acts as, or not at all.
        const verdict = await this.checkAccount(account, live, this.taskOf(live), engine, join.channelId, mission.hosts)
        if (verdict && !verdict.passed) return this.finish(live, 'needs_owner', verdict.message)
        places.push(...this.placesFor(join.channelId, join.destination))
      }
      const today = this.core.clock.now().toISOString().slice(0, 10)
      // A join mission is quiet for every engine, and held to the application's tools alone when the engine can be, like a publication.
      const said = await this.runEngine(live, engine, toolbox, `agent.${kind}`, account.profileId ?? account.id, join ? joinMissionPrompt(join, today) : missionPrompt(mission, today), MISSIONS[kind].timeoutMs, join !== undefined)
      if (live.run.status !== 'running') return // stopped by the owner while the engine was ending
      if (said.trim()) this.say(live, `The AI: ${said.trim().replace(/\s+/g, ' ').slice(0, 240)}`)
      if (join) await this.concludeJoin(account, live, join, toolbox.joinPressed)
      else await this.conclude(account, live, kind)
    } catch (error) {
      if (live.run.status !== 'running') return
      if (error instanceof AiError && error.kind === 'cancelled') return this.finish(live, 'stopped', 'The AI was stopped.')
      if (error instanceof AiError && error.kind === 'timeout') {
        if (join) {
          // A join that was pressed may have worked before the AI ran out of time: what the account is now is for the application to read.
          try {
            return await this.concludeJoin(account, live, join, toolbox.joinPressed, true)
          } catch {
            return this.finish(live, 'needs_owner', JOIN_TIMED_OUT)
          }
        }
        return this.finish(live, 'needs_owner', 'The AI did not finish in half an hour and was stopped. Its window is closed: open the browser to continue yourself.')
      }
      if (error instanceof TakeoverError || (error instanceof ApiError && error.code === 'browser_busy')) return this.finish(live, 'needs_owner', BROWSER_BUSY)
      const reason = error instanceof Error ? error.message : String(error)
      this.core.log.warn('accounts', `The AI could not ${MISSIONS[kind].doing} ${account.label}: ${reason}`)
      this.finish(live, 'failed', `The AI stopped because of an error: ${reason}`)
    } finally {
      this.dropQuestion(live, 'The mission is over.')
      await live.task?.close()
      live.end()
      await rm(shrunkDir, { recursive: true, force: true })
    }
  }

  /**
   * Offers the toolbox to the engine, lets the engine work the mission, and closes the tools again, however it ends. Resolves with what the engine said last.
   * A mission that publishes or reads pages of strangers (`strangers`) is quiet for every engine, and held to the application's tools alone when the engine can be.
   */
  private async runEngine(live: Live, engine: AiEngine, toolbox: BrowserToolbox, label: string, subject: string, prompt: string, timeoutMs: number, strangers = false, title?: string): Promise<string> {
    const bridge = this.core.agentBridge
    if (!bridge) throw new ApiError('no_agent_bridge', 'The AI browser agent is not available in this build.')
    const opened = await bridge.open(toolbox)
    try {
      return await engine.run({ label, subject, prompt, ...(title ? { title } : {}), agent: { server: SERVER_NAME, launch: opened.launch, ...(strangers ? { quiet: true } : {}), ...(strangers && engine.confinesAgent === true ? { confined: true } : {}) }, timeoutMs }, { signal: live.abort.signal })
    } finally {
      opened.close()
    }
  }

  /**
   * The engine of a join mission has ended. The AI's word counts for nothing here: when the join was pressed (or the AI says it is done)
   * the application reads from Reddit whether the account is a member now, once more after a short wait when the AI says it is done (the
   * page of the community is not instant). Only that read makes the run done, and the channel is then assessed again so that every row of
   * its table is current. When the AI stopped for a person (a sign-in, a request to join, a gate) before anything was pressed, nothing is
   * read: the page where the person continues is not loaded over. What the AI said is shown to the owner as the AI's, the log keeps a
   * fixed phrase and the status.
   */
  private async concludeJoin(account: Account, live: Live, join: NonNullable<Mission['join']>, pressed: boolean, timedOut = false): Promise<void> {
    const reported = live.reported
    const says = (fallback: string): string => (reported?.reason ? `The AI says: ${reported.reason}` : fallback)
    let state: Membership | string | null = null
    if (pressed || reported?.status === 'done') {
      state = await this.tryMembership(join.channelId)
      if (typeof state !== 'string' && state.member !== true && reported?.status === 'done') {
        await this.core.sleep(JOIN_RECHECK_MS)
        state = await this.tryMembership(join.channelId)
      }
    }
    if (live.run.status !== 'running') return
    if (state !== null && typeof state !== 'string' && state.member === true) {
      this.core.log.info('accounts', `The AI joined ${join.community} with ${account.label}.`)
      this.finish(live, 'done', `Joined ${join.community}. The channel is being assessed again.`)
      await this.assessAfterJoin(join.channelId)
      return
    }
    if (reported) this.core.log.info('accounts', `The AI stopped on ${account.label} (it reported "${reported.status}").`)
    if (reported?.status === 'needs_owner') return this.finish(live, 'needs_owner', says('The AI needs you.'))
    if (reported?.status === 'failed') return this.finish(live, 'failed', says('The AI could not join.'))
    if (typeof state === 'string') {
      return this.finish(live, 'needs_owner', `The AI has finished, but the application could not check whether ${account.label} joined (${state}). Assess the channel to see.`)
    }
    if (timedOut) return this.finish(live, 'needs_owner', JOIN_TIMED_OUT)
    const why = reported ? 'The AI says it is done, but Reddit does not show this account as a member yet.' : 'The AI stopped without joining.'
    this.finish(live, 'needs_owner', `${why} Join in the account's browser, then assess the channel again.`)
  }

  /** What the account is now, or the reason it could not be read (in the connector's own safe words). */
  private async tryMembership(channelId: string): Promise<Membership | string> {
    try {
      return await this.membershipOf(channelId)
    } catch (error) {
      return error instanceof Error ? error.message.slice(0, 160) : 'unknown error'
    }
  }

  private async membershipOf(channelId: string): Promise<Membership> {
    const { connector, ctx } = this.core.connectorContext(channelId)
    if (!connector.membership) throw new ApiError('not_supported', 'This platform cannot tell whether an account has joined.')
    return connector.membership(ctx)
  }

  /** Best effort: the join is done whether or not the assessment that follows it works (the owner can press Assess again). */
  private async assessAfterJoin(channelId: string): Promise<void> {
    try {
      await this.channels.assess(channelId)
    } catch (error) {
      this.core.log.warn('accounts', `The community was joined, but the channel could not be assessed again: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  /** The engine has ended: the site's own answer decides whether the account exists, whatever the AI said. */
  private async conclude(account: Account, live: Live, kind: AgentTaskKind): Promise<void> {
    const reported = live.reported
    // The AI stopped for something only a person can do: the page is where the person continues, so nothing is loaded over it
    // (the check opens another page) and nothing is signed in on the side.
    if (reported?.status === 'needs_owner') {
      this.core.log.info('accounts', `The AI stopped on ${account.label}: ${reported.reason}`)
      return this.finish(live, 'needs_owner', reported.reason || 'The AI needs you.')
    }
    // Creating or filling a Facebook Page leaves the Page open in the personal Facebook browser so the owner can inspect it without navigating away.
    if (kind === 'create_page' || kind === 'fill_page') {
      const isCreate = kind === 'create_page'
      if (reported?.status === 'done') {
        this.core.log.info('accounts', `The AI ${isCreate ? 'created' : 'filled in'} a Facebook Page using ${account.label}.`)
        return this.finish(
          live,
          'done',
          reported.reason ||
            (isCreate
              ? 'The Facebook Page was created. Open the Facebook browser to check it, then continue the steps below to get its Page access token.'
              : 'The Facebook Page details were updated. Open the Facebook browser to review the Page.')
        )
      }
      if (reported) {
        this.core.log.info('accounts', `The AI stopped on ${account.label}: ${reported.reason}`)
        return this.finish(live, reported.status, reported.reason || (isCreate ? 'The AI could not finish creating the Page.' : 'The AI could not finish updating the Page.'))
      }
      return this.finish(
        live,
        'needs_owner',
        isCreate
          ? 'The AI ended without confirming the new Page. Open the Facebook browser to check or finish creating the Page.'
          : 'The AI ended without confirming the Page updates. Open the Facebook browser to check the Page.'
      )
    }
    // `signInAgain: false`: the check is part of this mission, it must not start the automatic sign-in with the saved password.
    const checked = await this.accounts.checkLogin(account.id, { signInAgain: false })
    if (live.run.status !== 'running') return
    if (checked.status === 'ready') {
      if (kind === 'profile') {
        this.core.log.info('accounts', `The AI filled in the profile of ${account.label}.`)
        return this.finish(live, 'done', 'The profile was filled in. Open the account browser to look at it.')
      }
      if (kind === 'signin') {
        this.core.log.info('accounts', `The AI signed in to ${account.label}${checked.identity ? ` as ${checked.identity}` : ''}.`)
        return this.finish(live, 'done', checked.identity ? `Signed in as ${checked.identity}.` : 'Signed in.')
      }
      this.core.log.info('accounts', `The AI registered ${account.label}${checked.identity ? ` as ${checked.identity}` : ''}.`)
      return this.finish(live, 'done', checked.identity ? `The account was created and signed in as ${checked.identity}.` : 'The account was created and signed in.')
    }
    if (reported && reported.status !== 'done') {
      this.core.log.info('accounts', `The AI stopped on ${account.label}: ${reported.reason}`)
      return this.finish(live, reported.status, reported.reason || 'The AI could not finish.')
    }
    const why = checked.status === 'captcha' ? 'The site asks for a human check.' : reported ? 'The AI says it is done, but the site does not show a signed-in account yet (it may want a code from the e-mail).' : 'The AI ended without saying how it went, and the site does not show a signed-in account yet.'
    this.finish(live, 'needs_owner', `${why} Open the account browser, finish there, then check the sign-in.`)
  }

  /** The AI asks the owner something; resolves with the answer, rejects when the task is stopped. */
  private ask(live: Live, text: string): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      if (live.run.status !== 'running') return reject(new Error('The mission is over.'))
      live.answer = { resolve, reject }
      live.run.question = { text: text.slice(0, 500), askedAt: this.core.clock.now().toISOString() }
      live.run.summary = 'The AI needs you.'
      this.core.events.changed('accounts', 'attention')
    })
  }

  private dropQuestion(live: Live, why: string): void {
    live.run.question = null
    const pending = live.answer
    live.answer = null
    pending?.reject(new Error(why))
  }

  /** The AI keeps a rule from the owner's answer: it is stored, shown in the run with an Undo, and given to the next missions. */
  private remember(account: Account, live: Live, rule: string, scope: 'platform' | 'all'): { known: boolean } {
    const { lesson, known } = this.lessons.remember({ platform: scope === 'all' ? null : account.platform, rule, question: live.exchange?.question ?? '', answer: live.exchange?.answer ?? '' })
    if (live.run.status === 'running' && !live.run.learned.some((l) => l.id === lesson.id)) live.run.learned.push({ id: lesson.id, rule: lesson.rule })
    this.core.events.changed('accounts')
    return { known }
  }

  private note(live: Live, label: string, value: string): void {
    if (live.run.status !== 'running') return
    const existing = live.run.typed.find((t) => t.label === label)
    if (existing) existing.value = value
    else live.run.typed.push({ label, value })
  }

  private say(live: Live, line: string): void {
    if (live.run.status !== 'running') return
    live.run.lines.push(line)
    if (live.run.lines.length > MAX_LINES) live.run.lines.shift()
    live.run.summary = line
    this.core.events.changed('accounts')
  }

  private finish(live: Live, status: AgentRun['status'], summary: string): void {
    live.run.status = status
    live.run.summary = summary
    live.run.question = null
    live.run.finishedAt = this.core.clock.now().toISOString()
    // The window the AI worked in is closed with the mission: whatever the owner needs to continue they open themselves.
    void live.task?.close()
    // After a mission that acts, the schedule keeps its looks off the account for a few minutes: a look stopped for it does not start again at once.
    if (live.run.kind !== 'watch' && live.run.kind !== 'research') this.restUntil.set(live.run.accountId, this.core.clock.now().getTime() + LOOK_REST_MS)
    this.wake(live.run.accountId)
    this.core.events.changed('accounts', 'attention')
  }

  /** Gives the mission its own page and window (the owner watches the AI work in it; publishing brings it forward with focus so rich editors work natively). */
  private async openTask(account: Account, live: Live, owner: string, title?: string, focus = false): Promise<AgentTask> {
    const task = this.core.browser.session(account).task(owner)
    live.task = task
    await task.show(title, focus)
    return task
  }

  private taskOf(live: Live): AgentTask {
    if (!live.task) throw new Error('The mission has no page.')
    return live.task
  }
}

/** An address without its query and fragment: where the AI was, not what it searched for. */
function displayAddress(url: string): string {
  try {
    const parsed = new URL(url)
    return `${parsed.host}${parsed.pathname}`
  } catch {
    return url.slice(0, 120)
  }
}

/** The size of a file in kilobytes, or 0 when it cannot be read. */
function sizeInKb(path: string): number {
  try {
    return Math.max(1, Math.round(statSync(path).size / 1024))
  } catch {
    return 0
  }
}

/** The approved profile as facts for the AI: exactly what it types, and why the profile is what it is. */
function profileFacts(profile: Profile): string[] {
  const facts = ['THE PROFILE (the owner approved it; type exactly these values and never invent another detail):']
  if (profile.purpose) facts.push(`What the profile is for: ${profile.purpose}`)
  if (profile.kind === 'business') {
    facts.push('Profile type: Business / brand profile.')
    facts.push(`Brand / display name: ${profile.displayName}. Handle / user name: ${profile.username}.`)
  } else {
    facts.push(`First name: ${profile.firstName}. Last name: ${profile.lastName}. Display name: ${profile.displayName}. User name: ${profile.username}.`)
    facts.push(`Birth date: ${profile.birthDate} (day, month and year as the form asks). Gender: ${profile.gender}.`)
  }
  if (profile.place) facts.push(`Place: ${profile.place}.`)
  if (profile.about) facts.push(`About-text: ${profile.about}`)
  if (profile.website) facts.push(`Website: ${profile.website}`)
  return facts
}

/** What the run says while the application waits for the site after the press. */
const waitingWords = (site: string, video: boolean): string => `Waiting for ${site} to finish sending the post${video ? ' (video uploads take a while)' : ''}…`

/** The time waited, as the run shows it: "12 s", "2 min 5 s". */
function elapsedWords(ms: number): string {
  const seconds = Math.round(ms / 1000)
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`
}

const CHECK_STOPPED = 'You stopped the account check. Nothing more was done in the account\'s browser.'

/** The account check stopped a look before the AI was given it (DEC-105): carried out of the look's work to its ending, like every other way a look ends. */
class CheckStopped extends Error {
  constructor(readonly stop: AccountCheckStop) {
    super(stop.message)
    this.name = 'CheckStopped'
  }
}

const snapshot = (run: AgentRun): AgentRun => ({ ...run, lines: [...run.lines], typed: run.typed.map((t) => ({ ...t })), question: run.question ? { ...run.question } : null, learned: run.learned.map((l) => ({ ...l })) })
