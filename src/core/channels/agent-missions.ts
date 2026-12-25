// The kinds of mission the AI does in an account's browser: who starts each, how long and how many calls it has, and what is said of it.

import type { MissionKind } from '../../shared/types'
import { ACCOUNT_CHECK_MAX_CALLS, ACCOUNT_CHECK_TIMEOUT_MS } from '../browser-agent/account-check'
import { RESEARCH_MAX_CALLS, RESEARCH_TIMEOUT_MS } from '../browser-agent/research'
import { WATCH_MAX_CALLS, WATCH_TIMEOUT_MS } from '../browser-agent/watch'

/** A mission is minutes, not hours: a run that has not ended after this long is stopped. */
const RUN_TIMEOUT_MS = 30 * 60 * 1000
/** A publication is one form: a quarter of an hour and a hundred calls are generous, and the owner may need that long for a CAPTCHA. */
const POST_TIMEOUT_MS = 15 * 60 * 1000
const POST_MAX_CALLS = 100
/** Joining is one press: ten minutes and forty calls are generous (a CAPTCHA, a sign-in), and the pause between actions is that of a post. */
const JOIN_TIMEOUT_MS = 10 * 60 * 1000
const JOIN_MAX_CALLS = 40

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

export const MISSIONS: Record<MissionKind, MissionSpec> = {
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

/** Whether a kind of mission only looks: such missions may run side by side, and they give way to one that acts. */
export const onlyLooks = (kind: MissionKind): boolean => kind === 'watch' || kind === 'research'

/** What a look that gave way says in its run and in the log, for the kind of mission it gave way to. */
export function gaveWayWords(target: string | null, kind: MissionKind): string {
  const what = target === null ? 'Stopped the search for trends' : `Stopped looking at ${target}`
  return `${what} so that ${kind === 'post' ? "the owner's post could be sent" : "the owner's task could start"}.`
}

/** What differs between the two missions that only look: what is said when the owner takes the browser, when the time is up, and what the log says it did. */
export const LOOKS = {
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
