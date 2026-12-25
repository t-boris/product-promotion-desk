import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { BrowserWindow, Menu, app, clipboard, ipcMain, nativeTheme, powerMonitor, powerSaveBlocker, safeStorage } from 'electron'
import { setProblemSink } from '../shared/problems'
import { ApiError, IPC_EVENT, IPC_INVOKE, type ApiEvent, type ApiMethod } from '../shared/api'
import { APP_NAME } from '../shared/app-name'
import { createEngines } from '../ai'
import { runProcess } from '../ai/process'
import { ChromeBrowserService } from '../browser/chrome-browser-service'
import { findChrome } from '../browser/chrome-launcher'
import { ElectronBrowserService } from '../browser/electron-browser-service'
import { RoutingBrowserService } from '../browser/routing-browser-service'
import { createConnectors } from '../connectors'
import { createCore } from '../core/core'
import { deskOf, startDesk } from '../core/cloud'
import { createCloudSetup, restoreBeforeStart } from '../core/cloud/setup'
import { deskStartFailed } from '../core/cloud/words'
import { realTimers } from '../core/pipeline/scheduler-timing'
import { systemClock } from '../core/ports'
import { MEDIA_FOLDER } from '../core/media/store'
import { getAutomation, startAutomation } from '../core/pipeline'
import { appMenuTemplate } from './app-menu'
import { installBackground, openedAtLogin } from './background'
import { installLifecycle } from './lifecycle'
import { McpGateway } from './mcp-gateway'
import { ElectronImageShrinker, fitPictureForAi } from './image-shrinker'
import { ImapMailClient } from './mail-client'
import { GmailOutreachMail } from './outreach-mail'
import { NetSiteProbe } from './site-probe'
import { ElectronMediaTools } from './media-tools'
import { followTheme } from './native-theme'
import { WindowSoundDecoder } from './sound-decoder'
import { shippedProgram } from './shipped-program'
import { drawSubtitle } from './reel-subtitles'
import { createNotificationSink } from './notifications'
import { createTray } from './tray'
import { cloudConfig, computerName } from './cloud-host'
import { FileVault, TimedClipboard } from './vault'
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

  // The tools the AI uses in an account's browser reach it through a socket and a small program the engine starts (DEC-018).
  const gateway = new McpGateway({
    socketPath: join(tmpdir(), `ppd-mcp-${process.pid}.sock`),
    command: process.execPath,
    shimPath: join(import.meta.dirname, 'mcp-shim.js')
  })
  await gateway.start()
  app.on('quit', () => gateway.stop())

  let readLanguage: () => 'en' | 'ru' = () => 'en'
  let electronBrowser: ElectronBrowserService | null = null

  // Passwords: encrypted by the system keychain, in a file of their own next to the database (DEC-014).
  const vault = new FileVault(join(dataDir, 'vault.bin'), safeStorage)
  // The cloud copy (one copy of the work in the cloud, one active computer). A download of the work taken from another computer is opened
  // here, before the database is: the downloaded database takes the place of this computer's, made right for this computer.
  const earlyLines: string[] = []
  const cloud = createCloudSetup({
    dataDir,
    config: cloudConfig((message) => earlyLines.push(message)),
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
  const restore = await restoreBeforeStart(cloud, systemClock)

  const programPlace = { platform: process.platform, arch: process.arch, packaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() }
  const core = createCore({
    dbPath: join(dataDir, 'ppd.sqlite'),
    dataDir,
    appVersion: app.getVersion(),
    // The engines are shown pictures of the media folder only, each made small enough first (Studio, DEC-103).
    engines: createEngines({ claude: { imageRoot: join(dataDir, MEDIA_FOLDER), fitImage: fitPictureForAi }, codex: { imageRoot: join(dataDir, MEDIA_FOLDER), fitImage: fitPictureForAi } }),
    // Facebook accounts work in the owner's installed Chrome, every other platform in the built-in browser (DEC-025).
    browser: (tickets) => {
      electronBrowser = new ElectronBrowserService(tickets, {
        diagnosticsDir: join(dataDir, 'diagnostics'),
        getLanguage: () => readLanguage()
      })
      return new RoutingBrowserService(
        electronBrowser,
        new ChromeBrowserService(tickets, { dataDir, diagnosticsDir: join(dataDir, 'diagnostics') }),
        { chromeFound: () => findChrome() !== null }
      )
    },
    connectors: createConnectors(),
    agentBridge: gateway,
    imageShrinker: new ElectronImageShrinker(),
    mediaTools: new ElectronMediaTools(),
    mail: new ImapMailClient(),
    // The working mailbox of the work with companies: a connection of its own, the channel above stays read-only (REQ-030).
    outreachMail: new GmailOutreachMail(),
    siteProbe: new NetSiteProbe(),
    // Speech to text on the computer (Studio, DEC-103): the program shipped with the application, where there is one for this computer.
    transcription: { binary: shippedProgram('whisper-cli', programPlace), run: runProcess, decoder: new WindowSoundDecoder(join(import.meta.dirname, '../preload/sound.cjs')) },
    // An AI video is put together on the computer: the program shipped with the application, and subtitles drawn in a page nobody sees.
    reel: { ffmpeg: shippedProgram('ffmpeg', programPlace), run: runProcess, subtitle: drawSubtitle },
    secrets: vault,
    cloud,
    clipboard: new TimedClipboard({ writeText: (text) => clipboard.writeText(text), readText: () => clipboard.readText() }),
    // Channels are checked a few minutes earlier or later than their interval says, so they never start together (DEC-040).
    scheduleJitter: true,
    echoLogs: !app.isPackaged
  })

  // Failures the code lives through where it has no log of its own.
  setProblemSink((source, text) => core.log.warn(source, text))

  // The same handlers serve Electron IPC and the loopback web mode.
  ipcMain.handle(IPC_INVOKE, async (_event, payload: { method: ApiMethod; args: unknown }) => {
    try {
      return { ok: true, result: (await core.router.call(payload.method, payload.args as never)) ?? null }
    } catch (error) {
      const e = error instanceof ApiError ? error : new ApiError('internal', error instanceof Error ? error.message : String(error))
      return { ok: false, error: { code: e.code, message: e.message } }
    }
  })

  core.events.subscribe((event) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(IPC_EVENT, event)
    }
  })

  // The application's appearance (the window material, the menus, the pop-up lists) follows the theme the owner chose, from before the first
  // window is made (visual-system.md §33.4).
  followTheme(nativeTheme, core)

  const webMode = new WebModeController(core, join(app.getAppPath(), 'out', 'renderer'))
  await webMode.reconcile()

  // Opens (or focuses) the main window. `hash` is the page to show: a window created now loads it, one that exists is sent a navigate event (to
  // its own web contents only, never through the core's events, so the web mode is not driven by the desktop menu).
  const openWindow = (hash?: string): void => {
    const existing = BrowserWindow.getAllWindows()[0]
    if (existing) {
      if (existing.isMinimized()) existing.restore()
      existing.show()
      existing.focus()
      if (hash) {
        // A window that is still loading (just opened, or reloading) has no listener for the event yet: it loads the page at that hash instead.
        if (existing.webContents.isLoading()) loadPage(existing, hash)
        else existing.webContents.send(IPC_EVENT, { type: 'navigate', hash } satisfies ApiEvent)
      }
    } else {
      createWindow(hash)
    }
    core.background = false
    core.events.changed('settings')
  }
  // The callbacks of the tray, the notifications and the lifecycle are called with arguments of their own (a menu item, an event), so they get a function that takes none.
  const showWindow = (): void => openWindow()

  function createWindow(hash?: string): void {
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
        core.router.call('accounts.openAddress', { url }).catch((error: unknown) => core.log.warn('app', `A link was not opened: ${error instanceof Error ? error.message : String(error)}`))
      }
      return { action: 'deny' }
    })
    win.webContents.on('will-navigate', (event, url) => {
      if (!url.startsWith(process.env.ELECTRON_RENDERER_URL ?? 'file://')) event.preventDefault()
    })
    loadPage(win, hash)
  }

  /** Loads the page into a window; the renderer reads `hash` (the page to show) when it starts. */
  function loadPage(win: BrowserWindow, hash?: string): void {
    if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL + (hash ?? ''))
    else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'), hash ? { hash } : undefined)
  }

  readLanguage = () => core.settings.app().language

  // "Leave this computer…" (the cloud copy): in the app menu and the menu-bar menu only while this computer is signed in and holds the work. It
  // shows the window, which shows where the work is once it is let go (the Settings card says what the hand-over is doing until then).
  const holdsTheWork = (): boolean => {
    const view = deskOf(core)?.view()
    return view?.signedIn === true && view.role === 'holder'
  }
  const leaveComputer = (): void => {
    showWindow()
    core.router.call('cloud.leave', undefined).catch((error: unknown) => core.log.warn('cloud', error instanceof Error ? error.message : String(error)))
  }

  // The application menu written for this app (BUG-048). It is installed here, not right after whenReady(), because "Settings…" opens a window and
  // that needs the core and the window code above; the window itself only appears at the end of this function, so the default menu is never in use.
  const installAppMenu = (language: 'en' | 'ru', holding: boolean): void => {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate(appMenuTemplate({ appName: APP_NAME, isPackaged: app.isPackaged, openSettings: () => openWindow(SETTINGS_HASH), language, ...(holding ? { leaveComputer } : {}) }))
    )
  }
  let activeLanguage = core.settings.app().language
  let activeHolding = holdsTheWork()
  installAppMenu(activeLanguage, activeHolding)
  const unsubscribeMenu = core.events.subscribe((event) => {
    if (event.type !== 'changed' || (event.scope !== 'settings' && event.scope !== 'cloud')) return
    const next = core.settings.app().language
    const holding = holdsTheWork()
    if (next === activeLanguage && holding === activeHolding) return
    const languageChanged = next !== activeLanguage
    activeLanguage = next
    activeHolding = holding
    installAppMenu(next, holding)
    if (languageChanged) electronBrowser?.refreshLanguage()
  })
  core.onShutdown(unsubscribeMenu)

  // Background operation (DEC-003): menu-bar status/pause/Quit, sleep and wake, notifications. Automation itself
  // starts only after the window is up, because its startup recovery may take a while.
  const automation = getAutomation(core)
  const lifecycle = installLifecycle({ app, core, showWindow, windowCount: () => BrowserWindow.getAllWindows().length, automation, powerMonitor })
  createTray({ core, automation, showWindow, quit: lifecycle.quit, leaveComputer: { shown: holdsTheWork, leave: leaveComputer } })
  app.on('second-instance', showWindow)
  // Start at login and keeping the Mac awake for the schedule (DEC-054) follow the settings: applied now, on every change of them, and once a minute.
  const background = installBackground({ app, core, powerMonitor, powerSaveBlocker })
  const unsubscribeBackground = core.events.subscribe((event) => {
    if (event.type === 'changed' && (event.scope === 'settings' || event.scope === 'opportunities')) background.apply()
  })
  core.onShutdown(() => {
    unsubscribeBackground()
    background.stop()
  })
  const atLogin = openedAtLogin(app)
  core.log.info('app', `${APP_NAME} ${app.getVersion()} started${atLogin ? ' at login, in the menu bar' : ''}`)
  // A start made by the login item opens no window: the application is in the menu bar, and "Open" there shows it.
  if (atLogin) core.background = true
  else showWindow()
  // Every AI help needs an engine: with none chosen yet, the first ready one is used (it can be changed in Settings).
  core.engines
    .autoSelect()
    .then((engine) => {
      if (!engine) return
      core.log.info('engines', `AI engine selected automatically: ${engine.label}. Change it in Settings.`)
      core.events.changed('settings')
    })
    .catch((error: unknown) => core.log.warn('engines', `No AI engine was selected automatically: ${error instanceof Error ? error.message : String(error)}`))
  for (const message of earlyLines) core.log.warn('cloud', message)
  for (const line of restore.lines) core.log[line.level]('cloud', line.message)
  // One active computer: the holder looks at the cloud before anything is started (bounded), and automation starts only on the computer that
  // holds the work (or on one not signed in to the cloud copy). A computer that becomes the active one later starts it then.
  const notifier = createNotificationSink(openWindow)
  const startWork = (): void => {
    if (automation.started() || !core.acceptsNewWork()) return
    startAutomation(core, { notifier }).catch((error: unknown) => {
      core.log.error('lifecycle', `Automation could not start: ${error instanceof Error ? error.message : String(error)}`)
    })
  }
  const unsubscribeCloud = core.events.subscribe((event) => {
    if (event.type === 'changed' && event.scope === 'cloud') startWork()
  })
  core.onShutdown(unsubscribeCloud)
  await startDesk(core).catch((error: unknown) => core.log.error('cloud', deskStartFailed(error instanceof Error ? error.message : String(error))))
  startWork()
}
