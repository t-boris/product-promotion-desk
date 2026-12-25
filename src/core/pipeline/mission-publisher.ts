// Publishing through the AI in the account's browser (B1), with the gate's ticket kept in code.
//
// The owner approves once. When they chose the AI browser, the send flow (not the AI) starts a post mission for that one approved
// publication: the AI opens the page and finds the form; the application types the approved content, presses the control, and then READS
// THE PAGE BACK itself. Everything that makes this safe is here and in the toolbox, none of it in the instructions to the model:
//
//  - A mission exists only for a gate grant (`GateGrant` comes from `SendGate.authorize` and nowhere else) and only for the attempt the
//    flow has reserved. There is no other caller.
//  - The AI never holds a ticket. The authority (mission-authority.ts) asks the gate for a fresh single-use ticket at the moment of the submit (a renewal
//    re-checks the approval, the limits, the owner's hold on the browser...), checks that the ticket is bound to exactly the
//    content the mission will type, this account and this destination, hands it to the one submit step, and revokes it when the step ends.
//    It never gives a second ticket after the press.
//  - `confirmed` is the application's own reading of the site (`Connector.findPublished`), never the AI's report. A press whose result the
//    application cannot find is `unknown`, which blocks a resend exactly as for a connector.
//  - A mission that ends without a press is a definite failure: nothing was submitted, whatever the AI says.
//  - The owner's windows share the account's session with the AI's page (DEC-038). The sign-in is checked before the mission starts; when the owner
//    then used a sign-in or sign-out page of the session (`identityEpoch` moved) the check is out of date: the mission is refused every step that
//    writes, and when it ends without a press the application reads the sign-in again and says what is true. Nothing is submitted.

import type { LocationOutcome } from '../../shared/post-location'
import { isVideoMime, type Comment, type Discussion } from '../../shared/types'
import type { Core } from '../core'
import { TakeoverError, type Connector, type ConnectorContext, type LoginState, type PublishedRef, type PublishRequest } from '../ports'
import { EXTENSION_BY_MIME } from './attachments'
import { chooseExecutor, scheduledByOwner, sendWays, type Executor } from './send-ways'
import { stillSendingWords } from '../browser-agent/post-sending'
import type { AccountCheckStop, ApprovedContent, ApprovedFile, PostMissionOutcome, PostMissionRequest, PostMissionService } from '../browser-agent/post-submit'
import type { GateGrant, SendGate } from './gate'
import { MissionAuthority, MissionContentError, type SessionWatch } from './mission-authority'
import type { FlowStore } from './store'
import { errorMessage, normalizeIdentity } from './util'

export const AI_BROWSER_BASIS = "published by the AI in the account's browser"

/** The read-back looks for the publication this many times, this long apart, as the connectors do: a site shows a new comment a moment later. */
export const READ_BACK_TRIES = 4
export const READ_BACK_DELAY_MS = 2000

/**
 * Said when a post with a video was not found: the application looks at the page's timeline, and a site may still be processing a video, or show it
 * only under a tab of its own (Facebook's Reels), where the application does not look.
 */
const VIDEO_NOT_FOUND = ' A video can take a few minutes to appear, and a site may show it only under its video or Reels tab, where the application does not look: it checks again by itself, and you can look at the page and say whether it was published.'

const videoHint = (request: PublishRequest): string => (request.attachments.some((a) => isVideoMime(a.mime)) ? VIDEO_NOT_FOUND : '')

/** What the mission service refuses with before anything was started: the AI browser cannot be used right now, and nothing happened. */
const NOT_STARTED_CODES = ['agent_running', 'no_engine', 'engine_cannot_drive', 'engine_unavailable', 'no_agent_bridge']

export type { Executor }
export { MissionAuthority, MissionContentError, type SessionWatch }

/**
 * The answer of a mission, in the shape the send flow settles:
 *  - the three outcomes of a connector;
 *  - `not_started`: the AI browser could not be used and nothing was submitted; the approval stays, the item waits.
 */
