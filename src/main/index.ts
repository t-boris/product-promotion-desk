import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { BrowserWindow, app, ipcMain, nativeTheme, powerMonitor, powerSaveBlocker, safeStorage } from 'electron'
import { setProblemSink } from '../shared/problems'
import { ApiError, IPC_EVENT, IPC_INVOKE, type ApiMethod } from '../shared/api'
import { APP_NAME } from '../shared/app-name'
import type { Core } from '../core/core'
import { deskOf, startDesk } from '../core/cloud'
import { createCloudSetup, restoreBeforeStart, type CloudSetup } from '../core/cloud/setup'
import { deskStartFailed } from '../core/cloud/words'
import { realTimers } from '../core/pipeline/scheduler-timing'
import { errorMessage } from '../core/pipeline/util'
import { systemClock } from '../core/ports'
import { getAutomation, startAutomation } from '../core/pipeline'
import { createAppCore, type BuiltInBrowser } from './app-core'
import { installBackground, openedAtLogin } from './background'
import { installAppMenu } from './installed-menu'
import { installLifecycle } from './lifecycle'
import { openMainWindow } from './main-window'
import { McpGateway } from './mcp-gateway'
import { followTheme } from './native-theme'
import { createNotificationSink } from './notifications'
import { createTray } from './tray'
import { cloudConfig, computerName } from './cloud-host'
import { FileVault } from './vault'
import { WebModeController } from './web-mode'

app.setName(APP_NAME)

/** The hash route of the Settings page (src/renderer/src/pages), opened by the menu's "Settings…". */
const SETTINGS_HASH = '#/settings'

// PPD_DATA_DIR makes a clean, separate instance (a QA baseline, a test run). It must move the whole instance, not only the database: the
// single-instance lock and the browser profile (the sessions of the accounts) live in Electron's userData. Without this a second launch with
// another PPD_DATA_DIR found the lock held by the running app, quit silently after a second and left the new folder unused (BUG-001), and the
// sessions of a test run landed in the real profile. Without the variable the data folder is userData itself, as before.
if (process.env.PPD_DATA_DIR) app.setPath('userData', resolve(process.env.PPD_DATA_DIR))
const dataDir = app.getPath('userData')

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  void start()
}

async function start(): Promise<void> {
  await app.whenReady()

  // Chromium builds the accessibility tree of a page only after an assistive client asks for it. A client that does not ask (a UI test or
  // automation tool reading the macOS accessibility tree) saw an empty window with the three traffic-light buttons and nothing else (BUG-002),
  // although the page is marked up with real links, headings and buttons. So the tree is exposed from the start. It must be called after ready.
  app.setAccessibilitySupportEnabled(true)

  const gateway = await startGateway()
  const builtInBrowser: BuiltInBrowser = { readLanguage: () => 'en', service: null }

  // Passwords: encrypted by the system keychain, in a file of their own next to the database (DEC-014).
  const vault = new FileVault(join(dataDir, 'vault.bin'), safeStorage)
  // The cloud copy (one copy of the work in the cloud, one active computer). A download of the work taken from another computer is opened
  // here, before the database is: the downloaded database takes the place of this computer's, made right for this computer.
  const earlyLines: string[] = []
  const cloud = cloudCopy(vault, (message) => earlyLines.push(message))
  const restore = await restoreBeforeStart(cloud, systemClock)

  const core = createAppCore({ dataDir, gateway, vault, cloud, builtInBrowser })

  // Failures the code lives through where it has no log of its own.
  setProblemSink((source, text) => core.log.warn(source, text))

  connectPages(core)

  // The application's appearance (the window material, the menus, the pop-up lists) follows the theme the owner chose, from before the first
  // window is made (visual-system.md §33.4).
  followTheme(nativeTheme, core)

  const webMode = new WebModeController(core, join(app.getAppPath(), 'out', 'renderer'))
  await webMode.reconcile()

  showApplication(core, builtInBrowser)
  selectEngine(core)
  for (const message of earlyLines) core.log.warn('cloud', message)
  for (const line of restore.lines) core.log[line.level]('cloud', line.message)
  await startWork(core)
}

/** The tools the AI uses in an account's browser reach it through a socket and a small program the engine starts (DEC-018). */
async function startGateway(): Promise<McpGateway> {
  const gateway = new McpGateway({
    socketPath: join(tmpdir(), `ppd-mcp-${process.pid}.sock`),
    command: process.execPath,
    shimPath: join(import.meta.dirname, 'mcp-shim.js')
  })
  await gateway.start()
  app.on('quit', () => gateway.stop())
  return gateway
}

function cloudCopy(vault: FileVault, report: (message: string) => void): CloudSetup {
  return createCloudSetup({
    dataDir,
    config: cloudConfig(report),
    fetch: (url, init) => fetch(url, init),
    secrets: vault,
    computerName: computerName(),
    host: {
      relaunch: () => {
        app.relaunch()
        app.quit()
      }
    },
    clock: systemClock,
    timers: realTimers
  })
}

