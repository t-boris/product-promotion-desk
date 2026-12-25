// Giving a mission to the AI engine: whether an engine is ready for it, the run itself with the application's tools, and the account check that
// comes before a mission on a channel (DEC-105).

import { ApiError } from '../../shared/api'
import type { Account, AgentReadiness } from '../../shared/types'
import { ACCOUNT_CHECK_MAX_CALLS, ACCOUNT_CHECK_TIMEOUT_MS, type AccountCheckSetup, type AccountCheckVerdict } from '../browser-agent/account-check'
import type { AccountCheckStop } from '../browser-agent/post-submit'
import { BrowserToolbox, type ToolboxDeps } from '../browser-agent/toolbox'
import type { Core } from '../core'
import { AiError, TakeoverError, type AgentTask, type AiEngine, type AiTask } from '../ports'
import type { AccountCheckService } from './account-checks'
import type { AccountsService } from './accounts'
import type { Live, LiveRuns } from './agent-live'
import { MISSIONS } from './agent-missions'
import { taskOf, type MissionPages } from './agent-pages'
import type { AccountTurns } from './agent-turns'

const SERVER_NAME = 'ppd'

/**
 * What a run asks of its account before the engine is checked. `act`: a mission the owner pressed, refused at once beside another mission that acts
 * (looks are stopped for it later). `send`: a publication, which waits its turn instead. `look`: a look on the owner's press, beside other looks.
 * `scheduled look`: a look the schedule started, alone on its account.
 */
export type Room = 'act' | 'send' | 'look' | 'scheduled look'

/** A mission at work: on which account, its run, and the engine that works it. */
export interface MissionWork {
  account: Account
  live: Live
  engine: AiEngine
}

/** What the engine is given, besides the tools. `strangers`: the mission publishes or reads pages of strangers. */
export interface EngineTask {
  label: string
  /** What the run is about, for the progress panel. */
  subject: string
  prompt: string
  timeoutMs: number
  strangers?: boolean
  title?: string
}

/** What every kind of mission is worked with. */
export interface MissionDesk {
  core: Core
  accounts: AccountsService
  runs: LiveRuns
  turns: AccountTurns
  pages: MissionPages
  engine: MissionEngine
}

/** Whether a run could start now: the refusal of `check`, if any, in its own words. */
export async function readiness(check: () => Promise<unknown>): Promise<AgentReadiness> {
  try {
    await check()
    return { ready: true, reason: null }
  } catch (error) {
    if (error instanceof ApiError) return { ready: false, reason: error.message }
    throw error
  }
}

/** How a mission ended when its work threw: the owner's Stop, the time, the browser in the owner's hands, or an error with its reason. */
export function howItEnded(caught: unknown): { ended: 'stopped' | 'timeout' | 'busy' | 'error'; reason: string } {
  const reason = caught instanceof Error ? caught.message : String(caught)
  if (caught instanceof AiError && caught.kind === 'cancelled') return { ended: 'stopped', reason }
  if (caught instanceof AiError && caught.kind === 'timeout') return { ended: 'timeout', reason }
  if (caught instanceof TakeoverError || (caught instanceof ApiError && caught.code === 'browser_busy')) return { ended: 'busy', reason }
  return { ended: 'error', reason }
}

/** Why an account check stopped a mission, or null when it did not (it passed, or there was nothing to check). */
export function checkStopOf(verdict: AccountCheckVerdict | null): AccountCheckStop | null {
  if (!verdict || verdict.passed) return null
  return { message: verdict.message, ...(verdict.auth ? { auth: verdict.auth } : {}) }
}

function engineTask(engine: AiEngine, task: EngineTask, launch: NonNullable<AiTask['agent']>['launch']): AiTask {
  const { label, subject, prompt, timeoutMs, title, strangers } = task
  const held = strangers && engine.confinesAgent === true
  const agent = { server: SERVER_NAME, launch, ...(strangers ? { quiet: true } : {}), ...(held ? { confined: true } : {}) }
  return { label, subject, prompt, ...(title ? { title } : {}), agent, timeoutMs }
}

export class MissionEngine {
  constructor(
    private readonly core: Core,
    private readonly runs: LiveRuns,
    private readonly turns: AccountTurns,
    /** The account check before a mission on a channel (DEC-105); without it no mission is checked, as before. */
    private readonly checks?: AccountCheckService
  ) {}

