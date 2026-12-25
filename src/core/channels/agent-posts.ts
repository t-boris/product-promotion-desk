// One approved publication, worked by the AI in the account's browser (B1), and the wait for the site to finish sending it.

import type { AgentRun } from '../../shared/types'
import { postMissionPrompt } from '../browser-agent/post-mission'
import { SENDING_BOUND_MS, SENDING_BOUND_VIDEO_MS, hasVideo, lookAtSending, sendingNeedle, stillSendingWords, waitForSending, type SendingWait } from '../browser-agent/post-sending'
import type { AccountCheckStop, PostMissionOutcome, PostMissionRequest } from '../browser-agent/post-submit'
import { BrowserToolbox } from '../browser-agent/toolbox'
import type { AgentTask } from '../ports'
import { checkStopOf, howItEnded, type MissionDesk, type MissionWork } from './agent-engine'
import type { Live } from './agent-live'
import { MISSIONS } from './agent-missions'
import { taskOf } from './agent-pages'
import { BROWSER_BUSY } from './errors'

/** The least time between two actions on the page in a post mission: a person does not act in milliseconds, and a site notices. */
const POST_MIN_GAP_MS = 2000

/** What the engine's part of a publication came to. */
interface Worked {
  ended: PostMissionOutcome['ended']
  error: string | null
  /** The mission's tools; null when the AI was never given the post. */
  toolbox: BrowserToolbox | null
  /** The account check stopped the mission before the AI was given the post. */
  checkStop: AccountCheckStop | null
}

/** How a run ends: its status, and what it says to the owner. */
interface Ending {
  status: AgentRun['status']
  words: string
}

const NOTHING_OBSERVED: BrowserToolbox['observed'] = { humanCheck: null, warning: null, required: null, topic: null }

/** What the run says while the application waits for the site after the press. */
const waitingWords = (site: string, video: boolean): string => `Waiting for ${site} to finish sending the post${video ? ' (video uploads take a while)' : ''}…`