/** A page's call, answered with the result or with what went wrong: an error thrown here would lose its code on the way. */
async function answerCall(core: Core, payload: { method: ApiMethod; args: unknown }): Promise<unknown> {
  try {
    return { ok: true, result: (await core.router.call(payload.method, payload.args as never)) ?? null }
  } catch (error) {
    const e = error instanceof ApiError ? error : new ApiError('internal', errorMessage(error))
    return { ok: false, error: { code: e.code, message: e.message } }
  }
}

/** Answers the calls of the pages and passes the core's events on to them. The same handlers serve Electron IPC and the loopback web mode. */
function connectPages(core: Core): void {
  ipcMain.handle(IPC_INVOKE, (_event, payload: { method: ApiMethod; args: unknown }) => answerCall(core, payload))

  core.events.subscribe((event) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(IPC_EVENT, event)
    }
  })
}

/** The menu, the menu-bar icon, the background operation and the first window. */
function showApplication(core: Core, builtInBrowser: BuiltInBrowser): void {
  // The callbacks of the tray, the notifications and the lifecycle are called with arguments of their own (a menu item, an event), so they get a function that takes none.
  const showWindow = (): void => openMainWindow(core)
  builtInBrowser.readLanguage = () => core.settings.app().language

  const leaveComputer = leavingComputer(core, showWindow)
  // It is installed here, not right after whenReady(), because "Settings…" opens a window and that needs the core; the window itself only
  // appears at the end of this function, so the default menu is never in use.
  installAppMenu({ core, openSettings: () => openMainWindow(core, SETTINGS_HASH), leaveComputer, onLanguageChanged: () => builtInBrowser.service?.refreshLanguage() })

  // Background operation (DEC-003): menu-bar status/pause/Quit, sleep and wake, notifications. Automation itself
  // starts only after the window is up, because its startup recovery may take a while.
  const automation = getAutomation(core)
  const lifecycle = installLifecycle({ app, core, showWindow, windowCount: () => BrowserWindow.getAllWindows().length, automation, powerMonitor })
  createTray({ core, automation, showWindow, quit: lifecycle.quit, leaveComputer })
  app.on('second-instance', showWindow)
  followBackgroundSettings(core)
  const atLogin = openedAtLogin(app)
  core.log.info('app', `${APP_NAME} ${app.getVersion()} started${atLogin ? ' at login, in the menu bar' : ''}`)
  // A start made by the login item opens no window: the application is in the menu bar, and "Open" there shows it.
  if (atLogin) core.background = true
  else showWindow()
}

/**
 * "Leave this computer…" (the cloud copy): in the app menu and the menu-bar menu only while this computer is signed in and holds the work. It
 * shows the window, which shows where the work is once it is let go (the Settings card says what the hand-over is doing until then).
 */
function leavingComputer(core: Core, showWindow: () => void): { shown: () => boolean; leave: () => void } {
  return {
    shown: () => {
      const view = deskOf(core)?.view()
      return view?.signedIn === true && view.role === 'holder'
    },
    leave: () => {
      showWindow()
      core.router.call('cloud.leave', undefined).catch((error: unknown) => core.log.warn('cloud', errorMessage(error)))
    }
  }
}

/** Start at login and keeping the Mac awake for the schedule (DEC-054) follow the settings: applied now, on every change of them, and once a minute. */
function followBackgroundSettings(core: Core): void {
  const background = installBackground({ app, core, powerMonitor, powerSaveBlocker })
  const unsubscribe = core.events.subscribe((event) => {
    if (event.type === 'changed' && (event.scope === 'settings' || event.scope === 'opportunities')) background.apply()
  })
  core.onShutdown(() => {
    unsubscribe()
    background.stop()
  })
}

/** Every AI help needs an engine: with none chosen yet, the first ready one is used (it can be changed in Settings). */
function selectEngine(core: Core): void {
  core.engines
    .autoSelect()
    .then((engine) => {
      if (!engine) return
      core.log.info('engines', `AI engine selected automatically: ${engine.label}. Change it in Settings.`)
      core.events.changed('settings')
    })
    .catch((error: unknown) => core.log.warn('engines', `No AI engine was selected automatically: ${errorMessage(error)}`))
}

/**
 * One active computer: the holder looks at the cloud before anything is started (bounded), and automation starts only on the computer that
 * holds the work (or on one not signed in to the cloud copy). A computer that becomes the active one later starts it then.
 */
async function startWork(core: Core): Promise<void> {
  const automation = getAutomation(core)
  const notifier = createNotificationSink((hash) => openMainWindow(core, hash))
  const startWhereHeld = (): void => {
    if (automation.started() || !core.acceptsNewWork()) return
    startAutomation(core, { notifier }).catch((error: unknown) => {
      core.log.error('lifecycle', `Automation could not start: ${errorMessage(error)}`)
    })
  }
  const unsubscribe = core.events.subscribe((event) => {
    if (event.type === 'changed' && event.scope === 'cloud') startWhereHeld()
  })
  core.onShutdown(unsubscribe)
  await startDesk(core).catch((error: unknown) => core.log.error('cloud', deskStartFailed(errorMessage(error))))
  startWhereHeld()
}
