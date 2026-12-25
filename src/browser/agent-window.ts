// The window the AI's page lives in: one page, out of the owner's sight until it is shown to them. Used by the pages of accounts and by the visit to a
// website for a video, which differ in size and in what the page may do.

import { BaseWindow, WebContentsView, type BaseWindowConstructorOptions, type WebContents, type WebPreferences } from 'electron'
import type { AgentSurface } from './agent-page'

/**
 * The AI's page lives in a window of its own that the owner does not see until the AI is shown to them. A window that is not shown draws nothing, and a
 * page that draws on the client (Pinterest's sign-in page: no text and no redirect, for ever) never comes to life in it, so a check of the session
 * saw a blank page and called a signed-in account signed out. So the window is "shown" from the start but cannot be seen: fully transparent, passing
 * every mouse event through, taking no focus and out of Mission Control. A transparent window is not an occluded one: the page keeps drawing.
 */
function ghost(win: BaseWindow): void {
  win.setOpacity(0)
  win.setIgnoreMouseEvents(true)
  win.setFocusable(false)
  win.setHiddenInMissionControl(true)
  win.showInactive()
}

/** The window as the owner is meant to see it (the AI shown at work): opaque, theirs to click, and brought forward with focus when asked. */
function seen(win: BaseWindow, focus = false): void {
  win.setOpacity(1)
  win.setIgnoreMouseEvents(false)
  win.setFocusable(true)
  win.setHiddenInMissionControl(false)
  if (focus) {
    win.show()
    win.moveTop()
    win.focus()
  } else {
    win.showInactive()
  }
}

export interface AgentWindowOptions {
  partition: string
  viewport: { width: number; height: number }
  title: string
  /** The title while the owner watches; `what` says what the AI does there. */
  watching: (what?: string) => string
  visible?: boolean
  /**
   * While it is out of sight, the window is kept above the others. A window that is covered goes on drawing the page it has, but a page of another site
   * (a new process) that is opened in a covered window never draws and answers no input; nobody sees or feels a transparent window on top.
   */
  hiddenOnTop?: boolean
  /** Told when the window comes into the owner's sight and when it leaves it. */
  onSeen?: (seen: boolean) => void
  window?: BaseWindowConstructorOptions
  web?: WebPreferences
}

/**
 * If the window was previously ghosted and re-revealed, macOS AppKit can drop a same-tick setOpacity(1); this re-asserts opacity 1 (and focus if lost)
 * a tick later, so the window can never stay invisible.
 */
function assertSeen(win: BaseWindow, contents: WebContents, focus: boolean): void {
  if (win.isDestroyed()) return
  const stuckHidden = typeof win.getOpacity === 'function' && win.getOpacity() < 1
  if (stuckHidden) win.setOpacity(1)
  const needsFocus = focus && (stuckHidden || (typeof win.isFocused === 'function' && !win.isFocused()))
  if (needsFocus && !contents.isDestroyed()) {
    win.moveTop()
    win.focus()
    contents.focus()
  }
}

/** One thing to do a moment later: asking again replaces what was waiting. */
function laterOnce(): { ask(run: () => void, ms: number): void; cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | null = null
  const cancel = (): void => {
    if (timer) clearTimeout(timer)
    timer = null
  }
  const ask = (run: () => void, ms: number): void => {
    cancel()
    timer = setTimeout(() => {
      timer = null
      run()
    }, ms)
    timer.unref?.()
  }
  return { ask, cancel }
}

/** What the page may not do: make a sound, open windows, or leave the web. */
function restrict(contents: WebContents): void {
  contents.setAudioMuted(true)
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event, url) => {
    if (!/^https?:\/\//.test(url)) event.preventDefault()
  })
}

/**
 * A page in a window of its own that starts out of sight (`ghost`). BaseWindow (not BrowserWindow) keeps it out of
 * BrowserWindow.getAllWindows(), which the main process uses to tell whether an application window is open.
 */
export function openAgentWindow(options: AgentWindowOptions): AgentSurface {
  const win = new BaseWindow({ show: false, title: options.title, ...options.viewport, ...options.window })
  const view = new WebContentsView({
    webPreferences: { partition: options.partition, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false, ...options.web }
  })
  win.contentView.addChildView(view)
  view.setBounds({ x: 0, y: 0, ...options.viewport })
  const hide = (): void => {
    ghost(win)
    if (options.hiddenOnTop) win.setAlwaysOnTop(true, 'screen-saver')
    options.onSeen?.(false)
  }
  // On macOS Electron 45, calling setOpacity(0)+showInactive() and then setOpacity(1) on the same tick leaves
  // the BaseWindow permanently stuck at opacity 0. When a task creates its surface directly via reveal(), skip
  // ghost() so seen() shows it cleanly at opacity 1.
  if (!options.visible) hide()

  const contents = view.webContents
  const check = laterOnce()
  const dispose = (): void => {
    check.cancel()
    if (!contents.isDestroyed()) contents.close()
    if (!win.isDestroyed()) win.destroy()
  }
  // The owner may close the window they watch the AI in: it only goes out of sight (it keeps drawing), the page and the AI's work go on.
  win.on('close', (event: { preventDefault(): void }) => {
    event.preventDefault()
    check.cancel()
    hide()
  })
  const reveal = (focus: boolean, what?: string): void => {
    if (win.isDestroyed()) return
    win.setTitle(options.watching(what))
    if (options.hiddenOnTop) win.setAlwaysOnTop(false)
    options.onSeen?.(true)
    seen(win, focus)
    if (focus && !contents.isDestroyed()) contents.focus()
    check.ask(() => assertSeen(win, contents, focus), 60)
  }
  restrict(contents)
  // A crashed page is dropped; the next operation creates a fresh one.
  contents.on('render-process-gone', dispose)
  return { contents, dispose, reveal }
}