export type MissionResult =
  | { status: 'confirmed'; url: string; externalId: string; location?: LocationOutcome }
  /**
   * `error` is the application's own wording. `note` is what the AI or the site said (a reason, a warning, a description of a human
   * check), bounded: it is for the owner to read next to the error and is never written to the log, because it is free text.
   * `auth`: the application itself saw a signed-out account or a human check, which makes the flow check the session and suspend the account.
   */
  | { status: 'failed'; error: string; note?: string; auth?: 'login' | 'captcha' }
  | { status: 'unknown'; error: string; note?: string; location?: LocationOutcome }
  | { status: 'not_started'; error: string }

/**
 * What became of the place of a post that was pressed (REQ-003): the mission's own finding, read back by the application. A post with a place that the
 * mission says nothing about got none (it ended before the step, or crashed): it is marked so, never shown as placed.
 */
function withPlace(result: MissionResult, content: ApprovedContent, outcome: PostMissionOutcome | null): MissionResult {
  if (!content.location || (result.status !== 'confirmed' && result.status !== 'unknown')) return result
  const location: LocationOutcome = outcome?.location ?? { attached: false, place: content.location, reason: 'the AI browser stopped before it came to the place.' }
  return { ...result, location }
}

/** The longest piece of free text (the AI's reason, a site's warning) that goes next to an error. */
const NOTE_MAX = 300
const bounded = (text: string, max = NOTE_MAX): string => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

/** Equivalent host families where a platform redirects transparently between its own domains (e.g. Threads threads.net -> threads.com). */
const HOST_ALIASES: readonly (readonly string[])[] = [
  ['threads.net', 'threads.com'],
  ['x.com', 'twitter.com'],
  ['facebook.com', 'fb.com']
]

/**
 * How a send ends when the account check stopped its mission (DEC-105). A sign-in the saved password could not make, or a human check, is a failure like a
 * connector's, so the account waits for the owner; the wrong identity is a hold: nothing was sent, the approval is kept, and Send tries again once the
 * owner has put the browser right.
 */
function checkStopped(stop: AccountCheckStop): MissionResult {
  if (stop.auth) return { status: 'failed', auth: stop.auth, error: stop.message }
  return { status: 'not_started', error: stop.message }
}

/** The hosts a mission may work on: the platform of the destination and of the channel, without the decoration of one of its sub-domains. */
export function missionHosts(...urls: string[]): string[] {
  const hosts = new Set<string>()
  // An address that is not one adds no host.
  for (const host of urls.map(siteHost).filter(Boolean)) {
    hosts.add(host)
    for (const alias of HOST_ALIASES.filter((group) => group.includes(host)).flat()) hosts.add(alias)
  }
  return [...hosts]
}

/** The host of an address without the decoration of a sub-domain of the same site; empty when it is not an address. */
const siteHost = (url: string): string => (URL.canParse(url) ? new URL(url).hostname.toLowerCase().replace(/^(?:www|old|new|m|mobile|np)\./, '') : '')

/**
 * The files of the approved post as the mission is given them: each by a name the application chose ("picture-1.png", "video-1.mp4", numbered
 * in the order of the post within its kind), never the owner's own file name (that is text of someone else's making, and it would be shown to the AI),
 * with the path the AI never sees and the hash the approval was bound to.
 */
export function approvedFilesOf(attachments: PublishRequest['attachments']): ApprovedFile[] {
  const counts = { picture: 0, video: 0 }
  return attachments.map((a) => {
    const kind = isVideoMime(a.mime) ? 'video' : 'picture'
    counts[kind] += 1
    return { name: `${kind}-${counts[kind]}${EXTENSION_BY_MIME[a.mime] ?? ''}`, path: a.path, sha256: a.sha256 }
  })
}

/** What the mission will type, from the request the gate granted. */
function approvedContentOf(request: PublishRequest): ApprovedContent {
  return {
    kind: request.kind,
    title: request.title,
    text: request.text,
    link: request.link,
    destination: request.destination,
    attachments: approvedFilesOf(request.attachments),
    flair: request.flair ?? null,
    topicTag: request.topicTag ?? null,
    location: request.kind === 'post' ? (request.location?.name ?? null) : null
  }
}

