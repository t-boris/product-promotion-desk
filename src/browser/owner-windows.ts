// The owner's windows on one account's session (DEC-038): any number of them, none of which takes anything from the AI, and the one used last.

import type { WebContents } from 'electron'
import type { UiLanguage } from '../shared/types'
import { UserBrowserWindow, type UserWindowOptions } from './user-window'

export class OwnerWindows {
  private readonly windows = new Set<UserBrowserWindow>()
  /** The one the owner used last: "Use the page I'm on" reads it. */
  private lastUsed: UserBrowserWindow | null = null

  /** `onLastClosed` is told when a window closed and none is open any more. */
  constructor(private readonly onLastClosed: () => void) {}

  /** Brings the window that shows exactly this address to the front. False when no window does. */
  focusAddress(address: string): boolean {
    const same = [...this.windows].find((window) => window.focusAddress(address))
    if (same) this.lastUsed = same
    return same !== undefined
  }

  /** One more window; it is the one used last until another one comes to the front. */
  open(options: Omit<UserWindowOptions, 'onFocused' | 'onClosed'>): void {
    const window: UserBrowserWindow = new UserBrowserWindow({
      ...options,
      onFocused: () => void (this.lastUsed = window),
      onClosed: () => {
        this.windows.delete(window)
        if (this.lastUsed === window) this.lastUsed = null
        if (!this.anyOpen()) this.onLastClosed()
      }
    })
    this.windows.add(window)
    this.lastUsed = window
  }

  anyOpen(): boolean {
    return [...this.windows].some((window) => !window.isClosed())
  }

  /** The window used last that is still open. */
  current(): UserBrowserWindow | null {
    const open = this.live()
    if (this.lastUsed && open.includes(this.lastUsed)) return this.lastUsed
    return open.at(-1) ?? null
  }

  /** Whether the page the network layer names by this id is the one an open window shows now. */
  shows(webContentsId: WebContents['id']): boolean {
    return this.live().some((window) => window.siteContents().id === webContentsId)
  }

  setLanguage(language: UiLanguage): void {
    for (const window of this.windows) window.setLanguage(language)
  }

  /** Closes every window, without a prompt. */
  closeAll(): void {
    for (const window of [...this.windows]) window.destroy()
  }

  private live(): UserBrowserWindow[] {
    return [...this.windows].filter((window) => !window.isClosed() && !window.siteContents().isDestroyed())
  }
}
