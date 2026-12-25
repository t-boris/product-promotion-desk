// The page of the AI's visit to a website for a video, and its camera (REQ-012).
//
// The size of what is captured does not depend on the screen of the Mac. The page is laid out in its own pixels (540 x 960), each drawn as `scale` pixels
// (zoom), and the browser is told that its screen has 1080 x 1920: so its pictures have that size and are sharp. While nobody sees the window, the page
// is drawn larger than the window is, which only the input has to know (`input`). When the owner looks, the page is shown at the size of the window; it
// then fills only the corner of the pictures of the recording, and that corner is cut out. Measured on Electron 45, on screens of one and two pixels.

import { noteProblem } from '../shared/problems'
import { mkdir, writeFile } from 'node:fs/promises'
import { nativeImage, type WebContents } from 'electron'
import { ControlledSession } from '../core/browser-session'
import { isPrivateUrl } from '../core/network-address'
import type { AgentTask, BrowserPage, TicketVerifier, VisitFrame, VisitPage, VisitWindow } from '../core/ports'
import { ElectronRawPage, type AgentSurface } from './agent-page'
import { openAgentWindow } from './agent-window'
import { checkFrames, SecretGate, type SecretCheck } from './password-watch'
import { VisitRecorder } from './visit-recorder'

const CHECK_EVERY_MS = 80
/** How long a picture of the page is waited for while the page settles after a password field, or gives no answer. */
const PICTURE_WAIT_MS = 4_000
const FIRST_FRAME_MS = 5_000
const JPEG_QUALITY = 92
/** After the page was drawn at another size or a screenshot was taken, for this long a picture may still show it as it was. */
const STALE_MS = 150
const GONE = 'The page of the site was closed.'

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** The width and the height a PNG says it has. */
export function pngSize(png: Buffer): { width: number; height: number } {
  if (png.length < 24 || png.toString('latin1', 12, 16) !== 'IHDR') throw new Error('The browser gave no picture of the page.')
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
}

/** Looks until the page has been without a password field for a moment; false when a field is there, or the page does not say in time. */
async function staysClear(look: () => Promise<SecretCheck>): Promise<boolean> {
  const gate = new SecretGate()
  const until = Date.now() + PICTURE_WAIT_MS
  for (;;) {
    const check = await look()
    if (check.state === 'password') return false
    if (gate.note(check).opened) return true
    if (Date.now() > until) return false
    await pause(CHECK_EVERY_MS)
  }
}

export class ElectronVisitPage implements VisitPage {
  private readonly raw: ElectronRawPage
  private readonly task: AgentTask
  private recorder: VisitRecorder | null = null
  private casting = false
  private closed = false
  /** The window is in the owner's sight, and the page is drawn at its size. */
  private seen = false
  /** Pictures from before this moment are not taken. */
  private takenFrom = 0
  private shaping: Promise<void> = Promise.resolve()
  private watching: Promise<void> = Promise.resolve()
  /** The host the visit began on: the one place on this computer or its network it may go to, when the owner gave such an address. */
  private ownHost: string | null = null

  private constructor(
    private readonly surface: AgentSurface,
    private readonly window: VisitWindow,
    partition: string,
    tickets: TicketVerifier,
    private readonly onClosed: () => void
  ) {
    surface.input = () => ({ place: this.seen ? 1 : window.scale, wheel: window.scale })
    let given = false
    this.raw = new ElectronRawPage(() => {
      if (given) throw new Error(GONE)
      given = true
      return surface
    })
    // The guard of the pages of accounts: turns one after another, and nothing that would need a SendTicket.
    this.task = new ControlledSession(partition, async () => this.raw, tickets).task('visit')
  }

  static async open(options: { partition: string; window: VisitWindow; title: string }, tickets: TicketVerifier, onClosed: () => void): Promise<ElectronVisitPage> {
    const { width, height, scale } = options.window
    let page: ElectronVisitPage | null = null
    const surface = openAgentWindow({
      partition: options.partition,
      viewport: { width, height },
      title: options.title,
      watching: () => options.title,
      hiddenOnTop: true,
      onSeen: (seen) => page?.fit(seen),
      // The page must keep its size on a screen that is lower than it.
      window: { useContentSize: true, resizable: false, maximizable: false, fullscreenable: false, enableLargerThanScreen: true },
      web: { zoomFactor: scale, disableDialogs: true }
    })
    page = new ElectronVisitPage(surface, options.window, options.partition, tickets, onClosed)
    try {
      await page.prepare()
      return page
    } catch (error) {
      await page.close()
      throw error
    }
  }

  private get contents(): WebContents {
    if (this.closed || this.surface.contents.isDestroyed()) throw new Error(GONE)
    return this.surface.contents
  }