/** The account's connector and the context it works in. */
interface ConnectorPair {
  connector: Connector
  ctx: ConnectorContext
}

/** One reserved attempt to send: what the gate granted, the way to the site, and when the attempt began. */
interface SendAttempt {
  pair: ConnectorPair
  grant: GateGrant
  attemptedAt: string
}

/** How a mission that started ended: its outcome, or the error it died of. */
interface MissionEnd {
  outcome: PostMissionOutcome | null
  crash: string | null
}

const aiSays = (reason: string): string => `The AI says: ${bounded(reason)}`

const NOTHING_SUBMITTED = 'Nothing was submitted.'

/** What the application itself saw on the page that kept the post from being published, or null. */
function stoppedByPage(outcome: PostMissionOutcome): MissionResult | null {
  if (outcome.humanCheck) return { status: 'failed', auth: 'captcha', error: `CAPTCHA required: the site showed a human check. ${NOTHING_SUBMITTED}`, note: `The page shows: ${bounded(outcome.humanCheck, 160)}` }
  if (outcome.warning) return { status: 'failed', error: `The site shows a warning, so nothing was published. ${NOTHING_SUBMITTED}`, note: `The site says: "${bounded(outcome.warning)}"` }
  // The application's own finding, not the AI's words: the form asks for something the approved post does not have (a flair), so the site would have refused it.
  if (outcome.required) return { status: 'failed', error: `The form requires "${bounded(outcome.required, 80)}", which this post does not answer, so the site would have refused it. ${NOTHING_SUBMITTED} Choose it in the post (a flair is a line of its own in the editor), approve the post again and send it.` }
  return null
}

/** How a mission that met nothing on the page came to end without a press. */
function endedUnpressed(outcome: PostMissionOutcome): MissionResult {
  if (outcome.ended === 'stopped') return { status: 'failed', error: `You stopped the AI before it published. ${NOTHING_SUBMITTED}` }
  // The application's own finding too: the post has a topic and the form did not take it. The post is never published without a part of what was approved.
  if (outcome.topic) return { status: 'failed', error: `The topic of the post could not be put into the form: ${outcome.topic} ${NOTHING_SUBMITTED} To publish it without a topic, empty the “Topic” line of the post, approve it again and send it.` }
  if (outcome.ended === 'timeout') return { status: 'failed', error: `The AI did not finish in time. ${NOTHING_SUBMITTED}` }
  if (outcome.ended === 'error') return { status: 'failed', error: `The AI stopped because of an error (${outcome.error ?? 'unknown error'}). ${NOTHING_SUBMITTED}` }
  const reason = outcome.reported?.reason
  return reason ? { status: 'failed', error: `The AI could not publish. ${NOTHING_SUBMITTED}`, note: aiSays(reason) } : { status: 'failed', error: `The AI ended without publishing. ${NOTHING_SUBMITTED}` }
}

/**
 * Whether the application can look for the publication on the site. Not in a channel the app does not read (DEC-034), and not for the owner's own answer from a
 * post of the Feed: it is made on a page the application cannot read, whatever the channel's connector can do.
 * A connector that finds the account's own posts without reading the channel (Reddit, from the account's profile) does look.
 */
function canLookFor(grant: GateGrant, connector: Connector): boolean {
  return (grant.channel.reads || connector.findsOwnPosts?.(grant.channel) === true) && grant.opportunity.findingId === null
}

export class MissionPublisher {
  constructor(
    private readonly core: Core,
    private readonly gate: SendGate,
    private readonly store: FlowStore
  ) {}

  /**
   * Who carries out this send. The AI browser only when the owner chose it, for an approval the owner gave themselves, on a click of
   * theirs (`sendWays`). With pictures it carries only what the connector cannot: a post the connector can send (Reddit's picture by itself)
   * keeps going through it, the way that is known to work. Everything else goes through the connector as before.
   */
  executorFor(grant: GateGrant, automatic: boolean): Executor {
    const ways = sendWays(this.core, { automatic, approvedBy: grant.approval.approvedBy, scheduled: scheduledByOwner(grant.opportunity) }, grant.channel)
    const executor = chooseExecutor(ways, grant.draft, grant.channel.platform)
    if (ways.aiBrowser && executor === 'connector') this.core.log.info('send', 'This one is sent through the connector, which can carry it.', grant.channel.id)
    return executor
  }

