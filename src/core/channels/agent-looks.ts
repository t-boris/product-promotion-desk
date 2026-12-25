// The missions that only look: a watch of a channel (DEC-042) and a search for what people talk about (REQ-004). The AI reads and nobody can be asked.

import { ApiError } from '../../shared/api'
import type { Account, AgentReadiness, AgentRun } from '../../shared/types'
import type { AccountCheckStop } from '../browser-agent/post-submit'
import { RESEARCH_MAX_TOPICS, RESEARCH_MIN_GAP_MS, type ResearchMissionRequest, type ResearchOutcome, type ResearchSetup } from '../browser-agent/research'
import { researchMissionPrompt } from '../browser-agent/research-mission'
import { BrowserToolbox, type Rhythm } from '../browser-agent/toolbox'
import { WATCH_MAX_FINDINGS, WATCH_MIN_GAP_MS, type WatchMissionRequest, type WatchOutcome, type WatchSetup } from '../browser-agent/watch'
import { watchMissionPrompt } from '../browser-agent/watch-mission'
import type { AiEngine } from '../ports'
import { checkStopOf, howItEnded, readiness, type MissionDesk, type MissionWork } from './agent-engine'
import type { Live } from './agent-live'
import { LOOKS, MISSIONS } from './agent-missions'
import { taskOf } from './agent-pages'

/** How much of the AI's last words a failed look keeps (for the log and the channel's status). */
const LAST_WORDS_MAX = 200

interface LookOptions {
  channelId?: string
  scheduled?: boolean
  checkAccount?: boolean
  title: string
  aiTitle?: string
  subject: string
  hosts: string[]
  prompt: string
  maxCalls?: number
  setup: { watch: WatchSetup } | { research: ResearchSetup }
}

/** What the engine's part of a look came to. */
interface Looked {
  ended: WatchOutcome['ended']
  error: string | null
  /** The look's tools; null when the AI was never given it. */
  toolbox: BrowserToolbox | null
  lastWords: string
  /** The account check stopped the look before the AI was given it (DEC-105). */
  checkStop: AccountCheckStop | null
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

/** What the window of a watch is called, and the AI panel's name for a reading of people; the other looks keep the name they had there. */
function watchTitles({ people, numbers, brief }: WatchMissionRequest): { title: string; aiTitle?: string } {
  if (people) {
    const whom = people.kind === 'followers' ? `who follows ${brief.channelTarget}` : `who liked the posts of ${brief.channelTarget}`
    return { title: `the AI is reading ${whom}`, aiTitle: `Reading ${whom}` }
  }
  if (numbers) return { title: `the AI is reading the numbers under your posts in ${brief.channelTarget}` }
  return { title: `the AI is looking at ${brief.channelTarget}` }
}

/** How a look ended, once its work is over: who stopped it, and for whom, weighs more than how the engine ended. */
function endOf(live: Live, looked: Looked): WatchOutcome['ended'] {
  // Stopped so that the owner's post or task could start: not tried, nobody's fault, and the schedule tries it again.
  if (live.gaveWay) return 'busy'
  if (live.run.status !== 'running') return 'stopped' // the owner stopped it (its run was finished by `stop`)
  return looked.toolbox?.watchPaused ? 'busy' : looked.ended
}

/** How the run of a look ends, and what it says. */
function lookEnding(ended: WatchOutcome['ended'], error: string | null, reported: Live['reported'], words: (typeof LOOKS)[keyof typeof LOOKS]): { status: AgentRun['status']; summary: string } {
  if (ended === 'busy') return { status: 'stopped', summary: words.busy }
  if (ended === 'timeout') return { status: 'failed', summary: words.timeout }
  if (ended === 'error') return { status: 'failed', summary: `The AI stopped because of an error: ${error}` }
  return { status: reported?.status ?? 'failed', summary: reported?.reason || 'The AI ended without saying how it went.' }
}

export class LookMissions {
  /** When a page was last opened on an account by any look of it: the least time between two openings holds for all the looks together. */
  private readonly rhythms = new Map<string, Rhythm>()

  constructor(private readonly desk: MissionDesk) {}

  /**
   * What a look at a channel needs (DEC-042): an account that is signed in, room on it (`assertRoomToLook`: a look the schedule started runs alone), and
   * an engine that can work the browser.
   */
  async watchPrerequisites(account: Account, scheduled: boolean): Promise<AiEngine> {
    if (account.status !== 'ready') throw new ApiError('not_ready', `${account.label} is not signed in, so its channels are not watched. Sign in first.`)
    return this.desk.engine.ready(account, scheduled ? 'scheduled look' : 'look')
  }

