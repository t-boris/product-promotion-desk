import type { CloudView } from '../cloud'
import type { PlaceStatus } from '../post-location'
import type { AppInfo, AppSettings, AttentionItem, AutomationState, HistoryEntry, Id, LogEvent, LogLevel, Run } from '../types'

/** The application itself: settings, places of posts, the cloud copy, what waits for the owner, runs and logs. */
export interface ApplicationMethods {
  // application, automation, settings
  'app.info': [void, AppInfo]
  'app.settings.get': [void, AppSettings]
  'app.settings.update': [Partial<AppSettings>, AppSettings]
  // The places of posts in use and their Facebook places (DEC-004): `find` asks Meta for one now, `setLink` keeps the one of a page address the owner gave.
  'places.list': [void, PlaceStatus[]]
  'places.find': [{ name: string }, PlaceStatus]
  'places.setLink': [{ name: string; link: string }, PlaceStatus]
  'automation.get': [void, AutomationState]
  'automation.setPaused': [{ paused: boolean }, AutomationState]

  // The cloud copy: one copy of the work in the cloud, one active computer (2026-12-12). Every call answers with the view at once; a step
  // that takes minutes (the first upload, a hand-over, a download) goes on after the answer and is followed through 'changed' events with
  // the scope 'cloud' (its progress is in the view). Without the cloud copy `cloud.state` says `available: false`, the others refuse.
  'cloud.state': [void, CloudView]
  /** One look at the cloud: the holder's check, or where the work is for a computer that does not hold it. */
  'cloud.refresh': [void, CloudView]
  /** Creates the account and signs in; this computer then holds the work or learns which computer does. Refused with the cloud's words. */
  'cloud.createAccount': [{ email: string; password: string }, CloudView]
  'cloud.signIn': [{ email: string; password: string }, CloudView]
  /** The holder saves and lets go first; the application then works on its own, as before. */
  'cloud.signOut': [void, CloudView]
  'cloud.saveNow': [void, CloudView]
  /** "Leave this computer": saves and lets go, so another computer can take the work at once. */
  'cloud.leave': [void, CloudView]
  /** "Move the work here": asks the holder; when it lets go the work is downloaded and the application starts again. */
  'cloud.moveHere': [void, CloudView]
  /** "Take over now": takes the work without waiting for the holder; what it changed after its last save stays there. */
  'cloud.takeOver': [void, CloudView]
  /** What waits for the owner. With `productId`: only what is about that product (the number beside Inbox is the open product's); without it: everything. */
  'attention.list': [{ productId?: Id } | undefined, AttentionItem[]]

  // runs and logs (REQ-006)
  'runs.list': [{ limit?: number; channelId?: Id }, Run[]]
  'logs.list': [{ limit?: number; level?: LogLevel }, LogEvent[]]
  'history.list': [{ limit?: number }, HistoryEntry[]]
}
