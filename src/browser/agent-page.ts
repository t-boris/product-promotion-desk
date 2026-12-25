// The agent's page: raw operations on a WebContents. Authorization and the hand-over to the user are enforced by
// ControlledSession (src/core/browser-session.ts); this class only performs the page operations.

import { noteProblem } from '../shared/problems'
import type { WebContents } from 'electron'
import type { PageStep, PageStepResult } from '../core/ports'
import { withTimeout } from './poll'
import { fileInputScript } from './page-scripts'
import { ScriptedPage } from './script-page'
import { holdMs, pacing, putFile, runPageStep, type StepDriver } from './step-runner'
import { isAbortedNavigation, normalizeBrowserUrl } from './targets'

const DEFAULT_LOAD_TIMEOUT_MS = 30_000
const READ_TIMEOUT_MS = 45_000

/** The agent's page and whatever hosts it; `dispose` releases both. */
export interface AgentSurface {
  contents: WebContents
  dispose(): void
  /** Shows the window the page lives in, so the owner watches the AI work in it (DEC-018); `focus` also puts it in front of the owner's windows; `title` says what it is for. */
  reveal?(focus: boolean, title?: string): void
  /** How many units of the window's input one pixel of the page is, for a place and for a wheel turn; 1 when left out. */
  input?(): { place: number; wheel: number }
}

export class ElectronRawPage extends ScriptedPage {
  private surface: AgentSurface | null = null
  private readonly focusEmulated = new WeakSet<WebContents>()

  /**
   * `create` builds the hidden page; it is called again if the previous one was destroyed or crashed. `onDispose` is told when the page is let
   * go of for good, so whoever tracks it can forget it.
   */
  constructor(
    private readonly create: (visible?: boolean) => AgentSurface,
    private readonly onDispose?: () => void
  ) {
    super()
  }

  private live(visible = false): WebContents {
    if (!this.surface || this.surface.contents.isDestroyed()) {
      this.surface?.dispose()
      this.surface = this.create(visible)
    }
    return this.surface.contents
  }

  /** Shows the window of the page (creating the page visible from the start if there is none yet). */
  reveal(focus: boolean, title?: string): void {
    this.live(true)
    this.surface?.reveal?.(focus, title)
  }

  /** URL currently loaded, without creating a page. Used to offer the same address to the user. */
  currentUrl(): string | null {
    const contents = this.surface?.contents
    return contents && !contents.isDestroyed() ? contents.getURL() || null : null
  }

  /** The page's contents when it exists, without creating one: for looking at the page, never for acting on it. */
  existingContents(): WebContents | null {
    const contents = this.surface?.contents
    return contents && !contents.isDestroyed() ? contents : null
  }

  dispose(): void {
    const contents = this.surface?.contents
    if (contents && !contents.isDestroyed() && contents.debugger.isAttached()) {
      try {
        contents.debugger.detach()
      } catch (error) {
        // Usually already detached while closing.
        noteProblem('browser', 'The page was not let go of cleanly', error)
      }
    }
    this.surface?.dispose()
    this.surface = null
    this.onDispose?.()
  }

  async goto(url: string, options?: { timeoutMs?: number }): Promise<void> {
    const target = normalizeBrowserUrl(url)
    const contents = this.live()
    const timeoutMs = options?.timeoutMs ?? DEFAULT_LOAD_TIMEOUT_MS
    try {
      await withTimeout(contents.loadURL(target), timeoutMs, `Timed out loading ${new URL(target).host}`)
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Timed out')) contents.stop()
      // A redirect can reject the original navigation although the final page loaded fine.
      else if (isAbortedNavigation(error) && !contents.isDestroyed() && !contents.isLoading() && contents.getURL() !== '') return
      throw error
    }
  }

  async url(): Promise<string> {
    return this.live().getURL()
  }

  async read<T>(script: string): Promise<T> {
    // userGesture=false: reading must never look like a user action to the page.
    return withTimeout(this.live().executeJavaScript(script, false) as Promise<T>, READ_TIMEOUT_MS, 'The page did not answer in time')
  }

  /**
   * One step of the browser agent (DEC-017): the logic is in step-runner.ts, shared with every other back end; this page only says how
   * a mouse press, a key, text and a file reach a WebContents.
   */
  async pageStep(step: PageStep, hosts: string[], alive?: () => void): Promise<PageStepResult> {
    return runPageStep(this.driver(this.live()), step, hosts, alive)
  }

