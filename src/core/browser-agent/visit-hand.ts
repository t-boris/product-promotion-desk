// What the AI does to a page on its visit to a website (REQ-012): it opens addresses, scrolls, presses, types and chooses. An action is made in a step that
// runs, on the site, on an element the AI was shown; one that buys, publishes, deletes or submits something only after the owner allowed it.

import { oneLine } from '../assist/kit'
import type { McpToolResult } from '../mcp/protocol'
import { cleanText } from '../pipeline/triage-prompt'
import type { BrowserPage, PageStep } from '../ports'
import type { SnapshotElement } from './snapshot'
import { addressMeans, nameMeans, pressMeans } from './visit-consequence'
import { armGuardScript, DISARM_SCRIPT, HELD_SCRIPT, MARK_SCRIPT, MARKED_SCRIPT, pressFactsScript, readPressFacts, RELEASE_SCRIPT, type PressFacts } from './visit-guard'
import { fail, nameFor, ok, PRESS_MAX, START_FIRST, type Later, type Permit, type VisitHost, type VisitSetup } from './visit-setup'
import type { VisitSight } from './visit-sight'
import { onSite, plainAddress } from './visit-site'
import type { VisitSteps } from './visit-steps'

const TYPED_MAX = 500
const SETTLE_MS = 900
const REF = /^e\d{1,4}$/
const LINE_BREAK = /[\r\n\u0085\u2028\u2029]/
const LOOK_AGAIN = 'The page changed since you looked at it. Look again (browser_snapshot) and use a label from it.'

/** How an action waits for the owner: for a yes to one press, or for a sign-in. */
export interface VisitOwner {
  permit: Permit
  signIn(): Promise<McpToolResult>
}

export class VisitHand {
  private actedAt: number | null = null

  constructor(
    private readonly setup: VisitSetup,
    private readonly host: VisitHost,
    private readonly steps: VisitSteps,
    private readonly sight: VisitSight,
    private readonly owner: VisitOwner
  ) {}

  async scroll(direction: string, amount: string): Promise<McpToolResult> {
    if (direction !== 'down' && direction !== 'up') return fail('direction must be down or up.')
    return this.host.withPage(async (page) => {
      const outcome = await page.pageStep({ do: 'scroll', direction, amount: amount === 'half' ? 'half' : 'screen' }, [this.setup.site.host])
      if (outcome.status !== 'done') return fail(`Nothing happened: ${outcome.detail}`)
      this.sight.looked = false
      return ok(`Scrolled ${direction}. ${outcome.detail} Look at the page again (browser_snapshot).`)
    })
  }

  private async pace(): Promise<void> {
    const now = (this.setup.now ?? Date.now)()
    const wait = this.actedAt === null ? 0 : this.actedAt + this.setup.minGapMs - now
    if (wait > 0) await this.host.sleep(wait)
  }

  private touched(): void {
    this.sight.looked = false
    this.actedAt = (this.setup.now ?? Date.now)()
  }

  async navigate(address: string): Promise<McpToolResult> {
    if (this.steps.running === null) return fail(START_FIRST)
    if (!onSite(address, this.setup.site)) return fail(`Only pages of ${this.setup.site.host} are opened in this visit.`)
    if (addressMeans(address)) return fail('That address does something by itself instead of showing a page. Find its button on the site and press it (browser_click): the owner is asked then.')
    return this.host.withPage(async (page) => {
      await this.pace()
      await page.goto(address)
      this.touched()
      this.host.say(`Opened ${plainAddress(address)}`)
      return this.after(page, `Opened ${plainAddress(address)}.`)
    })
  }

  /** What the page became, in a few words: the AI looks for itself with browser_snapshot. */
  private async after(page: BrowserPage, what: string): Promise<McpToolResult> {
    await this.host.sleep(SETTLE_MS)
    const snapshot = await this.sight.observe(page)
    if (!snapshot) return ok(`${what} The page shows nothing yet; look at it with browser_snapshot in a moment.`)
    if (!onSite(snapshot.url, this.setup.site)) return ok(`${what} ${this.sight.elsewhere(snapshot)}`)
    return ok(`${what}\n${this.sight.headline(snapshot)}\nLook at the page with browser_snapshot.`)
  }

  /**
   * One action on an element: on the site, on an element the AI was shown and that is still the same, and never in a form that asks for a password. What
   * needs the owner is asked after the page was let go of, so nothing holds or reads it meanwhile.
   */
  private async act(reference: string, work: (page: BrowserPage, facts: PressFacts, element: SnapshotElement) => Promise<McpToolResult | Later>): Promise<McpToolResult> {
    if (this.steps.running === null) return fail(START_FIRST)
    if (!REF.test(reference)) return fail('ref must be a label from browser_snapshot, like e12.')
    const result = await this.host.withPage(async (page): Promise<McpToolResult | Later> => {
      await this.pace()
      const found = await this.find(page, reference)
      if ('text' in found) return found
      if (found.facts.secret || found.facts.withPassword) return { later: () => this.owner.signIn() }
      return work(page, found.facts, found.element)
    })
    return 'later' in result ? result.later() : result
  }

