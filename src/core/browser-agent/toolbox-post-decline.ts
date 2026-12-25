// The one press after the press that published (post missions): declining an offer the site laid over the page.

import type { BrowserPage } from '../ports'
import type { McpToolResult } from '../mcp/protocol'
import { declinesOffer } from './post-submit'
import type { SnapshotElement } from './snapshot'
import { GONE, NOTHING_USABLE, elementIn, fail, oneLine } from './toolbox-answers'
import type { MissionPage } from './toolbox-page'
import type { PostForm } from './toolbox-post-form'
import { BEFORE_THE_PRESS, DECLINE_LOOK_FIRST, NOT_A_DECLINE, SUBMITTED } from './toolbox-words'

/**
 * The one press of a post mission after the press that published (the owner's decision of 2026-12-04). Facebook held an approved post behind an offer
 * to add a button to it ("Add button" / "Not now") and published nothing until it was answered, while the mission could press nothing. So once, a
 * click goes on when the control only declines (`declinesOffer`, on the AI's last look and on a fresh one), is new since the last look before the
 * press (in the same document; a new document is all new), and is on the approved page: a decline adds, changes and publishes nothing of
 * its own, and the post goes out as approved. The held-text guard is not asked, since the composer still holds the approved text behind the offer.
 * Every other click is refused with SUBMITTED, and so is every click after this one.
 */
export async function declineOffer(mission: MissionPage, form: PostForm, page: BrowserPage, reference: string): Promise<McpToolResult> {
  const unasked = mission.sessionProblem() ?? notAnOffer(mission, form, reference)
  if (unasked) return fail(unasked)
  await mission.pace()
  const over = mission.overNow() ?? mission.sessionProblem()
  if (over) return fail(over)
  const offer = await offerOnPage(mission, form, page, reference)
  return 'problem' in offer ? fail(offer.problem) : pressDecline(mission, form, page, offer.control)
}

/** Why the control, as the AI was last shown it, is not an offer to decline now, or null. */
function notAnOffer(mission: MissionPage, form: PostForm, reference: string): string | null {
  if (form.offerDeclined || form.beforePress === null) return SUBMITTED
  const seen = elementIn(mission.shown, reference)
  if (!seen) return `${SUBMITTED} ${DECLINE_LOOK_FIRST}`
  return declinesOffer(seen) ? null : `${SUBMITTED} ${NOT_A_DECLINE(seen.name)}`
}

/** The control on the page as it is now: on the approved page, still one that only declines, and not one the page held before the press. */
async function offerOnPage(mission: MissionPage, form: PostForm, page: BrowserPage, reference: string): Promise<{ control: SnapshotElement } | { problem: string }> {
  const now = await mission.observe(page)
  if (!now) return { problem: NOTHING_USABLE }
  const wrong = form.pageProblem(now)
  if (wrong) return { problem: wrong }
  const control = elementIn(now, reference)
  if (!control) return { problem: GONE(reference) }
  if (!declinesOffer(control)) return { problem: `${SUBMITTED} ${NOT_A_DECLINE(control.name)}` }
  const before = form.beforePress
  if (before?.refs.has(reference) && before.token === (await mission.documentToken(page))) return { problem: `${SUBMITTED} ${BEFORE_THE_PRESS(control.name)}` }
  return { control }
}

async function pressDecline(mission: MissionPage, form: PostForm, page: BrowserPage, control: SnapshotElement): Promise<McpToolResult> {
  const verb = `After the press, declined the site's offer: "${oneLine(control.name, 60)}"`
  const outcome = await page.pageStep({ do: 'click', ref: control.ref }, mission.deps.hosts)
  mission.touched()
  // As with the press that published: an answer the page gave before any input reached it (no such control, not the platform) leaves the press unused.
  if (outcome.status !== 'wrong_host' && outcome.status !== 'not_found') form.offerDeclined = true
  if (outcome.status === 'wrong_host') return fail('The page is not on the platform, so nothing was done.')
  mission.deps.say(outcome.status === 'done' ? verb : `${verb} (${outcome.detail})`)
  if (outcome.status !== 'done') return fail(`Nothing happened: ${outcome.detail}. The page may have changed; look again with browser_snapshot.`)
  return mission.afterStep(page, `${verb}. Nothing more is pressed in this mission: look at the page with browser_snapshot, then call report_result.`)
}