  private driver(contents: WebContents): StepDriver {
    const units = (): { place: number; wheel: number } => this.surface?.input?.() ?? { place: 1, wheel: 1 }
    const at = (x: number, y: number): { x: number; y: number } => ({ x: Math.round(x * units().place), y: Math.round(y * units().place) })
    return {
      currentUrl: () => contents.getURL(),
      read: (script) => this.read(script),
      // Never call `contents.focus()` or `win.focus()`: on macOS/Linux that pulls the owner out of whatever window
      // they are typing in. Instead, enable Blink focus emulation via CDP (`Emulation.setFocusEmulationEnabled`),
      // which leaves OS window focus completely untouched while allowing Chromium to deliver native trusted
      // focus/focusin/blur/focusout events and `document.hasFocus() === true` (required by Instagram's Lexical editor).
      focus: () => this.ensureEmulatedFocus(contents),
      pressKey: async (key) => {
        const spec = KEYS[key]
        contents.sendInputEvent({ type: 'keyDown', keyCode: spec.keyCode })
        if (spec.char) contents.sendInputEvent({ type: 'char', keyCode: spec.char })
        contents.sendInputEvent({ type: 'keyUp', keyCode: spec.keyCode })
      },
      mouseMove: async (x, y) => void contents.sendInputEvent({ type: 'mouseMove', ...at(x, y) }),
      mouseClick: async (x, y) => {
        contents.sendInputEvent({ type: 'mouseDown', ...at(x, y), button: 'left', clickCount: 1 })
        await pacing.sleep(holdMs())
        contents.sendInputEvent({ type: 'mouseUp', ...at(x, y), button: 'left', clickCount: 1 })
      },
      // Chromium counts a wheel turn up as positive; the step runner says positive is down.
      wheel: async (x, y, dy) => void contents.sendInputEvent({ type: 'mouseWheel', ...at(x, y), deltaX: 0, deltaY: -dy * units().wheel, canScroll: true }),
      insertText: (text) => contents.insertText(text).then(() => undefined),
      typeKeys: (text) => this.typeWithDebugger(contents, text),
      attachFile: (expression, paths, what) => this.attach(contents, expression, paths, what)
    }
  }

  /** Sets the files of an <input type=file> through the DevTools protocol (a script cannot do this). */
  async uploadFile(selector: string, path: string): Promise<void> {
    await putFile(this.driver(this.live()), fileInputScript(selector), path, selector)
  }

  /** Enables Blink focus emulation on this WebContents via CDP so focus/blur fire natively without stealing OS focus. */
  private async ensureEmulatedFocus(contents: WebContents): Promise<void> {
    if (contents.isDestroyed()) return
    const debuggerApi = contents.debugger
    if (this.focusEmulated.has(contents) && debuggerApi.isAttached()) return
    try {
      if (!debuggerApi.isAttached()) debuggerApi.attach('1.3')
      await debuggerApi.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true })
      this.focusEmulated.add(contents)
    } catch (error) {
      // The page is worked on all the same: DevTools may be attached to it already.
      noteProblem('browser', 'The page does not count as the one in front', error)
    }
  }

  /** Dispatches real trusted CDP keyDown/keyUp events per character so Lexical/Draft.js editors update React state even when unfocused. */
  private async typeWithDebugger(contents: WebContents, text: string): Promise<void> {
    await withDebugger(contents, async (debuggerApi) => {
      for (const ch of text) {
        if (ch !== '\r') await pressCharacter(debuggerApi, ch)
      }
    })
  }

  private async attach(contents: WebContents, expression: string, paths: string[], what: string): Promise<void> {
    await withDebugger(contents, async (debuggerApi) => {
      const evaluated = (await debuggerApi.sendCommand('Runtime.evaluate', { expression, returnByValue: false })) as {
        result?: { objectId?: string }
      }
      const objectId = evaluated.result?.objectId
      if (!objectId) throw new Error(`Could not upload: no file input matches "${what}".`)
      await debuggerApi.sendCommand('DOM.setFileInputFiles', { files: paths, objectId })
    })
  }
}

type DebuggerApi = WebContents['debugger']

/** Runs `work` with the DevTools protocol attached to the page, and lets go of it after only when it was attached for this. */
async function withDebugger(contents: WebContents, work: (debuggerApi: DebuggerApi) => Promise<void>): Promise<void> {
  const debuggerApi = contents.debugger
  const attachedHere = !debuggerApi.isAttached()
  if (attachedHere) debuggerApi.attach('1.3')
  try {
    await work(debuggerApi)
  } finally {
    if (attachedHere && debuggerApi.isAttached()) debuggerApi.detach()
  }
}

/** Presses and lets go of the key of one character; a line break is the Enter key. */
async function pressCharacter(debuggerApi: DebuggerApi, ch: string): Promise<void> {
  if (ch === '\n') {
    await debuggerApi.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
    await debuggerApi.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
    return
  }
  await debuggerApi.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch, unmodifiedText: ch })
  await debuggerApi.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key: ch })
}

const KEYS: Record<'Enter' | 'Tab' | 'Escape', { keyCode: string; char?: string }> = {
  Enter: { keyCode: 'Enter', char: '\r' },
  Tab: { keyCode: 'Tab' },
  Escape: { keyCode: 'Escape' }
}
