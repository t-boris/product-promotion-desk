// The missions the owner starts on an account: registering it, signing in, its profile, joining a community, a Facebook Page. What each needs before it
// starts, the run itself, and how it ends: the site's own answer decides, not the AI's opinion.

import { rm } from 'node:fs/promises'
import { join as pathJoin } from 'node:path'
import { ApiError } from '../../shared/api'
import type { Account, AgentRun, AgentTaskKind, MissionKind } from '../../shared/types'
import { joinMissionPrompt, type JoinSetup } from '../browser-agent/join'
import { missionPrompt, type Mission } from '../browser-agent/mission'
import { BrowserToolbox } from '../browser-agent/toolbox'
import type { AiEngine } from '../ports'
import type { AccountBriefs } from './agent-briefs'
import { howItEnded, type MissionDesk, type MissionWork } from './agent-engine'
import type { FacebookPages } from './agent-facebook-pages'
import type { JoinBrief, JoinMissions } from './agent-join'
import { snapshot, type Live } from './agent-live'
import { MISSIONS } from './agent-missions'
import { taskOf } from './agent-pages'
import { BROWSER_BUSY } from './errors'
import type { LessonService } from './lessons'

/** The pause between two actions of a join. */
const JOIN_MIN_GAP_MS = 2000

/** What the owner asks for: the kind of mission, on which account, and what a join or a Facebook Page is about. */
export interface OwnersTask {
  accountId: string
  kind: AgentTaskKind
  channelId?: string
  sourceAccountId?: string
}

/** The engine for a mission, and its brief, completed (a password read) only when the mission starts. */
interface Prepared {
  engine: AiEngine
  mission: () => Promise<Mission>
}

/** How a run ends: its status and its words, and the line in the log about it. */
interface Ending {
  status: AgentRun['status']
  words: string
  log?: string
}

/** Only a kind the owner starts: `post` is the send flow's, and anything else is not a kind at all. */
const ownerStarts = (kind: AgentTaskKind): boolean => Object.hasOwn(MISSIONS, kind) && MISSIONS[kind].startedBy === 'owner'

/** What is said of a Facebook Page mission, by whether it creates the Page or fills it in. */
const PAGE_WORDS = {
  create_page: {
    did: 'created',
    done: 'The Facebook Page was created. Open the Facebook browser to check it, then continue the steps below to get its Page access token.',
    unfinished: 'The AI could not finish creating the Page.',
    unreported: 'The AI ended without confirming the new Page. Open the Facebook browser to check or finish creating the Page.'
  },
  fill_page: {
    did: 'filled in',
    done: 'The Facebook Page details were updated. Open the Facebook browser to review the Page.',
    unfinished: 'The AI could not finish updating the Page.',
    unreported: 'The AI ended without confirming the Page updates. Open the Facebook browser to check the Page.'
  }
} as const

function pageEnding(kind: keyof typeof PAGE_WORDS, label: string, reported: Live['reported']): Ending {
  const words = PAGE_WORDS[kind]
  if (!reported) return { status: 'needs_owner', words: words.unreported }
  if (reported.status === 'done') return { status: 'done', words: reported.reason || words.done, log: `The AI ${words.did} a Facebook Page using ${label}.` }
  return { status: reported.status, words: reported.reason || words.unfinished, log: `The AI stopped on ${label}: ${reported.reason}` }
}

/** The site shows the account signed in: the mission is done, whatever the AI said. */
function signedInEnding(kind: MissionKind, label: string, identity: string | null): Ending {
  if (kind === 'profile') return { status: 'done', words: 'The profile was filled in. Open the account browser to look at it.', log: `The AI filled in the profile of ${label}.` }
  const as = identity ? ` as ${identity}` : ''
  if (kind === 'signin') return { status: 'done', words: `Signed in${as}.`, log: `The AI signed in to ${label}${as}.` }
  return { status: 'done', words: `The account was created and signed in${as}.`, log: `The AI registered ${label}${as}.` }
}

/** The site shows no signed-in account: what the AI reported, or else what is left for the owner to do. */
function notSignedInEnding(label: string, captcha: boolean, reported: Live['reported']): Ending {
  if (reported && reported.status !== 'done') {
    return { status: reported.status, words: reported.reason || 'The AI could not finish.', log: `The AI stopped on ${label}: ${reported.reason}` }
  }
  const unseen = reported
    ? 'The AI says it is done, but the site does not show a signed-in account yet (it may want a code from the e-mail).'
    : 'The AI ended without saying how it went, and the site does not show a signed-in account yet.'
  return { status: 'needs_owner', words: `${captcha ? 'The site asks for a human check.' : unseen} Open the account browser, finish there, then check the sign-in.` }
}

export class OwnersMissions {
  constructor(
    private readonly desk: MissionDesk,
    private readonly parts: { briefs: AccountBriefs; pages: FacebookPages; joins: JoinMissions; lessons: LessonService }
  ) {}

  // ───────────── what a mission needs ─────────────