/** The time waited, as the run shows it: "12 s", "2 min 5 s". */
function elapsedWords(ms: number): string {
  const seconds = Math.round(ms / 1000)
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`
}

/** The AI ended without pressing: what it reported, for the owner to go on from. */
function unpublishedEnding(reported: Live['reported']): Ending {
  return { status: reported?.status === 'failed' ? 'failed' : 'needs_owner', words: reported?.reason || 'The AI did not publish anything.' }
}

/** How the run of a publication ends, and what it says to the owner. */
function postEnding(worked: Worked, committed: boolean, sending: SendingWait | null, reported: Live['reported']): Ending {
  if (worked.checkStop) return { status: 'needs_owner', words: worked.checkStop.message }
  if (sending?.state === 'still_sending') return { status: 'needs_owner', words: stillSendingWords(sending.boundMs) }
  if (committed) return { status: 'done', words: 'The AI pressed the button that publishes. The application is checking that the text is on the site.' }
  if (worked.ended === 'timeout') return { status: 'needs_owner', words: 'The AI did not finish in a quarter of an hour and was stopped. Nothing was published.' }
  if (worked.ended === 'error') return { status: 'failed', words: `The AI stopped because of an error: ${worked.error}` }
  return unpublishedEnding(reported)
}

export class PostMissions {
  constructor(private readonly desk: MissionDesk) {}

  /**
   * One approved publication, worked by the AI in the account's browser (B1). Only the send flow calls this, with an authority built from
   * a gate grant: without one there is no mission, and the mission has no tool that types, presses a key or runs a script (see the
   * toolbox). Unlike `start` it resolves when the mission is over. What the AI says about how it went is passed on as a note; whether the
   * control that publishes was pressed is the authority's word, and whether the text is on the site is for the send flow to read back.
   */
  async run(request: PostMissionRequest): Promise<PostMissionOutcome> {
    const { core, runs, turns } = this.desk
    const account = this.desk.accounts.account(request.accountId)
    const engine = await this.desk.engine.ready(account, 'send')
    const live = runs.begin(account.id, 'post')
    // The owner's post comes first: a look on the account gives way to it, and another mission that acts is waited for (the post says so meanwhile).
    await turns.claim(account, live, { queue: true, ...(request.waiting ? { waiting: request.waiting } : {}) })

    // The moment the owner presses Stop the mission loses the right to press, and so it does when the engine ends, however it ends: a
    // call of the AI that is still running (a submit in the middle of its typing) cannot press after this run has read `committed`.
    live.abort.signal.addEventListener('abort', () => request.authority.seal(), { once: true })
    const work = { account, live, engine }
    const worked = await this.publish(work, request)
    const sending = await this.letPageGo(work, request)
    if (live.run.status !== 'running') worked.ended = 'stopped' // the owner stopped it (its run was finished by `stop`)

    const committed = request.authority.committed
    const reported = live.reported ? { status: live.reported.status, reason: live.reported.reason } : null
    if (live.run.status === 'running') {
      const { status, words } = postEnding(worked, committed, sending, reported)
      runs.finish(live, status, words)
    }
    // The AI's own words are shown to the owner in the run; the log keeps a fixed phrase and the status it reported.
    core.log.info('accounts', `The AI ${committed ? 'pressed the button that publishes' : 'did not publish'} for ${account.label}${reported ? ` (it reported "${reported.status}")` : ''}.`)
    if (worked.toolbox?.submitDiag) core.log.info('send', `Submit diagnostics (${account.label}): ${worked.toolbox.submitDiag}`)
    return this.outcome(worked, committed, sending, reported)
  }

  private outcome(worked: Worked, committed: boolean, sending: SendingWait | null, reported: PostMissionOutcome['reported']): PostMissionOutcome {
    const { ended, error, toolbox, checkStop } = worked
    const { humanCheck, warning, required, topic, location } = toolbox?.observed ?? NOTHING_OBSERVED
    return {
      ended,
      committed,
      reported,
      humanCheck,
      warning,
      required,
      topic,
      ...(location ? { location } : {}),
      error,
      steps: toolbox?.steps ?? null,
      ...(checkStop ? { accountCheck: checkStop } : {}),
      ...(sending ? { sending: { state: sending.state, waitedMs: sending.waitedMs, boundMs: sending.boundMs } } : {})
    }
  }

  /** The engine's part: the account check, then the AI with the approved post. Nothing it throws leaves the run "running", and nothing presses after it. */
  private async publish(work: MissionWork, request: PostMissionRequest): Promise<Worked> {
    const { live } = work
    const worked: Worked = { ended: 'finished', error: null, toolbox: null, checkStop: null }
    try {
      // Everything after the claim is inside the try: whatever throws here ends the run as failed, and never leaves it "running".
      await this.givePost(work, request, worked)
    } catch (caught) {
      const { ended, reason } = howItEnded(caught)
      worked.ended = ended === 'busy' ? 'error' : ended
      if (worked.ended === 'error') worked.error = ended === 'busy' ? BROWSER_BUSY : reason
    } finally {
      // The engine has ended: nothing presses from here on, whatever is still looked at below.
      request.authority.seal()
      this.desk.runs.dropQuestion(live, 'The mission is over.')
    }
    return worked
  }

  private async givePost(work: MissionWork, request: PostMissionRequest, worked: Worked): Promise<void> {
    const { core, engine, pages, runs } = this.desk
    const { account, live } = work
    engine.announce(work, request.hosts[0])
    await pages.closeLeftOpen(account.id)
    await pages.open(account, live, 'agent-post', 'publishing the approved post')
    // The account check first (DEC-105): the right place and the right identity, or the AI is never given the post.
    const verdict = await engine.checkAccount(work, { channelId: request.channelId, hosts: request.hosts })
    worked.checkStop = checkStopOf(verdict)
    if (worked.checkStop) return
    worked.toolbox = this.toolboxFor(live, request)
    const prompt = postMissionPrompt(request, core.clock.now().toISOString().slice(0, 10), verdict !== null)
    const said = await engine.work(work, worked.toolbox, { label: 'agent.post', subject: account.profileId ?? account.id, prompt, timeoutMs: MISSIONS.post.timeoutMs, strangers: true })
    runs.sayLastWords(live, said)
  }

  private toolboxFor(live: Live, request: PostMissionRequest): BrowserToolbox {
    const { core, engine, runs } = this.desk
    return new BrowserToolbox({
      ...engine.toolboxBase(live, taskOf(live)),
      hosts: request.hosts,
      values: {},
      ask: (question) => runs.ask(live, question),
      note: () => undefined,
      report: (result) => void (live.reported = result),
      maxCalls: MISSIONS.post.maxCalls,
      // The other addresses the site gave the channel's place when the check opened it are the channel's page too.
      post: { authority: request.authority, minGapMs: POST_MIN_GAP_MS, now: () => core.clock.now().getTime(), places: engine.placesFor(request.channelId, request.authority.content.destination) }
    })
  }

  /**
   * The control was pressed: the site may still be sending (a video uploads for minutes), and it does that in this very page. The application
   * looks at it until the site has finished, and only then lets the page go; whatever the AI reported meanwhile is a note and ends nothing.
   */
  private async letPageGo(work: MissionWork, request: PostMissionRequest): Promise<SendingWait | null> {
    const { account, live } = work
    let sending: SendingWait | null = null
    try {
      if (request.authority.committed && live.run.status === 'running' && live.task) sending = await this.awaitSending(work, live.task, request)
    } finally {
      // A site that still sends when the time is up keeps its page: closing it would end the upload. Everything else is closed with the mission.
      if (sending?.state === 'still_sending' && live.run.status === 'running') this.desk.pages.leaveOpen(account, live)
      else await live.task?.close()
      live.end()
    }
    return sending
  }

  /**
   * The wait after the press that publishes: looks at the mission's own page, every few seconds, until the site has finished sending, and says so in
   * the run meanwhile. It reads only; the owner's Stop ends it (the run is then finished by `stop`, and its window closed).
   */
  private async awaitSending({ account, live }: MissionWork, task: AgentTask, request: PostMissionRequest): Promise<SendingWait> {
    const { content } = request.authority
    const video = hasVideo(content)
    const needle = sendingNeedle(content)
    const site = request.hosts[0] ?? account.platform
    let told = false
    const wait = await waitForSending({
      look: () => task.withAgentControl((page) => lookAtSending(page, needle)),
      sleep: this.desk.core.sleep,
      signal: live.abort.signal,
      boundMs: video ? SENDING_BOUND_VIDEO_MS : SENDING_BOUND_MS,
      waiting: (waitedMs) => {
        if (live.run.status !== 'running') return
        const line = waitingWords(site, video)
        // One line in the run's steps; the time that passed is shown in the summary, which is replaced at every look.
        if (!told) this.desk.runs.say(live, line)
        told = true
        live.run.summary = `${line} ${elapsedWords(waitedMs)}`
        this.desk.core.events.changed('accounts')
      }
    })
    this.desk.core.log.info('send', `After the press the application waited ${Math.round(wait.waitedMs / 1000)} s for ${site} to finish sending (${wait.state}${wait.signs.length > 0 ? `: ${wait.signs.join(', ')}` : ''}).`, request.channelId)
    return wait
  }
}