  /** The element as the page has it now, when it is still what the AI was shown. */
  private async find(page: BrowserPage, reference: string): Promise<{ facts: PressFacts; element: SnapshotElement } | McpToolResult> {
    const before = this.sight.shownElement(reference)
    if (!before) return fail(`${reference} is not in your last browser_snapshot. Look at the page and use a label from it.`)
    const now = await this.sight.observe(page)
    if (!now) return fail('The page shows nothing yet. Look again in a moment.')
    if (!onSite(now.url, this.setup.site)) return fail(this.sight.elsewhere(now))
    const element = now.elements.find((e) => e.ref === reference)
    if (!element || element.role !== before.role || element.name !== before.name) return fail(LOOK_AGAIN)
    const facts = readPressFacts(await page.read<unknown>(pressFactsScript(reference)))
    if (!facts) return fail(LOOK_AGAIN)
    return { facts: { ...facts, names: [...new Set([element.name, ...facts.names])].filter((name) => name !== '') }, element }
  }

  /** What the owner is asked about: the name that says what the press does, when the control has several. */
  private pressOf(facts: PressFacts): string {
    return nameFor([...facts.names].sort((a, b) => Number(nameMeans(b) !== null) - Number(nameMeans(a) !== null)), this.setup.language)
  }

  /** Presses an element, like a person with the mouse. */
  press(reference: string): Promise<McpToolResult> {
    return this.act(reference, (page, facts, element) => this.click(page, facts, element))
  }

  private async click(page: BrowserPage, facts: PressFacts, element: SnapshotElement): Promise<McpToolResult | Later> {
    if (facts.role === 'input:file') return fail('No file is given to a site in this visit.')
    const press = this.pressOf(facts)
    const verb = `Clicked "${press}"`
    const kind = pressMeans(facts)
    if (kind === null) return this.guarded(page, { do: 'click', ref: element.ref }, verb, press)
    return {
      later: () =>
        this.owner.permit(kind, press, () =>
          this.host.withPage(async (again) => {
            // The page may have changed while the owner thought: only the press they allowed is made.
            const found = await this.find(again, element.ref)
            if ('text' in found) return fail(`${found.text} The press the owner allowed was not made.`)
            if (this.pressOf(found.facts) !== press || pressMeans(found.facts) !== kind) return fail(LOOK_AGAIN)
            await again.read(DISARM_SCRIPT)
            return this.carryOut(again, { do: 'click', ref: element.ref }, verb)
          })
        )
    }
  }

  private async carryOut(page: BrowserPage, action: PageStep, verb: string): Promise<McpToolResult> {
    await page.read(MARK_SCRIPT)
    const outcome = await page.pageStep(action, [this.setup.site.host])
    this.touched()
    // A quick site is on its next page before the press could be seen in the old one: the press was made then.
    const led = action.do === 'click' && outcome.status === 'refused' && (await page.read<unknown>(MARKED_SCRIPT).catch(() => false)) !== true
    if (outcome.status !== 'done' && !led) return fail(`That did not work: ${outcome.detail} Look again with browser_snapshot.`)
    this.host.say(verb)
    return this.after(page, `${verb}.`)
  }

  /** A step that should send nothing. When the page sends a form all the same, the form is held, and the owner decides. */
  private async guarded(page: BrowserPage, action: PageStep, verb: string, press: string): Promise<McpToolResult | Later> {
    await page.read(armGuardScript())
    const result = await this.carryOut(page, action, verb)
    // A page that is gone has nothing to hold: it was opened by a link.
    const held = await page.read<unknown>(HELD_SCRIPT).catch(() => false)
    if (held !== true) {
      await page.read(DISARM_SCRIPT).catch(() => undefined)
      return result
    }
    return {
      later: () =>
        this.owner.permit(nameMeans(press) ?? 'submit', press, () =>
          this.host.withPage(async (again) => {
            if ((await again.read<unknown>(RELEASE_SCRIPT)) !== true) return fail(LOOK_AGAIN)
            this.touched()
            return this.after(again, `${verb}, and the form was sent.`)
          })
        )
    }
  }

  async type(reference: string, value: string): Promise<McpToolResult> {
    if (value === '' || value.length > TYPED_MAX) return fail(`value must be a text of 1 to ${TYPED_MAX} characters.`)
    // A line break is the Enter key to a page: it sends a form or a message.
    if (LINE_BREAK.test(value)) return fail('value must be one line: a line break would send the form.')
    return this.act(reference, async (page, _facts, element) => {
      const name = nameFor([element.name], this.setup.language)
      return this.guarded(page, { do: 'type', ref: reference, text: value }, `Typed "${oneLine(value, 60)}" into "${name}"`, name)
    })
  }

  async select(reference: string, option: string): Promise<McpToolResult> {
    if (option.trim() === '' || LINE_BREAK.test(option)) return fail('option must be the visible text of an option.')
    return this.act(reference, async (page, facts, element) => {
      const verb = `Chose "${oneLine(option, 60)}" in "${nameFor([element.name], this.setup.language)}"`
      const choice: PageStep = { do: 'select', ref: reference, text: option }
      const kind = nameMeans(option, true) ?? (/^(?:button|menuitem|link)$/.test(facts.role) ? pressMeans(facts) : null)
      const press = oneLine(cleanText(option), PRESS_MAX)
      if (kind === null) return this.guarded(page, choice, verb, press)
      return {
        later: () =>
          this.owner.permit(kind, press, () =>
            this.host.withPage(async (again) => {
              const found = await this.find(again, reference)
              if ('text' in found) return fail(`${found.text} The choice the owner allowed was not made.`)
              await again.read(DISARM_SCRIPT)
              return this.carryOut(again, choice, verb)
            })
          )
      }
    })
  }
}
