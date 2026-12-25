// One mission of the AI that reads a list of people (the followers of the account, or who liked its posts) in the account's browser: what it is
// told, how it is started, and what it came to in words for the owner. What each list keeps is in audience-followers.ts and audience-likers.ts.
import { ApiError } from '../../shared/api'
import { platformLabel } from '../../shared/post-format'
import type { Account, Channel } from '../../shared/types'
import type { PeopleSetup } from '../browser-agent/audience'
import type { OwnPostBrief } from '../browser-agent/post-numbers'
import type { WatchBrief, WatchOutcome } from '../browser-agent/watch'
import type { Core } from '../core'
import type { AudienceRow, AudienceRows } from './audience-rows'
import { channelNameOf, signInProblem, tryLaterProblem, type AudienceWay } from './audience-ways'
import { NOT_STARTED } from './browser-watch'
import { errorMessage } from './util'

export const NO_FOLLOWERS_FOUND = 'No list of followers was found on the page.'
export const NO_LIKES_FOUND = 'No list of likes was found under the posts.'
const NO_LIST_FOUND: Record<PeopleSetup['kind'], string> = { followers: NO_FOLLOWERS_FOUND, likers: NO_LIKES_FOUND }

/** A reading of one channel in its account's browser: everything both lists need. */
export interface BrowserReading {
  core: Core
  rows: AudienceRows
  channel: Channel
  account: Account
  how: AudienceWay
  scheduled: boolean
}

/** What the brief of one mission says beyond the channel and the product. */
export interface PeopleTask {
  places: { label: string; url: string }[]
  posts: OwnPostBrief[]
  maxCalls: number
  people: Omit<PeopleSetup, 'platform' | 'posts'>
}

/** What a mission came to, for the row of the channel. `tried` false: the reading did not happen and is for the next scan (the browser was busy). */
export interface Verdict {
  tried: boolean
  problem: string
  /** The site itself stopped the reading (a sign-in, a human check, "try later"): it is not asked for the other list now. */
  blocks?: boolean
}

function briefOf({ core, channel, account }: BrowserReading, task: PeopleTask): WatchBrief {
  const product = core.repos.product(channel.productId)
  return {
    platform: platformLabel(channel.platform),
    channelTarget: channelNameOf(channel),
    channelUrl: channel.url,
    accountLabel: account.label,
    accountIdentity: account.identity,
    product: { name: product.name, websiteUrl: product.websiteUrl, description: null },
    goals: [],
    topics: [],
    queries: [],
    languages: channel.settings.languages,
    places: task.places,
    mode: task.people.kind,
    ownPosts: task.posts,
    firstLook: false,
    lookBackDays: 0,
    since: core.clock.now().toISOString(),
    known: [],
    maxPosts: task.posts.length,
    maxCalls: task.maxCalls
  }
}

/** Starts one mission. A verdict instead of an outcome: it could not start, and for a reason that is nobody's failure (the account is busy) the reading is left for later. */
export async function startReading(reading: BrowserReading, task: PeopleTask): Promise<WatchOutcome | Verdict> {
  const { core, channel, account, how, scheduled } = reading
  const brief = briefOf(reading, task)
  const missions = core.services.watchMissions
  if (!missions) return { tried: false, problem: '' }
  try {
    // Followers and likers are read on the owner's own place, so the account check comes first (DEC-105). `audienceWay` gives a browser reading only to
    // a channel `ownPlace` calls the owner's own, so `true` here never checks a stranger's page.
    return await missions.watch({ accountId: account.id, channelId: channel.id, hosts: how.hosts ?? [], brief, record: () => ({ stored: 0, known: 0 }), people: { ...task.people, posts: task.posts.length, platform: channel.platform }, checkAccount: true, scheduled })
  } catch (error) {
    if (error instanceof ApiError && error.code === 'not_ready') return { tried: false, problem: signInProblem(channel.platform) }
    if (error instanceof ApiError && NOT_STARTED.has(error.code)) return { tried: false, problem: '' }
    return { tried: true, problem: `The reading stopped because of an error: ${errorMessage(error)}` }
  }
}

/**
 * Keeps why a mission did not run. One that broke at its start was a try (`triedNow` marks its time, and the next one waits its day); one that could
 * not start (a busy account) leaves the time alone.
 */
export function saveNotRun({ rows, channel }: BrowserReading, verdict: Verdict, triedNow: Partial<AudienceRow>): void {
  if (verdict.problem) rows.save(channel.id, { problem: verdict.problem, ...(verdict.tried ? triedNow : {}) })
}

/**
 * What a mission that ran says, in words for the owner: what stopped it, or why it ended with nobody read. '' only when it read somebody (`read`
 * is how many people it recorded): a reading without a result always says why.
 */
export function verdictOf(channel: Channel, outcome: WatchOutcome, read: number, kind: PeopleSetup['kind']): Verdict {
  if (outcome.ended === 'busy') return { tried: false, problem: '' }
  const problem = stoppedBySite(channel.platform, outcome)
  if (problem !== null) return { tried: true, blocks: true, problem }
  return { tried: true, problem: read > 0 ? '' : whyNobody(outcome, kind) }
}

/** What the site itself stopped the reading with: a human check, "try later", a sign-in. Null when it did not, or the owner stopped the AI. */
function stoppedBySite(platform: string, outcome: WatchOutcome): string | null {
  const { reported } = outcome
  if (outcome.ended === 'stopped') return null
  if (outcome.humanCheck) return `${platformLabel(platform)} shows a human check (${outcome.humanCheck}): solve it in this account's browser window. The next reading is tried in a day.`
  if (outcome.warning || (reported?.status === 'failed' && /try again|later|too (?:fast|many|often)|slow down|temporar/i.test(reported.reason))) return tryLaterProblem(platform)
  // A look asks the owner for one thing only: the site wants the account signed in (a human check was told apart above).
  return reported?.status === 'needs_owner' ? signInProblem(platform) : null
}

function whyNobody(outcome: WatchOutcome, kind: PeopleSetup['kind']): string {
  const { reported } = outcome
  if (outcome.ended === 'stopped') return 'The reading was stopped before anybody was read.'
  if (outcome.ended === 'error') return `The reading stopped because of an error: ${outcome.error ?? 'unknown error'}`
  if (reported?.status === 'failed') return `The AI could not read the list: ${reported.reason || 'it gave no reason.'}`
  if (outcome.ended === 'timeout') return 'The AI did not get to the list in the time of one reading.'
  // The AI said it was done and recorded nobody: its own sentence says why, when it gave one.
  const reason = reported?.reason.trim()
  return reason ? `Nobody was read: ${reason}` : NO_LIST_FOUND[kind]
}
