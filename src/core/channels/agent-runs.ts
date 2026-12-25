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
//
// The parts, one subject each: the kinds of mission (agent-missions.ts), the runs and what they say (agent-live.ts), whose turn it is on an account
// (agent-turns.ts), the page and window (agent-pages.ts), the engine and the account check (agent-engine.ts), and the missions themselves: the owner's
// own (agent-owner-missions.ts, with their briefs), a publication (agent-posts.ts), the looks (agent-looks.ts) and a check now (agent-check-now.ts).

import type { AgentAsk, AgentReadiness, AgentRun, AgentTaskKind } from '../../shared/types'
import type { PostMissionOutcome, PostMissionRequest, PostMissionService } from '../browser-agent/post-submit'
import type { ResearchMissionRequest, ResearchMissionService, ResearchOutcome } from '../browser-agent/research'
import type { WatchMissionRequest, WatchMissionService, WatchOutcome } from '../browser-agent/watch'
import type { Core } from '../core'
import type { AccountCheckService } from './account-checks'
import type { AccountsService } from './accounts'
import { AccountBriefs } from './agent-briefs'
import { OwnersAccountCheck } from './agent-check-now'
import { MissionEngine, readiness, type MissionDesk } from './agent-engine'
import { FacebookPages } from './agent-facebook-pages'
import { JoinMissions } from './agent-join'
import { LiveRuns, snapshot } from './agent-live'
import { LookMissions } from './agent-looks'
import { OwnersMissions, type OwnersTask } from './agent-owner-missions'
import { MissionPages } from './agent-pages'
import { PostMissions } from './agent-posts'
import { AccountTurns } from './agent-turns'
import type { ChannelService } from './channel-service'
import type { LessonService } from './lessons'
import type { PersonProfileService } from './person-profile'
import type { VaultService } from './vault'

/** The services of the channels module the AI's missions work with. */
export interface AgentRunParts {
  accounts: AccountsService
  vault: VaultService
  profiles: PersonProfileService
  lessons: LessonService
  /** Reads the channel again once the account has joined, so every row of the table is current (DEC-029). */
  channels: Pick<ChannelService, 'assess'>
  /** The account check before a mission on a channel (DEC-105); without it no mission is checked, as before. */
  checks?: AccountCheckService
}

export class AgentRunService implements PostMissionService, WatchMissionService, ResearchMissionService {
  private readonly runs: LiveRuns
  private readonly owners: OwnersMissions
  private readonly posts: PostMissions
  private readonly looks: LookMissions
  private readonly ownersCheck: OwnersAccountCheck

  constructor(
    private readonly core: Core,
    private readonly parts: AgentRunParts
  ) {
    const { accounts, profiles, lessons, channels, checks } = parts
    const runs = new LiveRuns(core)
    const turns = new AccountTurns(core, runs)
    const desk: MissionDesk = { core, accounts, runs, turns, pages: new MissionPages(core), engine: new MissionEngine(core, runs, turns, checks) }
    this.runs = runs
    this.owners = new OwnersMissions(desk, {
      briefs: new AccountBriefs(core, parts),
      pages: new FacebookPages(core, accounts, profiles, lessons),
      joins: new JoinMissions(desk, channels),
      lessons
    })
    this.posts = new PostMissions(desk)
    this.looks = new LookMissions(desk)
    this.ownersCheck = new OwnersAccountCheck(desk, checks)
  }

  /** What the AI is doing on the account: the mission that acts, else the look that began last (running ones first), else how the last one ended. */
  state(accountId: unknown): AgentRun | null {
    const account = this.parts.accounts.account(accountId)
    const live = this.runs.latest(account.id)
    return live ? snapshot(live.run) : null
  }

  /** Stops everything the AI is doing on the account: Stop is the owner's word for the account, not for one window. */
  stop(accountId: unknown): AgentRun | null {
    const account = this.parts.accounts.account(accountId)
    for (const live of this.runs.of(account.id)) {
      if (live.run.status !== 'running') continue
      this.runs.halt(live, 'You stopped the AI. Its window was closed; open the browser to continue yourself.')
    }
    const shown = this.runs.latest(account.id)
    return shown ? snapshot(shown.run) : null
  }

  /** Brings the browser the AI works in to the front: the owner acts in the very page the AI waits on (a CAPTCHA). */
  showBrowser(accountId: unknown): { shown: boolean } {
    const account = this.parts.accounts.account(accountId)
    const show = this.core.browser.showAgentBrowser
    if (!show || !this.working(account.id)) return { shown: false }
    show.call(this.core.browser, account, true)
    return { shown: true }
  }

  /** The owner answers the question the AI is waiting on (the pop-up). */
  answer(args: { accountId: string; answer: string }): AgentRun | null {
    const account = this.parts.accounts.account(args.accountId)
    const live = this.runs.answer(account.id, args.answer)
    return live ? snapshot(live.run) : null
  }

  /** True while a mission, or a look, is running on the account. */
  working(accountId: string): boolean {
    return this.runs.working(accountId)
  }

  /** Every question an AI is waiting on now, for the pop-up that appears on any screen. */
  questions(): AgentAsk[] {
    return this.runs.waitingQuestions().map(({ accountId, question }) => ({ accountId, accountLabel: this.parts.accounts.account(accountId).label, ...question }))
  }

  /** Whether a run can start now; the same checks as `start`, with the reason in words instead of an error, and nothing done. */
  async canStart(args: { accountId: string; kind: AgentTaskKind | 'watch'; channelId?: string; sourceAccountId?: string }): Promise<AgentReadiness> {
    return readiness(async () => {
      const account = this.parts.accounts.account(args.accountId)
      const { kind } = args
      if (kind === 'watch') await this.looks.watchPrerequisites(account, false)
      else await this.owners.prerequisites(account, { ...args, kind })
    })
  }

  /** Starts a mission of the owner and returns at once; it goes on in the background and is read with `state`. */
  start(args: OwnersTask): Promise<AgentRun> {
    return this.owners.start(args)
  }

  /** One approved publication (B1); resolves when the mission is over. Only the send flow calls this. */
  run(request: PostMissionRequest): Promise<PostMissionOutcome> {
    return this.posts.run(request)
  }

  /** The account check alone, on the owner's press of "Check the account now" (DEC-105); resolves when the check is over. */
  checkNow(channelId: unknown): Promise<void> {
    return this.ownersCheck.run(channelId)
  }

  watchReady(accountId: string, options: { scheduled?: boolean } = {}): Promise<AgentReadiness> {
    return this.looks.watchReady(accountId, options)
  }

  /** One look at one channel (DEC-042); resolves when the mission is over. Only the monitor's watch flow calls this. */
  watch(request: WatchMissionRequest): Promise<WatchOutcome> {
    return this.looks.watch(request)
  }

  researchReady(accountId: string): Promise<AgentReadiness> {
    return this.looks.researchReady(accountId)
  }

  /** One search for what the platform's people talk about (REQ-004); resolves when the mission is over. Only the quick-post helper calls this. */
  research(request: ResearchMissionRequest): Promise<ResearchOutcome> {
    return this.looks.research(request)
  }
}
