// How a mission that only looks reaches a page (watch_open, watch_back): the application opens the address itself, and nothing is clicked.

import type { BrowserPage } from '../ports'
import type { McpToolResult } from '../mcp/protocol'
import type { PeopleSetup } from './audience'
import { FOLLOWERS_NOT_OPENED, openFollowersList, type FollowersPressOutcome } from './followers-press'
import { BAD_REF, REF, displayAddress, elementIn, fail } from './toolbox-answers'
import { lookingAt } from './toolbox-mode'
import { SETTLE_MS, type MissionPage } from './toolbox-page'
import type { PeopleList } from './toolbox-people-list'
import { canonicalWatchUrl, openProblem } from './watch'

type ListPress = NonNullable<PeopleSetup['listPress']>

/** The address to open, and the page whose link it is (null for a place of the brief). */
interface Target {
  address: string
  from: string | null
}

export class LookPages {
  /** A reading of people: the page the current one was opened from by a link (a list of likes is opened from its post); null after a place or a way back. */
  openedFrom: string | null = null
  /** A followers reading whose list opens by the application's one press: how that press went; null while it was not made. It is made once. */
  private listPressed: FollowersPressOutcome | null = null
  /** The list the AI opened the post it is on from (`watch_back` goes there), and whether it is on a post now. */
  private listUrl: string | null = null
  private onPost = false

  constructor(
    private readonly mission: MissionPage,
    private readonly people: PeopleList
  ) {}

  /**
   * The one way a watch mission reaches a page: the application opens the address itself (a goto, never a click), and only an address of the
   * platform that the AI was shown. `place` is one of the pages the brief listed; `ref` is a link of the LAST browser_snapshot (an element that is
   * not a link, an address off the platform, a `javascript:` link, a page that signs the account out, a label the page did not show are refused).
   */
  async open(reference: string, place: number | null): Promise<McpToolResult> {
    const watch = lookingAt(this.mission.deps)
    if (!watch) return fail('There is no tool called "watch_open" in this mission.')
    if ((place === null) === (reference === '')) return fail('Give exactly one of ref (a link of your last browser_snapshot) or place (a number of the pages your brief lists).')
    const target = place === null ? this.shownLink(reference) : placeOfBrief(watch.places, place)
    if ('problem' in target) return fail(target.problem)
    const problem = openProblem(target.address, this.mission.deps.hosts)
    if (problem) return fail(problem)
    const press = this.pressAt(place)
    if (press && this.listPressed?.opened) return fail('The application opened the list of followers once in this reading, and it is not opened again. Read it where it is: browser_snapshot, then browser_scroll.')
    return this.mission.acting(async (page) => {
      await page.goto(target.address)
      this.openedFrom = place === null ? canonicalWatchUrl(target.from, this.mission.deps.hosts) : null
      this.people.left()
      if (press) return this.pressForFollowers(page, press, target.address)
      this.keepTheWayBack(place, target.from)
      return this.arrived(page, `Opened ${displayAddress(target.address)}`, `Opened ${displayAddress(target.address)}.`)
    })
  }

  async back(): Promise<McpToolResult> {
    if (!lookingAt(this.mission.deps)) return fail('There is no tool called "watch_back" in this mission.')
    const list = this.listUrl
    if (!this.onPost || !list || openProblem(list, this.mission.deps.hosts) !== null) return fail('There is no list to go back to: you are on a list page already. Open another page with watch_open.')
    return this.mission.acting(async (page) => {
      await page.goto(list)
      this.openedFrom = null
      this.people.left()
      this.onPost = false
      return this.arrived(page, `Back to ${displayAddress(list)}`, `Back on ${displayAddress(list)}.`)
    })
  }

  /** The place where the application opens the list of followers by its one press. Opening it again would close the open list for good. */
  private pressAt(place: number | null): ListPress | undefined {
    const press = this.mission.deps.watch?.people?.listPress
    return place !== null && press?.place === place ? press : undefined
  }

  /** A page opened from a list is a post: `watch_back` returns to that list. A place is a list itself. */
  private keepTheWayBack(place: number | null, from: string | null): void {
    if (place !== null) {
      this.listUrl = null
      this.onPost = false
    } else if (!this.onPost) {
      this.listUrl = from
      this.onPost = true
    }
  }

  /** Another page is open: the labels of the last snapshot are not its labels. */
  private async arrived(page: BrowserPage, line: string, what: string): Promise<McpToolResult> {
    this.mission.shown = null
    this.mission.deps.say(line)
    const result = await this.mission.afterStep(page, what)
    this.mission.touched()
    return result
  }

  /**
   * The account's own profile was opened in a followers reading on a site that shows the list only after a press: the application presses the
   * count of followers itself, once in the reading, and says what came of it. The AI named nothing and has no tool that presses; when the list does
   * not open, nothing else is pressed and it is not tried again.
   */
  private async pressForFollowers(page: BrowserPage, press: ListPress, address: string): Promise<McpToolResult> {
    const { deps } = this.mission
    this.listUrl = null
    this.onPost = false
    this.mission.shown = null
    const again = this.listPressed !== null
    if (!again) {
      await deps.sleep(SETTLE_MS)
      this.listPressed = await openFollowersList(page, { handle: press.handle, hosts: deps.hosts, sleep: deps.sleep })
      press.done(this.listPressed)
    }
    this.mission.touched()
    if (!this.listPressed?.opened) {
      deps.say('The list of followers did not open')
      return fail(`Opened ${displayAddress(address)}. ${FOLLOWERS_NOT_OPENED} ${again ? 'It was tried once in this reading and is not tried again.' : 'The application tries it once and presses nothing else.'} You have no tool that opens it. If the page asks to sign in or shows a human check (browser_snapshot shows it), call report_result with needs_owner and say what it shows; otherwise call report_result with failed and say that the list of followers did not open.`)
    }
    deps.say('Opened the list of followers')
    return this.mission.afterStep(page, `Opened ${displayAddress(address)}, and the application opened the list of followers on it. It is in a dialog: look at it with browser_snapshot and read it there.`)
  }

  /** The link the AI named, as its last browser_snapshot showed it. */
  private shownLink(reference: string): Target | { problem: string } {
    if (!REF.test(reference)) return { problem: BAD_REF }
    const shown = elementIn(this.mission.shown, reference)
    if (!shown) return { problem: `${reference} is not in your last browser_snapshot. Look at the page (browser_snapshot) and use a label from it.` }
    if (shown.role !== 'link' || !shown.href) return { problem: `${reference} is not a link with an address. Only links are opened in this mission, and nothing is clicked.` }
    return { address: shown.href, from: this.mission.shown?.url ?? null }
  }
}

/** A page of the brief by its number, from 1. */
function placeOfBrief(places: string[], place: number): Target | { problem: string } {
  const address = Number.isInteger(place) ? places[place - 1] : undefined
  return address ? { address, from: null } : { problem: `place must be a whole number from 1 to ${places.length}.` }
}