  private get captured(): { width: number; height: number } {
    return { width: Math.round(this.window.width * this.window.scale), height: Math.round(this.window.height * this.window.scale) }
  }

  private async prepare(): Promise<void> {
    const contents = this.contents
    contents.on('will-navigate', (event, url) => {
      if (!this.mayOpen(url)) event.preventDefault()
    })
    contents.on('will-redirect', (event, url, _inPlace, isMainFrame) => {
      if (isMainFrame && !this.mayOpen(url)) event.preventDefault()
    })
    // A page that asks "leave this site?" would stop the visit where nobody can answer.
    contents.on('will-prevent-unload', (event) => event.preventDefault())
    // One window: what a site opens in a new one is opened in this one.
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url) && this.mayOpen(url)) void contents.loadURL(url).catch(() => undefined)
      return { action: 'deny' }
    })
    await contents.loadURL('about:blank')
    contents.debugger.attach('1.3')
    contents.debugger.on('message', (_event, method, params) => this.heard(method, params as Record<string, unknown>))
    await this.draw()
    await this.cdp('Emulation.setScrollbarsHidden', { hidden: true })
    // Also what keeps a page drawing when the owner covers its window.
    await this.cdp('Emulation.setFocusEmulationEnabled', { enabled: true })
    await this.cdp('Page.enable')
    this.watching = this.watch()
  }

  /** Tells the browser how large its screen is and how large to draw it. */
  private async draw(): Promise<void> {
    await this.cdp('Emulation.setDeviceMetricsOverride', { mobile: false, ...this.captured, deviceScaleFactor: 1, scale: this.seen ? 1 / this.window.scale : 1 })
  }

  private fit(seen: boolean): void {
    if (this.closed || this.seen === seen) return
    this.takenFrom = Infinity
    this.shaping = this.shaping
      .then(async () => {
        this.seen = seen
        await this.draw()
        this.takenFrom = Date.now() + STALE_MS
        await pause(STALE_MS)
        if (this.casting) await this.cast()
      })
      .catch(() => undefined)
  }

  private cdp(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    return this.contents.debugger.sendCommand(method, params) as Promise<Record<string, unknown>>
  }

  private mayOpen(url: string): boolean {
    if (url === 'about:blank' || !isPrivateUrl(url)) return true
    return new URL(url).host === this.ownHost
  }

  // ───────────── the page ─────────────

  withPage<T>(work: (page: BrowserPage) => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(new Error(GONE))
    return this.task.withAgentControl((page) =>
      work({
        ...page,
        goto: async (url, options) => {
          this.ownHost ??= new URL(url).host
          if (!this.mayOpen(url)) throw new Error('That address is on this computer or its network.')
          await page.goto(url, options)
        }
      })
    )
  }

  show(focus: boolean): void {
    if (!this.closed) this.surface.reveal?.(focus)
  }

  // ───────────── the camera ─────────────

  private check(): Promise<SecretCheck> {
    return checkFrames(this.contents.mainFrame.framesInSubtree)
  }

  /** Looks for a password field all the time the page is open, recording or not: a field is remembered as one even when its text is shown later. */
  private async watch(): Promise<void> {
    while (!this.closed && !this.surface.contents.isDestroyed()) {
      try {
        this.recorder?.checked(await this.check())
      } catch (error) {
        // The page is being closed, or replaced by the next one.
        if (!this.closed) noteProblem('visit', 'A look for a password field failed and is repeated', error)
      }
      await pause(CHECK_EVERY_MS)
    }
  }

  async passwordShown(): Promise<boolean> {
    return (await this.check()).state === 'password'
  }

  private heard(method: string, params: Record<string, unknown>): void {
    if (method !== 'Page.screencastFrame') return
    void this.cdp('Page.screencastFrameAck', { sessionId: params.sessionId }).catch(() => undefined)
    const stamp = (params.metadata as { timestamp?: number } | undefined)?.timestamp
    const now = Date.now()
    const at = typeof stamp === 'number' ? Math.min(stamp * 1000, now) : now
    if (at >= this.takenFrom) this.recorder?.picture(String(params.data), at, this.seen)
  }

  /** The bytes of a picture of the recording: as the browser gave them, or the corner the page fills, at the size of the recording. */
  private bytesOf(data: string, corner: boolean): Buffer {
    const bytes = Buffer.from(data, 'base64')
    if (!corner) return bytes
    const image = nativeImage.createFromBuffer(bytes)
    const { width, height } = image.getSize()
    const { scale } = this.window
    return image
      .crop({ x: 0, y: 0, width: Math.round(width / scale), height: Math.round(height / scale) })
      .resize({ ...this.captured, quality: 'best' })
      .toJPEG(JPEG_QUALITY)
  }

  /** The browser sends a picture when the page changes; starting again makes it send the page as it is. */
  private async cast(): Promise<void> {
    const { width, height } = this.captured
    if (this.casting) await this.cdp('Page.stopScreencast')
    this.casting = true
    // On a screen of two pixels for one, the corner has all the pixels of the page when the whole picture is this much larger.
    const more = this.seen ? this.window.scale : 1
    await this.cdp('Page.startScreencast', { format: 'jpeg', quality: JPEG_QUALITY, maxWidth: Math.round(width * more), maxHeight: Math.round(height * more) })
  }

  async record(dir: string): Promise<void> {
    if (this.recorder) throw new Error('The visit is recorded already.')
    await mkdir(dir, { recursive: true })
    this.recorder = new VisitRecorder(dir, () => void this.cast().catch(() => undefined), (data, corner) => this.bytesOf(data, corner))
    this.recorder.start()
    await this.firstFrame()
  }

  private async firstFrame(): Promise<void> {
    const recorder = this.recorder
    const until = Date.now() + FIRST_FRAME_MS
    while (recorder && !this.closed && !recorder.running && Date.now() < until && !(await this.passwordShown().catch(() => true))) await pause(CHECK_EVERY_MS)
  }

  async pause(): Promise<void> {
    if (!this.recorder) return
    // What is on the way is looked at once more, so that the last moment before the pause is in the recording.
    if (!this.closed) this.recorder.checked(await this.check().catch(() => ({ state: 'unknown' as const, painted: false, startedAt: Date.now(), endedAt: Date.now() })))
    this.recorder.pause()
    if (this.casting) {
      this.casting = false
      await this.cdp('Page.stopScreencast').catch(() => undefined)
    }
    await this.recorder.written()
  }

  async resume(): Promise<void> {
    this.recorder?.start()
    await this.firstFrame()
  }

  recordedMs(): number {
    return this.recorder?.recordedMs() ?? 0
  }

  frames(): VisitFrame[] {
    return this.recorder?.frames() ?? []
  }

  /** Takes the pointer the owner sees off the page, or puts it back, and waits until the page is drawn so. */
  private hidePointer(hidden: boolean): Promise<unknown> {
    return this.contents
      .executeJavaScript(`(() => { const c = document.getElementById('__ppd-cursor'); if (c) c.style.visibility = ${hidden ? "'hidden'" : "''"}; return new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done(true))); setTimeout(() => done(true), 500); }); })()`)
      .catch(() => undefined)
  }

  /** The recording takes pictures again after a screenshot, once none can show the page as it was for it. */
  private recordAgain(): void {
    const stale = this.seen ? STALE_MS : 0
    this.takenFrom = Date.now() + stale
    const recording = (): boolean => this.casting && !this.closed
    if (!recording()) return
    setTimeout(() => {
      if (recording()) void this.cast().catch(() => undefined)
    }, stale)
  }

  /** A PNG of what the window shows, without the pointer; null when a password field was there before or after it, or the page did not say. */
  private async shot(): Promise<Buffer | null> {
    // Clear for a moment first: right after a page with a password field the window may still show it.
    if (!(await staysClear(() => this.check()))) return null
    await this.shaping
    // The pointer is taken off the page and, in a window that is seen, the page is drawn at another size for a moment: neither is for the recording.
    this.takenFrom = Infinity
    await this.hidePointer(true)
    try {
      const { data } = await this.cdp('Page.captureScreenshot', { format: 'png' })
      const after = await this.check()
      return after.state === 'clear' ? Buffer.from(String(data), 'base64') : null
    } finally {
      await this.hidePointer(false)
      this.recordAgain()
    }
  }

  async screenshot(path: string): Promise<{ width: number; height: number } | null> {
    const png = await this.shot()
    if (!png) return null
    const size = pngSize(png)
    await writeFile(path, png)
    return size
  }

  async picture(side: number): Promise<string | null> {
    const png = await this.shot()
    if (!png) return null
    const { width, height } = this.captured
    const image = nativeImage.createFromBuffer(png).resize(width >= height ? { width: Math.min(side, width) } : { height: Math.min(side, height) })
    return `data:image/jpeg;base64,${image.toJPEG(80).toString('base64')}`
  }

  async close(): Promise<void> {
    if (this.closed) return
    await this.pause().catch(() => undefined)
    this.closed = true
    await this.task.close()
    // The task closes a page it has opened; one that was never used is closed here.
    this.surface.dispose()
    this.onClosed()
    await this.watching
  }
}