  /** One mission for one reserved attempt, and the application's own reading of the site afterwards. Never throws for what it can name. */
  async publish(pair: ConnectorPair, grant: GateGrant, attemptedAt: string, automatic: boolean): Promise<MissionResult> {
    const missions = this.core.services.postMissions
    if (!missions) return { status: 'not_started', error: 'The AI browser is not available in this build.' }

    // What the owner does in the session from here on is counted from before the check of the sign-in, so a sign-out during it is not missed.
    const session = pair.ctx.session
    const checkedAt = session.identityEpoch()
    const refusal = await this.refusedBySignIn(pair, grant)
    if (refusal) return refusal

    const authority = this.authorityFor(grant, automatic, { moved: () => session.identityEpoch() !== checkedAt })
    if (!(authority instanceof MissionAuthority)) return authority
    const end = await this.runMission(missions, grant, authority)
    if ('status' in end) return end

    const { outcome } = end
    // The account check stopped the mission before the AI was given the post (DEC-105): nothing was pressed, and its words say why.
    if (!authority.committed && outcome?.accountCheck) return checkStopped(outcome.accountCheck)
    const result = await this.resultOf({ pair, grant, attemptedAt }, authority, end)
    this.logSteps(result, outcome, grant)
    return result
  }

  /**
   * The session first: a CAPTCHA or another identity is a definite failure that suspends the account, as for a connector. A signed-out account is the
   * mission's account check's to put right with the saved password (DEC-105): its stop is the failure when it cannot. Null when the mission may start.
   */
  private async refusedBySignIn({ connector, ctx }: ConnectorPair, grant: GateGrant): Promise<MissionResult | null> {
    try {
      const state = await connector.checkLogin(ctx)
      if (state.loggedIn || state.captcha) return this.signInProblem(state, grant)
      this.core.log.info('send', 'The account is signed out on the site: the account check of the AI browser signs it in with its saved password first.', grant.channel.id)
    } catch (error) {
      if (error instanceof TakeoverError) return { status: 'not_started', error: 'The account browser is under your control. Hand it back so the application can send.' }
      // The check itself failed (the site did not answer): the mission looks at the page anyway and the gate re-checks at the submit.
      this.core.log.warn('send', `Could not check the login before the AI browser started: ${errorMessage(error)}`, grant.channel.id)
    }
    return null
  }

  /** The authority of this mission, or the refusal when what it would type is not the approved draft. */
  private authorityFor(grant: GateGrant, automatic: boolean, watch: SessionWatch): MissionAuthority | MissionResult {
    const request = grant.request
    // The place is not part of what was approved (it is read from the settings at the send, DEC-002), so the authority does not compare it with the draft.
    const content = approvedContentOf(request)
    try {
      return new MissionAuthority(this.core, this.gate, grant, content, { attachments: request.attachments, automatic, watch })
    } catch (error) {
      if (error instanceof MissionContentError) return { status: 'not_started', error: error.message }
      throw error
    }
  }

  /** Runs the mission to its end. A `MissionResult` only when the AI browser could not be used at all and nothing was pressed. */
  private async runMission(missions: PostMissionService, grant: GateGrant, authority: MissionAuthority): Promise<MissionEnd | MissionResult> {
    try {
      return { outcome: await missions.run(this.missionRequest(grant, authority)), crash: null }
    } catch (error) {
      if (!authority.committed && error && typeof error === 'object' && 'code' in error && NOT_STARTED_CODES.includes(String((error as { code: unknown }).code))) {
        return { status: 'not_started', error: `The AI browser could not start: ${errorMessage(error)}` }
      }
      return { outcome: null, crash: errorMessage(error) }
    }
  }