  async watchReady(accountId: string, options: { scheduled?: boolean } = {}): Promise<AgentReadiness> {
    return readiness(() => this.watchPrerequisites(this.desk.accounts.account(accountId), options.scheduled === true))
  }

  /**
   * One look at one channel, worked by the AI in the account's browser (DEC-042). Only the monitor's watch flow calls this. The AI only reads: its toolbox
   * has no tool that clicks, types or runs a script, and the posts it records go to the flow's own recorder as findings. Like `run` it resolves when
   * the mission is over. It throws (an ApiError) when the check cannot start: the account is busy, signed out or has no engine that can work the browser.
   * Whether the check counts as made is the flow's decision: what the AI said is only a note.
   */
  async watch(request: WatchMissionRequest): Promise<WatchOutcome> {
    const { core, accounts } = this.desk
    const { brief } = request
    const account = accounts.account(request.accountId)
    const scheduled = request.scheduled === true
    const engine = await this.watchPrerequisites(account, scheduled)
    const watch: WatchSetup = {
      places: brief.places.map((place) => place.url),
      record: request.record,
      recordStats: request.recordStats,
      recordBody: request.recordBody,
      numbers: request.numbers,
      people: request.people,
      maxFindings: WATCH_MAX_FINDINGS,
      minGapMs: WATCH_MIN_GAP_MS,
      now: () => core.clock.now().getTime()
    }
    return this.look('watch', account, engine, {
      channelId: request.channelId,
      scheduled,
      // The account check (DEC-105) comes before every look that reads the owner's own place; the flow that asks for the look says whether it does.
      checkAccount: request.checkAccount === true,
      maxCalls: brief.maxCalls,
      ...watchTitles(request),
      subject: account.profileId ?? account.id,
      hosts: request.hosts,
      prompt: watchMissionPrompt(brief, core.clock.now()),
      setup: { watch }
    })
  }

  /** What a search for trends needs (REQ-004): an account that is signed in, no run going on it, and an engine that can work the browser. */
  private async researchPrerequisites(account: Account): Promise<AiEngine> {
    if (account.status !== 'ready') throw new ApiError('not_ready', `${account.label} is not signed in, so its browser cannot search for trends. Sign in first.`)
    // A search for trends is always the owner's press (the quick-post helper), so it may run beside the owner's other looks.
    return this.desk.engine.ready(account, 'look')
  }

  async researchReady(accountId: string): Promise<AgentReadiness> {
    return readiness(() => this.researchPrerequisites(this.desk.accounts.account(accountId)))
  }

  /**
   * One search for what the platform's people talk about, worked by the AI in the account's browser for the owner who is writing a post (REQ-004). Only the
   * quick-post helper calls this, on the owner's press. The AI only reads, with the very tools of a watch mission but for the record of topics, which go to
   * the helper's own list and are stored nowhere. Like `watch` it resolves when the mission is over and throws (an ApiError) when it cannot start.
   */
  async research(request: ResearchMissionRequest): Promise<ResearchOutcome> {
    const { core, accounts } = this.desk
    const account = accounts.account(request.accountId)
    const engine = await this.researchPrerequisites(account)
    const research: ResearchSetup = { places: request.brief.places.map((place) => place.url), record: request.record, maxTopics: RESEARCH_MAX_TOPICS, minGapMs: RESEARCH_MIN_GAP_MS, now: () => core.clock.now().getTime() }
    return this.look('research', account, engine, { title: 'the AI is searching for what people talk about', subject: request.subject, hosts: request.hosts, prompt: researchMissionPrompt(request.brief, core.clock.now()), setup: { research } })
  }

  /**
   * A mission that only looks (a watch, a research): the AI has the six reading tools, nobody can be asked anything, and the run ends in a way the caller can
   * tell apart (finished, stopped, timeout, error, busy). Whether it counts as made is the caller's decision: what the AI said is only a note.
   */
  private async look(kind: 'watch' | 'research', account: Account, engine: AiEngine, options: LookOptions): Promise<WatchOutcome> {
    const { core, runs, turns } = this.desk
    const words = LOOKS[kind]
    const live = runs.begin(account.id, kind, options.channelId)
    // The engine check before awaited: another start may have taken the account, or the last place beside its looks, meanwhile.
    turns.assertRoomToLook(account, options.scheduled === true)
    runs.keepLook(live)
    const work = { account, live, engine }
    const looked = await this.workLook(work, options)
    const { checkStop } = looked
    const ended = endOf(live, looked)

    // A check that stopped the look stands for the AI's report: the callers that know nothing of the check say "needs you" with its words.
    if (checkStop && live.run.status === 'running') live.reported = { status: 'needs_owner', reason: checkStop.message }
    const reported = live.reported ? { status: live.reported.status, reason: live.reported.reason } : null
    if (live.run.status === 'running') {
      // A look that ended by itself without saying how it went: the log keeps how far it got and its last words, never what the pages said, so the next
      // look is not a guess (the owner saw this end six times in a row with nothing to go on).
      if (ended === 'finished' && !reported) this.logUnreported(work, looked, words.did)
      const { status, summary } = lookEnding(ended, looked.error, reported, words)
      runs.finish(live, status, summary)
    }
    core.log.info('accounts', `${words.did} ${account.label}${reported ? ` (it reported "${reported.status}")` : ''}.`)
    return this.outcome(ended, looked, reported)
  }