  /**
   * What a run needs: a known kind, no run going, an engine that can work the browser and is ready, an e-mail and a saved password, and the
   * profile the owner approved (DEC-019): the AI invents no personal detail, it types the owner's decision. Nothing here asks the keychain:
   * that the password is saved is a lookup in the vault file, and `mission()` reads it, which only `start` calls (BUG-041).
   */
  async prerequisites(account: Account, { kind, channelId, sourceAccountId }: OwnersTask): Promise<Prepared> {
    if (!ownerStarts(kind)) throw new ApiError('invalid_input', 'This kind of task is not known.')
    if (kind === 'join') return this.parts.joins.prerequisites(account, channelId)
    if (channelId !== undefined) throw new ApiError('invalid_input', 'Only a task of joining a community is about a channel.')
    if (kind === 'create_page' || kind === 'fill_page') return this.pagePrerequisites(account, kind, sourceAccountId)
    if (sourceAccountId !== undefined) throw new ApiError('invalid_input', 'sourceAccountId is only used when creating or filling a Facebook Page.')
    const engine = await this.desk.engine.ready(account, 'act')

    const { briefs } = this.parts
    if (kind === 'signup') return { engine, mission: briefs.signUp(account) }
    if (kind === 'signin') return { engine, mission: briefs.signIn(account) }
    const mission = briefs.profile(account)
    return { engine, mission: async () => mission }
  }

  private async pagePrerequisites(account: Account, kind: 'create_page' | 'fill_page', sourceAccountId: string | undefined): Promise<Prepared> {
    const { pages } = this.parts
    const page = pages.page(account, sourceAccountId)
    const engine = await this.desk.engine.ready(account, 'act')
    const mission = kind === 'create_page' ? pages.createMission(page) : pages.fillMission(page)
    return { engine, mission: async () => mission }
  }

  // ───────────── the run ─────────────

  /** Starts a mission and returns at once; it goes on in the background and is read with `state`. */
  async start(task: OwnersTask): Promise<AgentRun> {
    const { pages, runs, turns } = this.desk
    const { lessons } = this.parts
    const account = this.desk.accounts.account(task.accountId)
    const { engine, mission: buildMission } = await this.prerequisites(account, task)
    // The one place a password is read from the keychain; a refusal stops the start before anything is recorded.
    const mission = await buildMission()
    const live = runs.begin(account.id, task.kind, mission.join?.channelId)
    const work = { account, live, engine }
    // The checks above and the password lookup awaited: another start may have taken the account meanwhile. The looks running there give way.
    await turns.claim(account, live, { queue: false })
    lessons.markUsed(lessons.forPlatform(account.platform))
    this.desk.engine.announce(work, mission.hosts[0])
    try {
      await pages.closeLeftOpen(account.id)
      // The owner watches the AI work in a window of its own, which the mission closes when it ends.
      await pages.open(account, live, `agent-${task.kind}`)
    } catch (error) {
      runs.finish(live, 'failed', `The AI could not open its window: ${error instanceof Error ? error.message : String(error)}`)
      live.end()
      throw error
    }
    void this.drive(work, mission)
    return snapshot(live.run)
  }

  private async drive(work: MissionWork, mission: Mission): Promise<void> {
    const { core, runs } = this.desk
    const { account, live } = work
    if (!core.agentBridge) {
      runs.finish(live, 'failed', 'The AI browser agent is not available in this build.')
      return live.end()
    }
    // Smaller copies of a picture, for a site that limits its size; they are removed when the mission ends.
    const shrunkDir = pathJoin(core.dataDir, 'shrunk', account.id)
    // The other addresses of the community's place (DEC-105) are filled in after the account check, which may learn one, and before the AI's first call.
    const places: string[] = []
    const toolbox = this.toolboxFor(work, mission, shrunkDir, places)
    try {
      await this.workMission(work, mission, toolbox, places)
    } catch (error) {
      await this.endAfterError(work, mission.join, toolbox, error)
    } finally {
      runs.dropQuestion(live, 'The mission is over.')
      await live.task?.close()
      live.end()
      await rm(shrunkDir, { recursive: true, force: true })
    }
  }

  private toolboxFor(work: MissionWork, mission: Mission, shrunkDir: string, places: string[]): BrowserToolbox {
    const { core, engine, runs } = this.desk
    const { live } = work
    const shrinker = core.imageShrinker
    return new BrowserToolbox({
      ...engine.toolboxBase(live, taskOf(live)),
      hosts: mission.hosts,
      values: mission.values,
      files: mission.files,
      ask: (question) => runs.ask(live, question),
      note: (label, value) => runs.note(live, label, value),
      remember: (rule, scope) => this.remember(work, rule, scope),
      shrink: shrinker ? (path, maxBytes) => shrinker.shrink(path, maxBytes, shrunkDir) : undefined,
      report: (result) => void (live.reported = result),
      // A join mission has its own seven tools, one allowed click and a pause between actions; the others are as they were.
      ...(mission.join ? { maxCalls: MISSIONS.join.maxCalls, join: this.joinSetup(work.account, mission.join, places) } : {})
    })
  }