  /**
   * A publication that did not go through (it failed, was stopped, or is not known) leaves what the AI did in the log, in one event: the run keeps one line, and
   * a refusal without the steps before it does not say what the AI tried. Labels, addresses and the application's own sentences only (see `StepTrace`).
   */
  private logSteps(result: MissionResult, outcome: PostMissionOutcome | null, grant: GateGrant): void {
    if ((result.status === 'failed' || result.status === 'unknown') && outcome?.steps) this.core.log.warn('send', outcome.steps, grant.channel.id)
  }

  /** The authority's word decides whether the control was pressed. The AI's report is a note and is only ever shown. */
  private async resultOf(attempt: SendAttempt, authority: MissionAuthority, end: MissionEnd): Promise<MissionResult> {
    if (authority.committed) return withPlace(await this.readBack(attempt, end), authority.content, end.outcome)
    return authority.sessionMoved ? this.afterSessionChange(attempt.pair, attempt.grant) : this.notSubmitted(end)
  }

  /**
   * Why the account may not publish now, from the site's own answer about the session (the one the mission starts with, and the one after the
   * owner used a sign-in page); null when it may. `after` is added to the owner's sentence when the answer comes after such a page was used.
   */
  private signInProblem(state: LoginState, grant: GateGrant, after = ''): MissionResult | null {
    const tail = after ? ` ${after}` : ''
    if (state.captcha) return { status: 'failed', auth: 'captcha', error: `CAPTCHA required: the site asks for a human check before the account can publish.${tail}` }
    if (!state.loggedIn) return { status: 'failed', auth: 'login', error: `Sign-in required: the account is signed out on the site.${tail}` }
    const signedInAs = normalizeIdentity(state.identity)
    const approvedFor = normalizeIdentity(grant.account.identity)
    if (signedInAs !== '' && approvedFor !== '' && signedInAs !== approvedFor) {
      return { status: 'failed', error: `The browser is signed in as "${state.identity}", not as the account the owner approved this for ("${grant.account.identity}").${tail || ' Nothing was submitted.'}` }
    }
    return null
  }

  /**
   * The owner used a sign-in or sign-out page of the account's session while the mission worked, and nothing was pressed. Who is signed in is read
   * again now (the mission has ended, so the page is free): a signed-out account, a human check or another identity ends as for a connector (the
   * account is suspended, or the owner is told whose account it is), and the same account ends as "not started", with the approval kept: press
   * Send again.
   */
  private async afterSessionChange(pair: ConnectorPair, grant: GateGrant): Promise<MissionResult> {
    const why = "A sign-in or sign-out page was used in the account's browser while the AI worked. Nothing was submitted."
    try {
      const refusal = this.signInProblem(await pair.connector.checkLogin(pair.ctx), grant, why)
      if (refusal) return refusal
    } catch (error) {
      return { status: 'not_started', error: `${why} The application could not check who is signed in now (${errorMessage(error)}).` }
    }
    return { status: 'not_started', error: `${why} The account is still signed in as it was, so the approval is kept: press Send to try again.` }
  }

  private missionRequest(grant: GateGrant, authority: MissionAuthority): PostMissionRequest {
    const { account, channel, opportunity } = grant
    const facts = [`This is the owner's own approved ${authority.content.kind} for the product "${this.core.repos.product(opportunity.productId).name}".`]
    if (account.role) facts.push(`The account speaks as "${account.role.name}".`)
    const comment = opportunity.commentId ? this.store.comment(opportunity.commentId) : null
    // A reply to a new post (DEC-039) answers the post: the brief quotes it the way it quotes a comment.
    const post = comment ? null : this.store.postOf(opportunity)
    return {
      accountId: account.id,
      accountLabel: account.label,
      channelId: channel.id,
      authority,
      hosts: missionHosts(authority.content.destination, channel.url),
      platform: channel.platform,
      facts,
      quoted: comment ? quote(comment) : post ? quotePost(post) : undefined,
      // While another task of the AI holds the account, the post says it waits for it, instead of looking stuck in "sending".
      waiting: (on) => {
        this.store.updateOpportunity(opportunity.id, { reason: on ? `Waiting for the AI to finish with ${account.label}.` : '' })
        this.store.notify()
      }
    }
  }

