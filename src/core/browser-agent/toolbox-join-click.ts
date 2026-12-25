// The one click a join mission makes (DEC-029).

import type { BrowserPage } from '../ports'
import type { McpToolResult } from '../mcp/protocol'
import { JOIN_AMBIGUOUS, JOIN_CHANGED, JOIN_CLICK_ONLY, JOIN_WRONG_PAGE, isJoinControl, joinNamesCommunity, type JoinSetup } from './join'
import { destinationMatches } from './post-submit'
import type { PageSnapshot } from './snapshot'
import { GONE, NOTHING_USABLE, NOT_SHOWN, elementIn, fail, hostAllowed } from './toolbox-answers'
import type { MissionPage } from './toolbox-page'

/**
 * Whether the click is on the Join button of the community, on the community's own page, judged on a fresh look
 * and on what the AI was shown (so a page that renumbered its controls cannot turn a Join into "Leave", or a "Leave" into a Join).
 * Everything else, a link, a field, "Joined", "Follow", "Join the conversation", "Join Reddit", is refused: this is an allowlist of one.
 * LIVE ACCEPTANCE: the name and the role Reddit's real Join control has in the snapshot are those the connector's pages suggest; if the
 * real control is named otherwise it is refused, and the AI reports needs_owner: nothing is pressed that is not recognised. Null when
 * the click may go on.
 */
export async function joinClickProblem(mission: MissionPage, page: BrowserPage, reference: string): Promise<McpToolResult | null> {
  const join = mission.deps.join
  if (!join) return null
  const now = await mission.observe(page)
  if (!now) return fail(NOTHING_USABLE)
  const problem = pageProblem(now, join, mission.deps.hosts) ?? controlProblem(now, mission.shown, join.community, reference)
  return problem === null ? null : fail(problem)
}

function pageProblem(now: PageSnapshot, join: JoinSetup, hosts: string[]): string | null {
  if (!hostAllowed(now.url, hosts)) return `The page is not on the platform (${hosts.join(', ')}). Use browser_navigate to go back.`
  if (!destinationMatches(now.url, join.destination, 'post', hosts, join.places)) return JOIN_WRONG_PAGE(join.community)
  if (now.humanCheck) return `Human check on the page: ${now.humanCheck}. Only a person can do it: use ask_owner.`
  return null
}

function controlProblem(now: PageSnapshot, lastShown: PageSnapshot | null, community: string, reference: string): string | null {
  const fresh = elementIn(now, reference)
  if (!fresh) return GONE(reference)
  const shown = elementIn(lastShown, reference)
  if (!shown) return NOT_SHOWN(reference)
  if (!isJoinControl(fresh, community) || !isJoinControl(shown, community)) return JOIN_CLICK_ONLY
  // the control the AI chose is the control that was shown to it: a page that renames or replaces it in between is looked at again
  if (fresh.name !== shown.name || fresh.role !== shown.role) return JOIN_CHANGED(reference)
  return onlyOneFor(now, community, reference) ? null : JOIN_AMBIGUOUS(community)
}

/** Whether no other control of the page could be the Join button of this community. */
function onlyOneFor(now: PageSnapshot, community: string, reference: string): boolean {
  // a bare "Join" is not bound to a community: when the page has several controls that pass, only the one named after this community
  // may be pressed, and when none is, nothing is (a sidebar's "Join" for another community looks exactly like the header's)
  const candidates = now.elements.filter((e) => isJoinControl(e, community))
  if (candidates.length <= 1) return true
  const named = candidates.filter((e) => joinNamesCommunity(e, community))
  return named.length === 1 && named[0]?.ref === reference
}
