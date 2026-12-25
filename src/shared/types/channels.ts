// Channels (REQ-002): what one can do, its settings, its content mix and the plan the AI proposed for it.

import type { PostingSlot } from '../schedule'
import type { Id, IsoTime } from './basics'
import type { EngineId } from './engines'
import type { PlatformContentKind } from './platforms'

export type CapabilityKey =
  | 'read_posts'
  | 'read_comments'
  | 'detect_changes'
  | 'publish_post'
  | 'publish_reply'
  | 'verify_send'
  | 'metrics'
  /** Whether the account has joined the community (DEC-029). Informational: it gates nothing. */
  | 'membership'
  /** Whether the account's inbox can be read, so that replies to the account and mentions of it are found (DEC-039). Informational: it gates nothing else. */
  | 'read_inbox'

/** needs_check: discovered, not yet confirmed. needs_user: a person must act. restricted: the site itself does not allow it to this account (banned, not approved) - never a reading of the community's rules text (DEC-050). */
export type CapabilityStatus = 'verified' | 'needs_check' | 'needs_user' | 'unavailable' | 'restricted'

export interface Capability {
  key: CapabilityKey
  status: CapabilityStatus
  detail: string
  checkedAt: IsoTime | null
}

/** observe: show events. draft: save drafts. approval: queue for approval. auto: restricted automatic replies. */
export type ChannelMode = 'observe' | 'draft' | 'approval' | 'auto'
export type AutoCategory = 'thanks' | 'faq'

export interface ChannelLimits {
  perHour: number
  perDay: number
}

export interface ChannelSettings {
  languages: string[]
  style: string
  topics: string[]
  queries: string[]
  /** How often the channel is looked at, in minutes (DEC-040: every 3 hours by default; each check starts a little earlier or later than that, so channels never start together). */
  checkIntervalMin: number
  /** The one-time look-back of a channel reads this many days back (0 to 30; 0 = none). Afterwards only what is new is read. */
  lookBackDays: number
  limits: ChannelLimits
  autoCategories: AutoCategory[]
  /** Local HH:MM for the daily summary, or null for none. */
  digestTime: string | null
  notifications: boolean
  /** The content mix (DEC-033): which kinds of own posts the AI may prepare drafts of on this channel, and how often. Empty = none. */
  mix: MixSetting[]
  /** The channel's posting times (DEC-053): "Next free time" puts an item on the first one nothing else of the channel holds. Empty = none. */
  postingSlots: PostingSlot[]
  /**
   * The place this channel's posts are published with, over the product's and the application's (DEC-002); null or left out: the product's, else
   * the application's. Only a channel of a platform the application puts a place on shows it (`takesLocation`, DEC-005).
   */
  location?: string | null
}

/** What kind of own post a draft of the content mix is. Replies are what the monitor does and are not part of the mix. */
export type MixKind = 'product_post' | 'own_update' | 'showcase' | 'personal_post'

export interface MixSetting {
  kind: MixKind
  enabled: boolean
  /** A draft of this kind is prepared about this often (whole days, 1 to 90). */
  everyDays: number
}

export type ChannelStatus = 'setup' | 'active' | 'paused' | 'needs_user' | 'error'

