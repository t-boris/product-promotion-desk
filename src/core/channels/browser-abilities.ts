// What a browser service can do beyond what every one of them must: each ability is asked for before it is used, because a test's browser may have none.

import type { Account } from '../../shared/types'
import type { BrowserService, PageObserver } from '../ports'

/** Implemented by the Electron browser service: wipes the stored session (cookies, storage) of a removed account. */
interface SessionForgetting {
  forgetAccount(account: Account): Promise<void>
}

export const canForget = (service: BrowserService): service is BrowserService & SessionForgetting =>
  typeof (service as Partial<SessionForgetting>).forgetAccount === 'function'

/** Implemented by both browser services: the owner's windows of an account (the ones "Open browser" opens; there can be several, DEC-038). */
interface UserWindowAware {
  /** Whether the owner has at least one window of the account open. */
  hasUserWindow(account: Account): boolean
  /** Brings the owner's window used last to the front; false when none is open. */
  showUserWindow(account: Account): boolean
}

export const hasOpenUserWindow = (service: BrowserService, account: Account): boolean => {
  const aware = service as Partial<UserWindowAware>
  return typeof aware.hasUserWindow === 'function' && aware.hasUserWindow(account)
}

export const showUserWindow = (service: BrowserService, account: Account): boolean => {
  const aware = service as Partial<UserWindowAware>
  return typeof aware.showUserWindow === 'function' && aware.showUserWindow(account)
}

export const observe = (service: BrowserService): Partial<PageObserver> => service as Partial<PageObserver>
