import { join } from 'node:path'
import { BrowserWindow } from 'electron'
import type { Core } from '../core/core'
import { errorMessage } from '../core/pipeline/util'
import { IPC_EVENT, type ApiEvent } from '../shared/api'
import { APP_NAME } from '../shared/app-name'

/** Loads the page into a window; the renderer reads `hash` (the page to show) when it starts. */
function loadPage(win: BrowserWindow, hash?: string): void {
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL + (hash ?? ''))
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'), hash ? { hash } : undefined)
}

function createWindow(core: Core, hash?: string): void {
  const win = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 980,
    minHeight: 640,
    title: APP_NAME,
    titleBarStyle: 'hiddenInset',
    // The window buttons sit on the centre line of the 52px toolbar band (--toolbar-h), 20px from the edge: the red button's
    // centre is 26px from the top (visual-system.md §4.1, V-02).
    trafficLightPosition: { x: 20, y: 19 },
    // The sidebar is the window's own material; the page paints everything else itself (.main is always --surface-0), so
    // the window colour stays transparent and nothing flashes: the page background is the first thing the web view paints.
    vibrancy: 'sidebar',
    visualEffectState: 'followWindow',
    backgroundColor: '#00000000',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  // A link that opens a new window (a middle click, a "_blank" link) goes to the app's own browser, never to the system's: the pages are the accounts'.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) {
      core.router.call('accounts.openAddress', { url }).catch((error: unknown) => core.log.warn('app', `A link was not opened: ${errorMessage(error)}`))
    }
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(process.env.ELECTRON_RENDERER_URL ?? 'file://')) event.preventDefault()
  })
  loadPage(win, hash)
}

function bringForward(win: BrowserWindow, hash?: string): void {
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  if (!hash) return
  // A window that is still loading (just opened, or reloading) has no listener for the event yet: it loads the page at that hash instead.
  if (win.webContents.isLoading()) loadPage(win, hash)
  else win.webContents.send(IPC_EVENT, { type: 'navigate', hash } satisfies ApiEvent)
}

/**
 * Opens (or focuses) the main window. `hash` is the page to show: a window created now loads it, one that exists is sent a navigate event (to
 * its own web contents only, never through the core's events, so the web mode is not driven by the desktop menu).
 */
export function openMainWindow(core: Core, hash?: string): void {
  const existing = BrowserWindow.getAllWindows()[0]
  if (existing) bringForward(existing, hash)
  else createWindow(core, hash)
  core.background = false
  core.events.changed('settings')
}