export interface Channel {
  id: Id
  productId: Id
  accountId: Id
  platform: string
  connectorId: string
  /** Channel address: e.g. "r/astrology" for Reddit. */
  target: string
  /** Optional display name chosen by the owner (shown in lists, headers, Feed, Posts, Calendar); null shows `target`. */
  name?: string | null
  /** The owner's favourite: starred channels come first in the Overview's tiles and in the list of channels. */
  starred?: boolean
  /** Hidden from the Overview's tiles, and from nothing else: the channel keeps working and stays in Channels, the Feed and everywhere. */
  overviewHidden?: boolean
  url: string
  mode: ChannelMode
  settings: ChannelSettings
  capabilities: Capability[]
  status: ChannelStatus
  statusDetail: string
  /** Set when the first observation cycle stored existing comments as the baseline. */
  baselineDoneAt: IsoTime | null
  /** When the one-time look-back (the last `settings.lookBackDays` days) was made; null until then (DEC-040). */
  lookedBackAt: IsoTime | null
  lastRunAt: IsoTime | null
  lastSuccessAt: IsoTime | null
  nextCheckAt: IsoTime | null
  /** What the AI proposed to do on this channel; null until the owner asks for it. */
  plan: ChannelPlan | null
  /**
   * Whether the app can read this channel at all (a connector or a site profile that reads it). A channel it cannot read is a channel for the
   * owner's own posts: nothing is observed, no reply is prepared, it is activated without a first read (DEC-034).
   */
  reads: boolean
  /**
   * The app reads this channel through the account's browser, like a person (DEC-042, DEC-045): every channel the app has no way to read itself, on
   * any platform or site (Instagram, a Reddit community whose list Reddit refuses, a forum). Derived, never stored: it is `!reads`. Such a channel is
   * watched and judged on the schedule, and what the AI finds is shown as notices; nothing is replied to, measured or sent from what it reads.
   */
  watchedInBrowser: boolean
  createdAt: IsoTime
}

/** Start of the status text a channel carries while its checks fail (the scheduler writes it; the watching line reads it back without repeating it). */
export const FAILURE_DETAIL_PREFIX = 'Last check failed'

export const DEFAULT_CHANNEL_SETTINGS: ChannelSettings = {
  languages: ['en'],
  style: '',
  topics: [],
  queries: [],
  checkIntervalMin: 180,
  lookBackDays: 30,
  limits: { perHour: 2, perDay: 6 },
  autoCategories: [],
  digestTime: null,
  notifications: true,
  mix: [],
  postingSlots: []
}

export type PlanFormat = PlatformContentKind | 'other'

/** One thing to do on a channel, as the AI proposed it. */
export interface ChannelPlanStep {
  title: string
  detail: string
  format: PlanFormat
  /** What the owner has to prepare first (a photo, a short video, a text), or null when nothing. */
  youPrepare: string | null
  frequency: string | null
  /** What the step is, as the content mix knows it (DEC-033); null for a plan made before the mix and for a step that is not a kind of post. */
  kind?: MixKind | 'replies' | null
  /** The rhythm in whole days, when the step has one the mix can use. */
  everyDays?: number | null
}

/**
 * What to do on one channel, written by the AI from the approved passport, the goals and the platform (DEC-013).
 * Suggestions only: nothing in it is done by the application, and nothing is published without the owner's approval.
 */
export interface ChannelPlan {
  generatedAt: IsoTime
  engineId: EngineId
  summary: string
  steps: ChannelPlanStep[]
  watchOut: string[]
}

/** One line the owner wrote about something they did ("What's new"): the only source of an own-update draft. */
export interface ProductUpdate {
  id: Id
  productId: Id
  text: string
  createdAt: IsoTime
  /** The post prepared from it; null while it is unused. */
  usedInOpportunityId: Id | null
  /** How many times the AI could not make a post from it; after 3 it is set aside until the owner rewrites it. */
  failedTries: number
}

export interface MixKindCard extends MixSetting {
  /** What the accepted change of the weekly review makes of this kind for now, and until when; null when it changes nothing. `enabled` and `everyDays` stay the owner's own. */
  review: { enabled: boolean; everyDays: number; until: IsoTime } | null
  /** When a draft of this kind was last prepared by the mix; null if never. */
  lastDraftAt: IsoTime | null
  /** When the next draft is due (never before now); null while the kind is off. */
  nextAt: IsoTime | null
  /** Why the last attempt did not give a draft, or what stops the next one, in words; null when nothing does. */
  problem: string | null
}

export interface MixCard {
  channelId: Id
  kinds: MixKindCard[]
  /** Posts of this channel waiting for the owner (not approved yet). The mix prepares no draft while this reaches `cap`. */
  waiting: number
  cap: number
  /** Notes not used yet (of the channel's product). */
  unusedUpdates: number
  /** Why the mix cannot run on this channel at all now (observe-only, cannot publish, paused), or null. */
  blocked: string | null
}
