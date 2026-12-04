// Test-only stand-in for the parts of the 'electron' module the browser service uses. It lets the service's own
// logic (one session per account, control hand-over, window lifecycle) run in plain Node. It proves nothing
// about Electron itself: that is covered by the manual smoke test. Not imported by production code.

import { EventEmitter } from 'node:events'

export class FakeSession {
  userAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) product-promotion-desk/0.1.0 Chrome/140.0.0.0 Electron/45.2.3 Safari/537.36'
  permissionRequest: ((contents: unknown, permission: string, callback: (granted: boolean) => void) => void) | null = null
  permissionCheck: (() => boolean) | null = null
  cleared = 0
  cacheCleared = 0
  downloadPrevented = false
  private readonly emitter = new EventEmitter()
  private completedListener: ((details: Record<string, unknown>) => void) | null = null
  private errorListener: ((details: Record<string, unknown>) => void) | null = null
  private sendListener: ((details: Record<string, unknown>) => void) | null = null
  private beforeRequestListener: ((details: Record<string, unknown>, callback: (resp: Record<string, unknown>) => void) => void) | null = null
  webRequest = {
    onCompleted: (listener: (details: Record<string, unknown>) => void): void => void (this.completedListener = listener),
    onErrorOccurred: (listener: (details: Record<string, unknown>) => void): void => void (this.errorListener = listener),
    onSendHeaders: (listener: (details: Record<string, unknown>) => void): void => void (this.sendListener = listener),
    onBeforeRequest: (
      _filterOrListener: unknown,
      maybeListener?: (details: Record<string, unknown>, callback: (resp: Record<string, unknown>) => void) => void
    ): void => {
      this.beforeRequestListener = typeof _filterOrListener === 'function' ? (_filterOrListener as typeof this.beforeRequestListener) : (maybeListener ?? null)
    }
  }
  /** Tests: a page is about to send a request (runs onBeforeRequest). */
  emitBeforeRequest(details: { url: string; method?: string; uploadData?: { bytes?: Buffer }[] }): void {
    this.beforeRequestListener?.({ method: 'POST', ...details }, () => undefined)
  }
  /** Tests: a page (`webContentsId`) is about to send a request. */
  emitSendHeaders(details: { url: string; webContentsId: number; method?: string; resourceType?: string }): void {
    this.sendListener?.({ method: 'GET', resourceType: 'xhr', ...details })
  }
  /** Tests: the network layer finished a request / failed one. */
  emitRequest(details: { method?: string; resourceType?: string; url: string; statusCode?: number }): void {
    this.completedListener?.({ method: 'GET', resourceType: 'xhr', statusCode: 200, ...details })
  }
  emitRequestError(details: { method?: string; resourceType?: string; url: string; error: string }): void {
    this.errorListener?.({ method: 'GET', resourceType: 'xhr', ...details })
  }
  setPermissionRequestHandler(handler: FakeSession['permissionRequest']): void {
    this.permissionRequest = handler
  }
  setPermissionCheckHandler(handler: FakeSession['permissionCheck']): void {
    this.permissionCheck = handler
  }
  getUserAgent(): string {
    return this.userAgent
  }
  setUserAgent(ua: string): void {
    this.userAgent = ua
  }
  on(event: string, listener: (...args: unknown[]) => void): void {
    this.emitter.on(event, listener)
  }
  emitDownload(): void {
    this.emitter.emit('will-download', { preventDefault: () => (this.downloadPrevented = true) })
  }
  async clearStorageData(): Promise<void> {
    this.cleared += 1
  }
  /** What each `clearData` call was asked to erase. */
  readonly clearedData: Array<{ origins?: string[]; dataTypes?: string[] }> = []
  async clearData(options: { origins?: string[]; dataTypes?: string[] } = {}): Promise<void> {
    this.clearedData.push(options)
  }
  async clearCache(): Promise<void> {
    this.cacheCleared += 1
  }
}

let nextContentsId = 1