  private outcome(ended: WatchOutcome['ended'], looked: Looked, reported: WatchOutcome['reported']): WatchOutcome {
    const { toolbox, error, lastWords, checkStop } = looked
    const observed = toolbox?.observed
    return {
      ended,
      reported,
      humanCheck: observed?.humanCheck ?? null,
      error,
      said: lastWords,
      outOfCalls: toolbox?.progress.outOfCalls ?? false,
      ...(observed?.warning ? { warning: observed.warning } : {}),
      ...(checkStop ? { account: checkStop } : {})
    }
  }

  /** The engine's part of a look, from its window opening to its window closed. */
  private async workLook(work: MissionWork, options: LookOptions): Promise<Looked> {
    const { live } = work
    const looked: Looked = { ended: 'finished', error: null, toolbox: null, lastWords: '', checkStop: null }
    try {
      await this.giveLook(work, options, looked)
    } catch (caught) {
      const { ended, reason } = howItEnded(caught)
      looked.ended = ended
      if (ended === 'error') looked.error = reason
    } finally {
      this.desk.runs.dropQuestion(live, 'The check is over.')
      await live.task?.close()
      live.end()
    }
    return looked
  }

  private async giveLook(work: MissionWork, options: LookOptions, looked: Looked): Promise<void> {
    const { engine, pages, runs } = this.desk
    const { account, live } = work
    const { kind } = live.run
    engine.announce(work, options.hosts[0])
    await pages.open(account, live, `agent-${kind}`, options.title)
    const verdict = options.checkAccount ? await engine.checkAccount(work, { channelId: options.channelId, hosts: options.hosts }) : null
    looked.checkStop = checkStopOf(verdict)
    if (looked.checkStop) return
    looked.toolbox = new BrowserToolbox({
      ...engine.toolboxBase(live, taskOf(live)),
      hosts: options.hosts,
      values: {},
      ask: async () => 'Nobody can be asked in this mission.',
      note: () => undefined,
      report: (result) => void (live.reported = result),
      maxCalls: options.maxCalls ?? MISSIONS[kind].maxCalls,
      rhythm: this.rhythmOf(account.id),
      ...options.setup
    })
    const said = await engine.work(work, looked.toolbox, { label: `agent.${kind}`, subject: options.subject, prompt: options.prompt, timeoutMs: MISSIONS[kind].timeoutMs, strangers: true, title: options.aiTitle })
    looked.lastWords = said.trim().replace(/\s+/g, ' ').slice(0, LAST_WORDS_MAX)
    if (looked.lastWords) runs.say(live, `The AI: ${looked.lastWords}`)
  }

  private rhythmOf(accountId: string): Rhythm {
    let rhythm = this.rhythms.get(accountId)
    if (!rhythm) this.rhythms.set(accountId, (rhythm = { at: null, reserved: null }))
    return rhythm
  }

  /** One line in the log for a look that ended without its report: the calls it made, what it recorded, the last page it was on and what it said last. */
  private logUnreported({ account, live }: MissionWork, { toolbox, lastWords }: Looked, did: string): void {
    const progress = toolbox?.progress
    const where = progress?.address ? `${displayAddress(progress.address)}${progress.title ? ` ("${progress.title.replace(/\s+/g, ' ').slice(0, 80)}")` : ''}` : 'no page at all'
    const calls = progress ? `${progress.calls} tool call${progress.calls === 1 ? '' : 's'}, ${progress.recorded} post${progress.recorded === 1 ? '' : 's'} recorded` : 'no tool called'
    this.desk.core.log.warn('accounts', `${did} ${account.label} ended without a report after ${calls}. The last page: ${where}. The AI's last words: ${lastWords ? `"${lastWords}"` : 'none'}.`, live.run.channelId)
  }
}
