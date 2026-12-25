// The browser_* steps the AI takes itself: opening an address, clicking, choosing, typing, uploading, scrolling, keys and scripts. In a post or a join
// mission the guards of that mission decide first what may be opened or pressed.

import type { BrowserPage, PageStep } from '../ports'
import type { McpToolResult } from '../mcp/protocol'
import { destinationMatches } from './post-submit'
import { BAD_REF, HAS_PLACEHOLDER, REF, displayAddress, elementIn, fail, hostAllowed, ok, oneLine } from './toolbox-answers'
import { joinClickProblem } from './toolbox-join-click'
import type { MissionPage } from './toolbox-page'
import type { PeopleList } from './toolbox-people-list'
import { declineOffer } from './toolbox-post-decline'
import type { PostForm } from './toolbox-post-form'

const MAX_TEXT_VALUE = 2000
const MAX_EVALUATE_OUTPUT = 4000
const MAX_WAIT_MS = 30_000
const MIN_SHRINK_KB = 20
const MAX_SHRINK_KB = 10_000
const PLACEHOLDER_WHOLE = /^\{\{\s*([A-Z_]{1,20})\s*\}\}$/

/** What browser_type types: the text, the line for the owner, and the hosts it may be typed on when they are narrower than the mission's. */
interface Typing {
  text: string
  verb: string
  /** The AI chose the text itself, so the owner is told what it was. */
  chosen: boolean
  only?: string[]
}

export class PageActions {
  /** The drop-down the AI opened last: an option clicked next belongs to it. */
  private opened = ''

  constructor(
    private readonly mission: MissionPage,
    private readonly form: PostForm,
    private readonly people: PeopleList
  ) {}

