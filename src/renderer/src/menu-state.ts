// Whether the main menu is shown. A per-viewer convenience, so it lives in browser storage and the app works without it:
// storage can be missing, blocked or full, and then the menu is simply shown.

import { remember } from './remember'
const KEY = 'ppd.menu-open'

export interface MenuStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Shown unless the owner hid it. Anything unreadable counts as shown. */
export function readMenuOpen(storage: MenuStorage | undefined): boolean {
  try {
    return storage?.getItem(KEY) !== 'closed'
  } catch {
    return true
  }
}

export function saveMenuOpen(storage: MenuStorage | undefined, open: boolean): void {
  remember(() => storage, KEY, open ? 'open' : 'closed')
}