  /**
   * No run going on the account, and an engine that can work the browser and is ready: what every kind of mission needs first. Any selected
   * engine that can work the browser may do it, publishing included (the owner's decision of 2026-11-20, which replaced the refusal of an engine
   * that cannot be held to the application's tools): `work` holds the engine to the tools when it can be, and what the send needs stays
   * the same for every engine (the send ticket, the content checked against the approval, the owner's own press).
   */
  async ready(account: Account, room: Room): Promise<AiEngine> {
    // A send asks nothing of the account here: it waits its turn when it claims it.
    if (room === 'act') this.turns.assertNoActing(account)
    else if (room !== 'send') this.turns.assertRoomToLook(account, room === 'scheduled look')

    const engine = this.core.engines.selected()
    if (!engine) throw new ApiError('no_engine', 'No AI engine is selected. Choose Claude Code or Codex in Settings.')
    if (!engine.supportsAgent) throw new ApiError('engine_cannot_drive', `${engine.label} cannot work the browser. Choose Claude Code or Codex in Settings (AI engine).`)
    if (!this.core.agentBridge) throw new ApiError('no_agent_bridge', 'The AI browser agent is not available in this build.')
    const status = await engine.check()
    if (!status.installed || !status.ready) throw new ApiError('engine_unavailable', status.detail || `${engine.label} is not available.`)
    return engine
  }

  /** Says in the log and to the screens that the AI begins the mission's work. */
  announce({ account, live, engine }: MissionWork, host: string | undefined): void {
    this.core.log.info('accounts', `The AI started to ${MISSIONS[live.run.kind].doing} ${account.label} on ${host ?? 'the platform'} (${engine.label}).`)
    this.core.events.changed('accounts')
  }

  /** What the toolbox of every mission has: the mission's own page, its lines, its Stop. */
  toolboxBase(live: Live, task: AgentTask): Pick<ToolboxDeps, 'withPage' | 'sleep' | 'say' | 'signal'> {
    return {
      // Each call holds the mission's page only for itself, so an explicit Take control can come between two calls.
      withPage: (work) => task.withAgentControl(work),
      sleep: this.core.sleep,
      say: (line) => this.runs.say(live, line),
      signal: live.abort.signal
    }
  }

  /**
   * Offers the toolbox to the engine, lets the engine work the mission, and closes the tools again, however it ends. Resolves with what the engine said last.
   * A mission that publishes or reads pages of strangers (`strangers`) is quiet for every engine, and held to the application's tools alone when the engine can be.
   */
  async work({ live, engine }: MissionWork, toolbox: BrowserToolbox, task: EngineTask): Promise<string> {
    const bridge = this.core.agentBridge
    if (!bridge) throw new ApiError('no_agent_bridge', 'The AI browser agent is not available in this build.')
    const opened = await bridge.open(toolbox)
    try {
      return await engine.run(engineTask(engine, task, opened.launch), { signal: live.abort.signal })
    } finally {
      opened.close()
    }
  }

  /** The other addresses of the place a mission goes to, when it is the channel's own (DEC-105); none without a channel. */
  placesFor(channelId: string | undefined, destination: string): string[] {
    return channelId && this.checks ? this.checks.placesFor(channelId, destination) : []
  }

  /**
   * The account check before a mission in the account's browser (DEC-105), on the mission's own page: null when the mission is about no channel. Its look
   * is a run of the AI of its own, with the check's six tools, quiet and held to the application's tools like a publication.
   */
  async checkAccount(work: MissionWork, place: { channelId: string | undefined; hosts: string[]; fresh?: boolean }): Promise<AccountCheckVerdict | null> {
    const { account, live } = work
    const { channelId, hosts, fresh = false } = place
    if (!channelId || !this.checks) return null
    const task = taskOf(live)
    return this.checks.check({
      account,
      channelId,
      hosts,
      task,
      fresh,
      signal: live.abort.signal,
      say: (line) => this.runs.say(live, line),
      look: (setup, prompt) => this.lookForIdentity(work, { task, hosts, setup, prompt })
    })
  }

  private async lookForIdentity(work: MissionWork, look: { task: AgentTask; hosts: string[]; setup: AccountCheckSetup; prompt: string }): Promise<void> {
    const { account, live } = work
    const toolbox = new BrowserToolbox({
      ...this.toolboxBase(live, look.task),
      hosts: look.hosts,
      values: {},
      ask: async () => 'Nobody can be asked in this check.',
      note: () => undefined,
      report: () => undefined,
      maxCalls: ACCOUNT_CHECK_MAX_CALLS,
      check: look.setup
    })
    await this.work(work, toolbox, { label: 'agent.accountCheck', subject: account.profileId ?? account.id, prompt: look.prompt, timeoutMs: ACCOUNT_CHECK_TIMEOUT_MS, strangers: true })
  }
}