  async navigate(url: string): Promise<McpToolResult> {
    const { hosts } = this.mission.deps
    if (!/^https?:\/\//i.test(url) || !hostAllowed(url, hosts)) return fail(`Only addresses on ${hosts.join(', ')} can be opened in this task.`)
    const outside = this.outsideMission(url)
    if (outside) return fail(outside)
    return this.mission.acting(async (page) => {
      await page.goto(url)
      this.mission.deps.say(`Opened ${displayAddress(url)}`)
      const result = await this.mission.afterStep(page, `Opened ${displayAddress(url)}.`)
      this.mission.touched()
      return result
    })
  }

  /** Why the address is not one this mission opens, or null. */
  private outsideMission(url: string): string | null {
    const { post, join, hosts } = this.mission.deps
    // A post mission starts on the approved destination and needs no other page: the host alone would let it open /logout, /settings or
    // an API address of the platform. The fence is that of a click. A site that sends the account to its sign-in page, or asks for a human
    // check, ends the mission as needs_owner (the AI reports it): it does not go around.
    if (post) {
      const { destination, kind } = post.authority.content
      if (!destinationMatches(url, destination, kind, hosts, post.places)) {
        return `A post mission opens only the approved page (${displayAddress(destination)})${kind === 'post' ? ' and the pages of its community' : ' and its thread'}, and ${displayAddress(url)} is not one of them. If the site asks the account to sign in, or shows a human check, call report_result with needs_owner and say so.`
      }
    }
    // A join mission opens the community's own pages and nothing else, for the same reason.
    if (join && !destinationMatches(url, join.destination, 'post', hosts, join.places)) return `A join mission opens only the pages of ${join.community}, and ${displayAddress(url)} is not one of them.`
    return null
  }

  async click(reference: string): Promise<McpToolResult> {
    if (!REF.test(reference)) return fail(BAD_REF)
    return this.mission.acting(
      async (page) => (await this.clickProblem(page, reference)) ?? this.clickOn(page, reference),
      (page) => declineOffer(this.mission, this.form, page, reference)
    )
  }

  /** Why the click is not made in this mission, or null when it goes on. */
  private async clickProblem(page: BrowserPage, reference: string): Promise<McpToolResult | null> {
    // A join mission never types, so no form holds text of its own making, and a page often has a search box with the community in it:
    // the held-text check is for the mission that publishes. What may be pressed is decided by `joinClickProblem` alone.
    const problem = (await this.form.clickProblem(page, reference)) ?? (await joinClickProblem(this.mission, page, reference))
    if (problem) return problem
    // Close or Discard of a form this mission did not fill is the one press that goes on while a field holds text: it publishes nothing.
    return this.form.discardsForeignForm(reference) ? null : this.form.handsOff(page, (await this.form.typedInForm(page)) ?? [])
  }

  private async clickOn(page: BrowserPage, reference: string): Promise<McpToolResult> {
    const label = this.mission.labelOf(reference)
    const role = this.mission.roleOf(reference)
    // The one press of a join mission is used up when it is attempted, not when it is known to have worked: a press that failed after
    // the mouse went down is not tried again by the AI, and the application reads the membership itself.
    if (this.mission.deps.join) this.mission.joined = true
    const result = await this.mission.stepOn(page, { do: 'click', ref: reference }, `Clicked "${label}"`, true)
    this.mission.touched()
    if (result.isError) return result
    // A drop-down opened by a click and an option clicked next: what was chosen belongs to the drop-down that was opened.
    if (role === 'combobox') this.opened = label
    else if (role === 'option' && this.opened) this.mission.deps.note(this.opened, label)
    return result
  }

  async select(reference: string, option: string): Promise<McpToolResult> {
    if (!REF.test(reference)) return fail(BAD_REF)
    if (!option || HAS_PLACEHOLDER.test(option)) return fail('option must be the visible text of an option.')
    // A choice in a list may be a click on anything that is not a list (the application opens it and picks): it is a click, and guarded as one.
    return this.mission.acting(async (page) => {
      const problem = (await this.form.clickProblem(page, reference, option)) ?? (await this.form.handsOff(page))
      if (problem) return problem
      const result = await this.mission.stepOn(page, { do: 'select', ref: reference, text: option }, `Chose "${oneLine(option, 60)}" in "${this.mission.labelOf(reference)}"`, false)
      this.mission.touched()
      if (!result.isError) this.mission.deps.note(this.mission.labelOf(reference), option)
      return result
    })
  }

  /** One step in a stretch of control of its own (the missions that type, press keys and upload: they have no phases to guard). */
  private async carryOut(step: PageStep, verb: string, afterwards: boolean, only?: string[]): Promise<McpToolResult> {
    return this.mission.deps.withPage((page) => this.mission.stepOn(page, step, verb, afterwards, only))
  }

  async type(reference: string, value: string, submit: boolean): Promise<McpToolResult> {
    if (!REF.test(reference)) return fail(BAD_REF)
    if (value.length > MAX_TEXT_VALUE) return fail(`The value is too long (at most ${MAX_TEXT_VALUE} characters).`)
    const typing = this.typingOf(value, reference)
    if ('problem' in typing) return fail(typing.problem)
    const result = await this.carryOut({ do: 'type', ref: reference, text: typing.text }, typing.verb, false, typing.only)
    if (result.isError) return result
    if (typing.chosen) this.mission.deps.note(this.mission.labelOf(reference), value)
    if (!submit) return result
    const pressed = await this.carryOut({ do: 'key', key: 'Enter' }, 'Pressed Enter', true)
    return pressed.isError ? pressed : ok(`${result.text} ${pressed.text}`)
  }

  /** A plain text the AI chose, or a value the application knows by the name it was given. */
  private typingOf(value: string, reference: string): Typing | { problem: string } {
    const name = PLACEHOLDER_WHOLE.exec(value)?.[1]
    if (name !== undefined) return this.namedValue(name, reference)
    if (HAS_PLACEHOLDER.test(value)) return { problem: 'A {{NAME}} must be the whole value; type it on its own.' }
    return { text: value, verb: `Typed "${oneLine(value, 60)}" into "${this.mission.labelOf(reference)}"`, chosen: true }
  }

  /** A value the application types by its name, `{{EMAIL}}`; a secret goes only into a password field and is never named in the line for the owner. */
  private namedValue(name: string, reference: string): Typing | { problem: string } {
    const { values } = this.mission.deps
    const known = values[name]
    if (!known) return { problem: `{{${name}}} is not one of the values you were given (${Object.keys(values).map((n) => `{{${n}}}`).join(', ') || 'none'}).` }
    const element = elementIn(this.mission.last, reference)
    if (known.secret && element?.role !== 'input:password') {
      return { problem: element ? `{{${name}}} is a secret and goes only into a password field; ${reference} is not one.` : `Look at the page first (browser_snapshot): {{${name}}} goes only into a password field and ${reference} is not on the page you have seen.` }
    }
    const what = name === 'EMAIL' ? 'the e-mail address' : `{{${name}}}`
    return { text: known.value, verb: `Typed ${known.secret ? 'the password' : what} into "${this.mission.labelOf(reference)}"`, chosen: false, only: known.hosts }
  }

  async upload(reference: string, name: string, shrinkToKb: number): Promise<McpToolResult> {
    if (!REF.test(reference)) return fail(BAD_REF)
    const { files } = this.mission.deps
    const file = files?.[name]
    if (!file) return fail(`There is no file called "${name}" (${Object.keys(files ?? {}).join(', ') || 'none was given'}).`)
    const wrong = this.notFileInput(reference)
    if (wrong) return fail(wrong)
    const copy = shrinkToKb > 0 ? await this.smallerCopy(file.path, shrinkToKb) : { path: file.path, note: '' }
    if ('problem' in copy) return fail(copy.problem)
    return this.carryOut({ do: 'upload', ref: reference, path: copy.path }, `Uploaded ${file.describe}${copy.note} into "${this.mission.labelOf(reference)}"`, true)
  }

  private notFileInput(reference: string): string | null {
    const element = elementIn(this.mission.last, reference)
    if (!element) return `Look at the page first (browser_snapshot): ${reference} is not on the page you have seen.`
    return element.role === 'input:file' ? null : `${reference} is not a file input (it is ${element.role}). A file goes into an element listed as input:file.`
  }

  private async smallerCopy(path: string, limitKb: number): Promise<{ path: string; note: string } | { problem: string }> {
    if (limitKb < MIN_SHRINK_KB || limitKb > MAX_SHRINK_KB) return { problem: `shrink_to_kb must be between ${MIN_SHRINK_KB} and ${MAX_SHRINK_KB}.` }
    if (!this.mission.deps.shrink) return { problem: 'The application cannot make a picture smaller here. Report needs_owner and say which size the site wants.' }
    try {
      return { path: await this.mission.deps.shrink(path, Math.floor(limitKb * 1024)), note: ` (made smaller, under ${limitKb} KB)` }
    } catch (error) {
      return { problem: `The picture could not be made smaller: ${error instanceof Error ? error.message : String(error)}` }
    }
  }

  /**
   * A turn of the mouse wheel over the page, as a person scrolls to look. It changes nothing on the site, so it is allowed wherever a look is
   * (a post mission too, even with text in a form: scrolling to a button is not a press), and only on a page of the platform.
   */
  async scroll(direction: string, amount: string): Promise<McpToolResult> {
    if (direction !== 'down' && direction !== 'up') return fail('direction must be down or up.')
    const size = amount === 'half' ? 'half' : 'screen'
    return this.mission.deps.withPage(async (page) => {
      // A list of people scrolls in a box of the open dialog: the wheel is turned over that box, wherever the dialog stands in the window.
      const outcome = await page.pageStep({ do: 'scroll', direction, amount: size, ...(this.mission.deps.watch?.people ? { dialog: true } : {}) }, this.mission.deps.hosts)
      if (outcome.status === 'wrong_host') return fail('The page is not on the platform, so nothing was done. Use browser_navigate to go back to it.')
      this.mission.deps.say(`Scrolled ${direction}`)
      this.people.scrolled(direction === 'down' && outcome.status === 'done')
      if (outcome.status !== 'done') return fail(`Nothing happened: ${outcome.detail}. Look again with browser_snapshot.`)
      return ok(`Scrolled ${direction}${size === 'half' ? ' by half a screen' : ''}. ${outcome.detail} Look at the page again (browser_snapshot) to see what is on the screen now.`)
    })
  }

  async pressKey(key: string): Promise<McpToolResult> {
    if (key !== 'Enter' && key !== 'Tab' && key !== 'Escape') return fail('key must be Enter, Tab or Escape.')
    return this.carryOut({ do: 'key', key }, `Pressed ${key}`, true)
  }

  async evaluate(script: string): Promise<McpToolResult> {
    if (!script.trim()) return fail('script is empty.')
    const { deps } = this.mission
    return deps.withPage(async (page) => {
      // The same fence as browser_navigate and every page step: a script runs only on a page of the platform, never on a page the
      // account was sent to (a link, a redirect). An address that cannot be read is not on the platform.
      if (!hostAllowed(await page.url(), deps.hosts)) return fail(`The page is not on the platform (${deps.hosts.join(', ')}), so no script was run. Use browser_navigate to go back.`)
      const value = await page.read<unknown>(`(async () => {\n${script}\n})()`)
      deps.say('Ran a script in the page')
      const json = value === undefined ? 'undefined' : JSON.stringify(value)
      return ok(json.length > MAX_EVALUATE_OUTPUT ? `${json.slice(0, MAX_EVALUATE_OUTPUT)}… (cut)` : json)
    })
  }

  async waitFor(text: string, ms: number): Promise<McpToolResult> {
    const limit = Math.min(Math.max(ms, 0) || (text ? 10_000 : 1000), MAX_WAIT_MS)
    return this.mission.deps.withPage(async (page) => {
      if (!text) {
        await this.mission.deps.sleep(limit)
        return ok(`Waited ${limit} ms.`)
      }
      const script = `document.body ? document.body.innerText.toLowerCase().includes(${JSON.stringify(text.toLowerCase())}) : false`
      for (let waited = 0; waited < limit; waited += 500) {
        if (await page.read<boolean>(script)) return ok(`The page shows "${oneLine(text, 60)}".`)
        await this.mission.deps.sleep(500)
      }
      return fail(`The page did not show "${oneLine(text, 60)}" within ${limit} ms.`)
    })
  }
}