  /**
   * Nothing was submitted (the authority never saw a press), whatever the AI says. The wording is the application's; what the AI or the
   * site said travels apart, as a bounded `note`, for the owner to read and never for the log. Only what the application itself saw on
   * the page (a human check) makes the flow check the session; the AI's own words are shown and never classified.
   */
  private notSubmitted({ outcome, crash }: MissionEnd): MissionResult {
    if (!outcome) return { status: 'failed', error: `The AI browser stopped with an error. ${NOTHING_SUBMITTED} ${crash ?? ''}`.trim() }
    return stoppedByPage(outcome) ?? endedUnpressed(outcome)
  }

  /**
   * The control was pressed, or may have been. Whether the text is on the site is the application's own finding: the connector's list of
   * the account's own publications, matched on destination and text and created after this attempt began, and not one that belongs to
   * another confirmed send. Not found, or a site that cannot be read back: unknown, which blocks a resend.
   */
  private async readBack(attempt: SendAttempt, { outcome, crash }: MissionEnd): Promise<MissionResult> {
    const pressed = crash ? `The AI browser pressed the control and then stopped with an error (${crash}).` : 'The AI browser pressed the control.'
    const note = outcome?.reported ? aiSays(outcome.reported.reason) : undefined
    const unknown = (error: string): MissionResult => ({ status: 'unknown', error, note })
    // The site was still sending when the wait ended, and its page was left open to finish: nothing is looked for yet, because the post is not out
    // yet. The check of unknown results that runs every few minutes looks for it later.
    if (outcome?.sending?.state === 'still_sending') return unknown(stillSendingWords(outcome.sending.boundMs))
    // What cannot be read back is said so, and the finding is left to the owner, who looks at the page.
    if (!canLookFor(attempt.grant, attempt.pair.connector)) {
      return unknown(`${pressed} The app does not read this channel, so it cannot check that the post is up. Look at the page and tell the app whether it was published.`)
    }
    let ref: PublishedRef | null
    try {
      ref = await this.findPublication(attempt)
    } catch (error) {
      // The AI's own words are kept here as well: when the page could not be read they are the only account of what the press did.
      return unknown(`${pressed} The application could not check that the text is on the site (${errorMessage(error)}), so it is not known whether it was published.`)
    }
    if (ref) return { status: 'confirmed', url: ref.url, externalId: ref.externalId }
    return unknown(`${pressed} The application did not find the text on the site afterwards, so it is not known whether it was published.${videoHint(attempt.grant.request)}`)
  }

  /** Looks for the publication a few times: a site shows it a moment later. */
  private async findPublication({ pair, grant, attemptedAt }: SendAttempt): Promise<PublishedRef | null> {
    const request = { ...grant.request, attemptedAt }
    for (let attempt = 0; attempt < READ_BACK_TRIES; attempt++) {
      if (attempt > 0) await this.core.sleep(READ_BACK_DELAY_MS)
      const ref = await pair.connector.findPublished(pair.ctx, request)
      // A match that belongs to another confirmed send of this account is that other publication, not this one.
      if (ref && !(ref.externalId && this.store.externalIdUsed(ref.externalId, grant.account.id, grant.actionId))) return ref
    }
    return null
  }
}

/** The new post a reply answers, for the brief: who wrote it, its title and how its text begins. Data from the site, fenced as such. */
function quotePost(post: Discussion): string {
  const body = `${post.title} ${post.body}`.replace(/\s+/g, ' ').trim()
  return `${post.author} posted: ${body.length > 600 ? `${body.slice(0, 599)}…` : body}`
}

/** What a reply answers, for the brief: who wrote it and how it begins. It is data from the site and is fenced as such. */
function quote(comment: Comment): string {
  const body = comment.body.replace(/\s+/g, ' ').trim()
  return `${comment.author} wrote: ${body.length > 600 ? `${body.slice(0, 599)}…` : body}`
}
