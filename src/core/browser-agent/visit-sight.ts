// What the AI sees on its visit to a website (REQ-012): the page as it is read for it, without what a field for a password holds, and nothing of a page of
// another site.

import { noteProblem } from '../../shared/problems'
import { fence, oneLine } from '../assist/kit'
import type { McpToolResult } from '../mcp/protocol'
import { cleanText } from '../pipeline/triage-prompt'
import type { BrowserPage } from '../ports'
import { secretRefsScript } from './secret-fields'
import { describeScroll, parseSnapshot, renderElements, snapshotScript, type PageSnapshot, type SnapshotElement } from './snapshot'
import { fail, ok, type VisitHost, type VisitSetup } from './visit-setup'
import { onSite, plainAddress } from './visit-site'

const LOOK_TRIES = 4
const LOOK_AGAIN_MS = 900

export class VisitSight {
  /** The page as the AI was last shown it: the only labels it can use, and what each of them was. */
  private shown: PageSnapshot | null = null
  /** The AI has looked since its last action. */
  looked = false

  constructor(
    private readonly setup: VisitSetup,
    private readonly host: VisitHost
  ) {}

  /** The owner was at the page: what the AI was shown before says nothing of it any more. */
  forget(): void {
    this.looked = false
    this.shown = null
  }

  /** The element with this label, as the AI was last shown it. */
  shownElement(reference: string): SnapshotElement | undefined {
    return this.shown?.elements.find((e) => e.ref === reference)
  }

  /** The page as the AI reads it; `reminder` says what it is to do now. */
  async snapshot(reminder: () => string): Promise<McpToolResult> {
    return this.host.withPage(async (page) => {
      const snapshot = await this.observe(page)
      if (!snapshot) return fail('The page shows nothing yet. Wait a moment (browser_wait_for) and look again.')
      if (!onSite(snapshot.url, this.setup.site)) {
        this.shown = null
        return ok(this.elsewhere(snapshot))
      }
      this.shown = snapshot
      this.looked = true
      return ok([this.headline(snapshot), 'Usable elements:', fence('elements', cleanText(renderElements(snapshot))), 'Page text:', fence('page', cleanText(snapshot.text)), reminder()].join('\n'))
    })
  }

  async observe(page: BrowserPage): Promise<PageSnapshot | null> {
    for (let i = 0; i < LOOK_TRIES; i += 1) {
      try {
        const snapshot = parseSnapshot(await page.read<unknown>(snapshotScript()))
        if (snapshot && (snapshot.elements.length > 0 || snapshot.text.trim() !== '')) {
          this.setup.at(plainAddress(snapshot.url))
          return await this.withoutSecrets(page, snapshot)
        }
      } catch (error) {
        // The page is being replaced: look again.
        noteProblem('visit', 'A look at the page failed and is repeated', error)
      }
      await this.host.sleep(LOOK_AGAIN_MS)
    }
    return null
  }

  /** What a field for a password holds is taken out, also when its text is being shown. */
  private async withoutSecrets(page: BrowserPage, snapshot: PageSnapshot): Promise<PageSnapshot> {
    const refs = await page.read<unknown>(secretRefsScript())
    const secret = new Set(Array.isArray(refs) ? refs : [])
    const held = new Set(snapshot.elements.filter((e) => secret.has(e.ref) && e.value).map((e) => e.value as string))
    const elements = snapshot.elements.map((element): SnapshotElement => {
      if (!secret.has(element.ref) && !(element.value !== undefined && held.has(element.value))) return element
      const { value: _hidden, ...rest } = element
      return secret.has(element.ref) ? { ...rest, role: 'input:password' } : rest
    })
    return { ...snapshot, elements }
  }

  headline(snapshot: PageSnapshot): string {
    const lines = [`Address: ${plainAddress(snapshot.url)}`, `Title: ${oneLine(cleanText(snapshot.title), 120)}`]
    if (snapshot.humanCheck) lines.push(`A check that only a person can pass is on the page (${oneLine(snapshot.humanCheck, 80)}): call visit_sign_in, and the owner does it.`)
    if (snapshot.alerts.length > 0) lines.push(fence('messages', snapshot.alerts.map((alert) => oneLine(cleanText(alert), 200)).join('\n')))
    const scrolled = describeScroll(snapshot)
    if (scrolled) lines.push(scrolled)
    return lines.join('\n')
  }

  /** Of a page of another site, only its host is said: nothing it shows is for the AI. */
  elsewhere(snapshot: PageSnapshot): string {
    const host = (URL.canParse(snapshot.url) && new URL(snapshot.url).host) || 'another site'
    return `The window is on ${host}, which is not the site of this visit (${this.setup.site.host}), so what it shows is not read to you and nothing can be pressed there. If the site sent you there to sign in, call visit_sign_in; otherwise go back with browser_navigate.`
  }
}