export class FakeWebContents extends EventEmitter {
  readonly id = nextContentsId++
  url = ''
  destroyed = false
  loading = false
  loaded: string[] = []
  scripts: string[] = []
  /** Results returned by successive executeJavaScript calls; the last one repeats. */
  results: unknown[] = []
  loadResult: Promise<void> | null = null
  stopped = 0
  reloaded = 0
  wentBack = 0
  canGoBack = false
  muted = false
  /** What capturePage returns: null means an empty image (a page that could not be drawn). */
  picture: { width: number } | null = { width: 1200 }
  windowOpenHandler: ((details: { url: string }) => { action: string }) | null = null
  debuggerCommands: { method: string; params?: Record<string, unknown> }[] = []
  private debuggerAttached = false
  debugger = {
    isAttached: (): boolean => this.debuggerAttached,
    attach: (): void => void (this.debuggerAttached = true),
    detach: (): void => void (this.debuggerAttached = false),
    sendCommand: async (method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>> => {
      this.debuggerCommands.push({ method, params })
      return {}
    }
  }
  navigationHistory = { canGoBack: () => this.canGoBack, goBack: () => void (this.wentBack += 1) }

  loadURL(url: string): Promise<void> {
    this.loaded.push(url)
    this.url = url
    return this.loadResult ?? Promise.resolve()
  }
  /** Tests: the page navigates (a link, a redirect, the address bar): the address changes and the events a real page sends are emitted. */
  navigateTo(url: string, options: { isMainFrame?: boolean; redirect?: boolean } = {}): void {
    const isMainFrame = options.isMainFrame ?? true
    this.emit(options.redirect ? 'did-redirect-navigation' : 'did-start-navigation', { url, isMainFrame })
    if (isMainFrame) {
      this.url = url
      this.emit('did-navigate', {}, url)
    }
  }
  getURL(): string {
    return this.url
  }
  /** What the page's own title is (tests set it). */
  pageTitle = ''
  getTitle(): string {
    return this.pageTitle
  }
  isLoading(): boolean {
    return this.loading
  }
  isDestroyed(): boolean {
    return this.destroyed
  }
  close(): void {
    this.destroyed = true
  }
  stop(): void {
    this.stopped += 1
  }
  reload(): void {
    this.reloaded += 1
  }
  setAudioMuted(muted: boolean): void {
    this.muted = muted
  }
  setWindowOpenHandler(handler: (details: { url: string }) => { action: string }): void {
    this.windowOpenHandler = handler
  }
  /** Real input sent to the page (tests read it). */
  inputEvents: Record<string, unknown>[] = []
  inserted: string[] = []
  focused = 0
  sendInputEvent(event: Record<string, unknown>): void {
    this.inputEvents.push(event)
  }
  async insertText(text: string): Promise<void> {
    this.inserted.push(text)
  }
  focus(): void {
    this.focused += 1
  }
  async capturePage(): Promise<unknown> {
    const picture = this.picture
    const image = {
      isEmpty: () => picture === null,
      toPNG: () => Buffer.from('png-bytes'),
      getSize: () => ({ width: picture?.width ?? 0, height: 800 }),
      resize: () => image,
      toDataURL: () => 'data:image/png;base64,cG5nLWJ5dGVz'
    }
    return image
  }
  async executeJavaScript(script: string): Promise<unknown> {
    this.scripts.push(script)
    // The cursor the owner watches is drawn by the application, not asked of the page's answers: it answers on its own and takes none of `results`.
    if (script.includes('__ppdCursorAt')) return { ok: true, x: null, y: null, vw: 1000, vh: 700 }
    return this.results.length > 1 ? this.results.shift() : this.results[0]
  }
}

export const created = {
  windows: [] as BaseWindow[],
  views: [] as WebContentsView[],
  sessions: new Map<string, FakeSession>(),
  reset(): void {
    this.windows.length = 0
    this.views.length = 0
    this.sessions.clear()
  }
}

export class WebContentsView {
  readonly webContents = new FakeWebContents()
  bounds: unknown = null
  constructor(readonly options: { webPreferences?: Record<string, unknown> } = {}) {
    created.views.push(this)
  }
  setBounds(bounds: unknown): void {
    this.bounds = bounds
  }
}

/**
 * Only BaseWindow is provided: the service must not use BrowserWindow (the main process counts those to tell whether
 * the application window is open), and the mocked module throws if it is touched.
 */
export class BaseWindow extends EventEmitter {
  readonly children: WebContentsView[] = []
  readonly contentView = {
    addChildView: (view: WebContentsView) => {
      if (!this.children.includes(view)) this.children.push(view)
    },
    removeChildView: (view: WebContentsView) => {
      const idx = this.children.indexOf(view)
      if (idx >= 0) this.children.splice(idx, 1)
    }
  }
  private shown = false
  opacity = 1
  mouseIgnored = false
  focusable = true
  hiddenInMissionControl = false
  /** Seen by the owner: shown and not transparent. */
  get visible(): boolean {
    return (this.options.show !== false || this.shown) && this.opacity > 0
  }
  /** Drawing: shown at all, seen or not. A window that is not shown draws nothing, and a page that draws on the client stays blank in it. */
  get rendering(): boolean {
    return this.options.show !== false || this.shown
  }
  show(): void {
    this.shown = true
  }
  showInactive(): void {
    this.shown = true
  }
  getOpacity(): number {
    return this.opacity
  }
  isFocused(): boolean {
    return this.focused > 0
  }
  hide(): void {
    this.shown = false
    this.options.show = false
  }
  setOpacity(opacity: number): void {
    this.opacity = opacity
  }
  setIgnoreMouseEvents(ignore: boolean): void {
    this.mouseIgnored = ignore
  }
  setFocusable(focusable: boolean): void {
    this.focusable = focusable
  }
  setHiddenInMissionControl(hidden: boolean): void {
    this.hiddenInMissionControl = hidden
  }
  destroyed = false
  focused = 0
  title = ''
  constructor(readonly options: Record<string, unknown> = {}) {
    super()
    created.windows.push(this)
  }
  getContentBounds(): { width: number; height: number } {
    return { width: 1000, height: 800 }
  }
  isMinimized(): boolean {
    return false
  }
  restore(): void {}
  raised = 0
  moveTop(): void {
    this.raised += 1
  }
  focus(): void {
    this.focused += 1
  }
  setTitle(title: string): void {
    this.title = title
  }
  isDestroyed(): boolean {
    return this.destroyed
  }
  close(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.emit('closed')
  }
  destroy(): void {
    this.close()
  }
}

export const session = {
  fromPartition(name: string): FakeSession {
    let s = created.sessions.get(name)
    if (!s) {
      s = new FakeSession()
      created.sessions.set(name, s)
    }
    return s
  }
}