  private joinSetup(account: Account, join: JoinBrief, places: string[]): JoinSetup {
    const { core } = this.desk
    const session = core.browser.session(account)
    // The owner may use a sign-in or sign-out page of the same session in a window of their own (DEC-038): a join is made by the account that was
    // signed in when the mission began, or by nobody.
    const startedAt = session.identityEpoch()
    return {
      community: join.community,
      destination: join.destination,
      minGapMs: JOIN_MIN_GAP_MS,
      now: () => core.clock.now().getTime(),
      sessionMoved: () => session.identityEpoch() !== startedAt,
      places
    }
  }

  private async workMission(work: MissionWork, mission: Mission, toolbox: BrowserToolbox, places: string[]): Promise<void> {
    const { core, engine, runs } = this.desk
    const { account, live } = work
    const { join } = mission
    if (join) {
      // The account check (DEC-105): a join is made by the identity the channel's account acts as, or not at all.
      const verdict = await engine.checkAccount(work, { channelId: join.channelId, hosts: mission.hosts })
      if (verdict && !verdict.passed) return runs.finish(live, 'needs_owner', verdict.message)
      places.push(...engine.placesFor(join.channelId, join.destination))
    }
    const today = core.clock.now().toISOString().slice(0, 10)
    const { kind } = live.run
    // A join mission is quiet for every engine, and held to the application's tools alone when the engine can be, like a publication.
    const said = await engine.work(work, toolbox, {
      label: `agent.${kind}`,
      subject: account.profileId ?? account.id,
      prompt: join ? joinMissionPrompt(join, today) : missionPrompt(mission, today),
      timeoutMs: MISSIONS[kind].timeoutMs,
      strangers: join !== undefined
    })
    if (live.run.status !== 'running') return // stopped by the owner while the engine was ending
    runs.sayLastWords(live, said)
    if (join) await this.parts.joins.conclude(work, join, toolbox.joinPressed)
    else await this.conclude(work)
  }

  private async endAfterError({ account, live, engine }: MissionWork, join: JoinBrief | undefined, toolbox: BrowserToolbox, error: unknown): Promise<void> {
    const { core, runs } = this.desk
    if (live.run.status !== 'running') return
    const { ended, reason } = howItEnded(error)
    if (ended === 'stopped') return runs.finish(live, 'stopped', 'The AI was stopped.')
    if (ended === 'timeout') {
      if (join) return this.parts.joins.concludeLate({ account, live, engine }, join, toolbox.joinPressed)
      return runs.finish(live, 'needs_owner', 'The AI did not finish in half an hour and was stopped. Its window is closed: open the browser to continue yourself.')
    }
    if (ended === 'busy') return runs.finish(live, 'needs_owner', BROWSER_BUSY)
    core.log.warn('accounts', `The AI could not ${MISSIONS[live.run.kind].doing} ${account.label}: ${reason}`)
    runs.finish(live, 'failed', `The AI stopped because of an error: ${reason}`)
  }

  // ───────────── how it ended ─────────────

  /** The engine has ended: the site's own answer decides whether the account exists, whatever the AI said. */
  private async conclude({ account, live }: MissionWork): Promise<void> {
    const { core, accounts } = this.desk
    const { reported } = live
    const { kind } = live.run
    // The AI stopped for something only a person can do: the page is where the person continues, so nothing is loaded over it
    // (the check opens another page) and nothing is signed in on the side.
    if (reported?.status === 'needs_owner') {
      core.log.info('accounts', `The AI stopped on ${account.label}: ${reported.reason}`)
      return this.desk.runs.finish(live, 'needs_owner', reported.reason || 'The AI needs you.')
    }
    // Creating or filling a Facebook Page leaves the Page open in the personal Facebook browser so the owner can inspect it without navigating away.
    if (kind === 'create_page' || kind === 'fill_page') return this.end(live, pageEnding(kind, account.label, reported))
    // `signInAgain: false`: the check is part of this mission, it must not start the automatic sign-in with the saved password.
    const checked = await accounts.checkLogin(account.id, { signInAgain: false })
    if (live.run.status !== 'running') return
    if (checked.status === 'ready') this.end(live, signedInEnding(kind, account.label, checked.identity))
    else this.end(live, notSignedInEnding(account.label, checked.status === 'captcha', reported))
  }

  private end(live: Live, ending: Ending): void {
    if (ending.log) this.desk.core.log.info('accounts', ending.log)
    this.desk.runs.finish(live, ending.status, ending.words)
  }

  /** The AI keeps a rule from the owner's answer: it is stored, shown in the run with an Undo, and given to the next missions. */
  private remember({ account, live }: MissionWork, rule: string, scope: 'platform' | 'all'): { known: boolean } {
    const { lesson, known } = this.parts.lessons.remember({ platform: scope === 'all' ? null : account.platform, rule, question: live.exchange?.question ?? '', answer: live.exchange?.answer ?? '' })
    if (live.run.status === 'running' && !live.run.learned.some((l) => l.id === lesson.id)) live.run.learned.push({ id: lesson.id, rule: lesson.rule })
    this.desk.core.events.changed('accounts')
    return { known }
  }
}
