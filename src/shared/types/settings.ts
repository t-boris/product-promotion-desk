// The settings of the application, the places of posts and of files it knows, and what it says about itself.

import type { UiLanguage } from '../language'
import type { PlaceSource } from '../post-location'
import type { ThemeChoice } from '../themes'
import type { IsoTime } from './basics'
import type { EngineId } from './engines'

/** Who carries out an approved publication: the platform's connector (default), or the AI in the account's own browser (B1). */
export type PublishWith = 'connector' | 'ai_browser'

/** What the assistant asks the AI for: the conversation with the owner, or what it prepares without a press. */
export type AssistantModelUse = 'chat' | 'background'

export interface AppSettings {
  engineId: EngineId | null
  /**
   * The model each AI engine is asked for (`--model`), by the name the engine knows it. Empty means the engine's own default, which is what it
   * used before the owner could choose. Set only through `engines.setModel`, which keeps only a model the engine itself offers.
   */
  models: Record<EngineId, string>
  /** The models of the marketing assistant (DEC-004); empty means the engine's general model above. Set only through `engines.setAssistantModel`. */
  assistantModels: Record<EngineId, Record<AssistantModelUse, string>>
  notifications: boolean
  webMode: { enabled: boolean; port: number }
  /**
   * Only for what the owner approved themselves and sends with a click of their own or with a time they set; rule-driven sends always use
   * the connector. The approval, the send ticket and the limits are the same either way.
   */
  publishWith: PublishWith
  /** How many hours after its planned time a scheduled item may still go out by itself; later than that it returns to review (1-48, DEC-053). */
  scheduleGraceHours: number
  /** The application starts by itself when the owner logs in to the Mac, in the menu bar with no window (DEC-054). */
  startAtLogin: boolean
  /** The Mac is kept from idle sleep before an approved, scheduled item's time and while something is being sent (DEC-054). */
  keepAwake: boolean
  /** The look of the application (visual-system.md §33): `system` follows macOS (light Daylight, dark Graphite); anything else is a theme of its own. */
  theme: ThemeChoice
  /** A slow glow behind the pages. Off unless the owner turns it on, and never while macOS asks for less motion. */
  animatedBackground: boolean
  /** Interface language: English (`en`, default) or Russian (`ru`). */
  language: UiLanguage
  /**
   * Whether the AI reads who follows a channel's account and who liked its posts, in the account's browser, where no API gives those lists
   * (Instagram, Facebook, Threads). On unless the owner turns it off; a list a platform's API gives is read either way.
   */
  audienceReads: boolean
  /** The place every post is published with unless its product or its channel has one of its own (DEC-002). Never empty: "Miami, Florida" by default. */
  postLocation: string
  /**
   * The Facebook places the application knows for the names of places (DEC-004), by `placeKey` of the name: the id the Instagram and Facebook APIs
   * take, found by the name or read from the address of its page the owner gave, or why none is known. Kept by the place finder, never by a patch.
   */
  postPlaces: Record<string, KnownPlace>
}

/** What the application knows about the Facebook place of one name (DEC-004). */
export interface KnownPlace {
  name: string
  facebookId: string | null
  facebookName: string | null
  source: PlaceSource | null
  problem: string | null
  checkedAt: IsoTime
}

/** Supported temporary file hosting providers for platforms whose API fetches media from a public URL (Instagram, Threads). */
export type FilePlaceKind = 's3' | 'vercel_blob'

/** A storage bucket of the owner's own, spoken to in the S3 API (DEC-081). The secret key is not part of it: it is kept in the vault. */
export interface S3FilePlace {
  kind?: 's3'
  endpoint: string
  region: string
  bucket: string
  accessKeyId: string
}

/** A Vercel Blob store of the owner's own. Only the non-secret store id and optional label live in settings; the read-write token lives in the vault. */
export interface VercelBlobFilePlace {
  kind: 'vercel_blob'
  storeId: string
  label?: string
}

export type FilePlace = S3FilePlace | VercelBlobFilePlace

export interface PublishedLegalPages {
  appName: string
  contactEmail: string
  websiteUrl: string
  privacyPolicyUrl: string
  dataDeletionUrl: string
  publishedAt: string
}

export interface FilePlaceState {
  place: FilePlace | null
  hasSecret: boolean
  /** Published Privacy Policy and User Data Deletion URLs (for Meta / Facebook / Instagram / Threads / LinkedIn app setup). */
  legal?: PublishedLegalPages
}

export interface AppInfo {
  name: string
  version: string
  platform: string
  dataDir: string
  webMode: { enabled: boolean; url: string | null }
}
