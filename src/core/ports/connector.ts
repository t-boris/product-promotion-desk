// Connectors (REQ-002): what one is given to work with, and what one can do on its platform.

import type { PublishingQuota } from '../../shared/api'
import type { PostNumbers } from '../../shared/post-numbers'
import type { Account, Capability, Channel, Id, MetricReading } from '../../shared/types'
import type { ApiAccess, KeptKey, KeyTimes, SignInAnswer, SignInAsk } from './api-access'
import type { BrowserSession } from './browser'
import type { Clock } from './clock'
import type { HttpPort, PublicFiles } from './http'
import type { PostForm, PublishOutcome, PublishRequest, PublishedRef, ScheduledReading, StandingReading } from './publishing'
import type { ActivityBatch, PostListOptions, RemoteDiscussion, RemoteInboxItem, ThreadReadOptions } from './remote-content'
import type { SendTicket, TicketVerifier } from './tickets'

export interface ConnectorContext {
  channel: Channel
  account: Account
  session: BrowserSession
  tickets: TicketVerifier
  clock: Clock
  /** The network, for a connector that works through a platform's own API (DEC-055). A browser connector never uses it. */
  http: HttpPort
  /** The account's API key from the vault (a bot token); null when none is saved. Only an API connector asks, and it never logs or returns it. */
  apiKey(): Promise<string | null>
  /** Waits, for a platform that asks for time between two requests of one send (a Threads container before it is published). */
  pause(ms: number): Promise<void>
  /** The owner's place for files on a public address (DEC-081), for a platform that takes a picture or a video only from one; null when none is set up. */
  publicFiles(): Promise<PublicFiles | null>
}

/** What a prepared connector says about finding and naming its channels (DEC-028). */
export interface ChannelGuide {
  /** A page of the platform where channels are listed or searched; opened in the account's own browser. */
  browseUrl: string
  /** A typical channel address, shown as the placeholder of the address field. */
  example: string
  /** One sentence: what to give as the channel address and what is refused. */
  hint: string
}

/**
 * Whether the account has joined a channel (DEC-029). `member` is null when the platform did not say. `access` is how the community
 * admits people: `private` and `restricted` ones are not joined by pressing a button.
 */
export interface Membership {
  member: boolean | null
  banned: boolean
  access: 'open' | 'restricted' | 'private' | 'unknown'
}

export interface LoginState {
  loggedIn: boolean
  identity: string | null
  captcha: boolean
  /** What the check saw ("a password field is shown", "a visible check on the page (…)"), for the log: a wrong reading cannot be told from a right one without it. */
  signal?: string
  /**
   * Only from a connector whose key names one place (a Facebook Page token, an Instagram or Threads profile): the platform's own number of that
   * place, which stays the same when its name changes. Two accounts may not hold the same place.
   */
  identityId?: string
  /** With `identityId`: the address of that place as the platform gives it, the address a channel of the account takes. */
  identityUrl?: string
}

export interface NormalizedTarget {
  /** Short channel address, e.g. "r/astrology". */
  target: string
  url: string
}

/**
 * Optional capability of a connector that works from declarative site profiles (the universal connector). It lets the
 * core validate, store and describe profiles without importing the connector's code. Profiles are data, never code.
 */
export interface ProfileAuthoring {
  /** Plain description of the profile format and its rules, given to the AI so its draft matches the validator. */
  describeFormat(): string
  /** Validates a definition without storing it. `host` is read from the definition when present. */
  validateDefinition(definition: unknown): { valid: boolean; errors: string[]; summary: string[]; host: string | null }
  /** Stores a definition as a new version for `host` (invalid ones are kept with their errors but never used). */
  saveDefinition(host: string, definition: unknown): { id: Id; host: string; version: number; valid: boolean; errors: string[] }
  /** Whether a valid profile already exists for this host (or its parent domain). */
  hasValidProfile(host: string): boolean
  /**
   * The item selectors the definition relies on for the page at `url`: discussion items on any page, comment items only
   * on pages the profile calls discussion pages. The core counts them (read-only) on pages it really read, so an AI draft
   * whose selectors match nothing is never presented as a valid profile.
   */
  partsOnPage?(definition: unknown, url: string): { discussions: string | null; comments: string | null }
}

export interface Connector {
  readonly id: string
  readonly platform: string
  readonly version: string
  /** Display name, e.g. "Reddit". When absent the platform key is capitalized. */
  readonly label?: string
  /** Present only on connectors driven by declarative site profiles (named to avoid clashing with their own stores). */
  readonly authoring?: ProfileAuthoring
  /** Whether this connector recognizes the address (URL or short form). */
  matches(input: string): boolean
  normalizeTarget(input: string): NormalizedTarget
  /** Platform page where the user signs in. */
  loginUrl(): string
  /** Platform page where a new account is registered (DEC-015). Absent when the connector does not know one. */
  signupUrl?(): string
  /** Optional (DEC-028): where channels of the platform are found, and what an address of one looks like. Absent when the connector knows none. */
  channelGuide?(): ChannelGuide
  /** Optional (DEC-029): reads, without changing anything, whether the account has joined the channel. Absent when the platform has no such thing. */
  membership?(ctx: ConnectorContext): Promise<Membership>
  /**
   * Optional (DEC-034): whether this connector can read the channel at all. Absent means it can. The universal connector reads only a site it
   * has a valid site profile for; for any other channel it can neither read nor reply, and the channel is only for the owner's own posts.
   */
  readsChannel?(channel: Channel): boolean
  /**
   * Optional: whether `findPublished` can find what the account itself published in a channel the connector does not read (`readsChannel` false). Reddit
   * can: it looks in the account's own posts and comments, not in the community's list. Absent means it cannot, and a send to such a channel that the AI
   * browser made stays "unknown" until the owner looks (DEC-034).
   */
  findsOwnPosts?(channel: Channel): boolean
  /**
   * Optional: what the site shows under posts the account published in this channel (likes or points, comments, views), read without changing
   * anything, for as many of the given posts as it can find in one reading. A post it did not find is left out; a number the site does not
   * show is null. Absent means the connector cannot read them.
   */
  /** Which of the three numbers `readPostNumbers` can ever return here (Reddit shows an author no views). Absent: all three. */
  postNumberKinds?: readonly (keyof PostNumbers)[]
  readPostNumbers?(ctx: ConnectorContext, posts: { externalId: string; url: string | null }[]): Promise<Record<string, PostNumbers>>
  /**
   * Optional: the people who follow the account of this channel, where the platform's own API gives that list (Pinterest). Read-only, paged to the
   * end or to the connector's cap. `complete` is true only when the list was read to its end: a list cut at the cap, or one the platform stopped
   * giving, is partial, and nobody is taken for having stopped following from a partial list. Absent means the platform gives no such list.
   */
  readFollowers?(ctx: ConnectorContext): Promise<{ people: { handle: string; profileUrl?: string }[]; complete: boolean }>
  /**
   * Present on a connector whose platform lets the account hide what somebody wrote under its posts (DEC-089): other readers stop seeing it,
   * nothing is deleted, and `hidden: false` shows it again. Only the owner's press calls it. It throws, in words for the owner, when the
   * platform could not be asked or refused.
   */
  hideComment?(ctx: ConnectorContext, externalId: string, hidden: boolean): Promise<void>
  /** With `hideComment`: the platform hides only a comment that answers the post itself, together with everything under it (Threads). */
  hidesTopLevelOnly?: true
  /** The connector gives the platform the cover the owner chose for a post's one video (`request.videoCover`): as a moment of the video or as a picture. */
  readonly videoCover?: true
  /** The platform has a second form for a post's one video, a Reel, and the connector publishes it when the request says `videoAs: 'reel'`. */
  reels?: true
  /** The connector publishes Instagram API Stories (`postForm: 'story'`), custom picture `alt_text`, and picture `user_tags` (DEC-097). */
  instagramMedia?: true
  /**
   * Present on a connector whose platform keeps a post and publishes it at a given time by itself, with this application closed (DEC-077): how
   * far ahead of that time the platform takes one. Such a connector answers a request with `publishAt` with `scheduled` and has the three
   * methods below.
   */
  ownSchedule?: {
    minAheadMs: number
    maxAheadMs: number
    /** Present when the platform is given only some posts to keep: false for a post that goes out from this application at its time instead. */
    takes?(request: PublishRequest): boolean
  }
  /** What became of a post the platform was given to publish at a time. Read-only. */
  readScheduled?(ctx: ConnectorContext, externalId: string): Promise<ScheduledReading>
  /** Takes a kept post back before its time, so that it is not published. `published`: it had gone out already. It throws when the platform could not be asked or refused. */
  withdrawScheduled?(ctx: ConnectorContext, externalId: string): Promise<'withdrawn' | 'published'>
  /** The id of a post the platform keeps for this request's time with this request's words: asked when the answer to the hand-over was lost. Null: it keeps none. */
  findScheduled?(ctx: ConnectorContext, request: PublishRequest): Promise<string | null>
  /**
   * Present on a connector that works through the platform's own API with a key the owner saves (DEC-055). Such a connector serves only accounts
   * whose access is 'api', is never chosen by an address alone, uses no browser session, and carries every send of its channels itself.
   */
  api?: ApiAccess
  /**
   * Only on a connector whose key names one place (`LoginState.identityId`): whether a channel's address may be that place although the platform
   * cannot confirm it (a newer Facebook Page has two numbers, and the API knows the Page only by the one its address does not show). Only then is
   * the owner offered to give the channel the place's address; a different name or handle is another place and is never offered.
   */
  mayBeKeyPlace?(channelUrl: string, place: { id: string; url: string }): boolean
  /**
   * Only on a connector whose key names one place: what that place is called ("Page", "profile"), and whether an address is certainly another
   * place than the key's (another name or handle). The key reads and posts only on its own place, so such an address is refused when it is
   * connected with the account, in words that say what does watch it. False when the two cannot be told apart from the addresses alone. Not on a connector
   * whose key may hold several places (an Instagram token of Meta's shared sign-in): there the channel's address chooses among them.
   */
  keyPlaceNoun?: string
  isAnotherPlace?(channelUrl: string, place: { id: string; url: string }): boolean
  /**
   * Only on a connector whose keys end. What the vault keeps for a pasted key: the key itself, or the longer-lasting one the platform gives
   * for it with the once-secret. It throws, in words for the owner, when the pasted key cannot be kept (it ended, or it is a short one and no
   * secret came with it).
   */
  keyToKeep?(http: HttpPort, pasted: { key: string; secret: string | null; keyId?: string | null }, now: Date): Promise<KeptKey>
  /**
   * Only on a connector whose keys end. Renews a kept key that nears its end; null when nothing is due yet. It throws when the platform refuses.
   * `times` is what the application remembers of the key, for a platform that cannot be asked how long a key lasts.
   */
  renewKey?(http: HttpPort, key: string, now: Date, times: KeyTimes): Promise<KeptKey | null>
  /** Only with `api.signIn`: the address of the platform's page where the owner allows the application. */
  signInUrl?(ask: SignInAsk): string
  /** Only with `api.signIn`: exchanges what the platform sent back for the key the vault keeps. It throws, in words, when the platform refuses. */
  keyFromSignIn?(http: HttpPort, answer: SignInAnswer, now: Date): Promise<KeptKey>
  checkLogin(ctx: ConnectorContext): Promise<LoginState>
  /** Inspects the channel without publishing anything. Only actually verified capabilities may be 'verified'. */
  assess(ctx: ConnectorContext): Promise<Capability[]>
  /** Recent discussions with their comments, newest first. */
  fetchActivity(ctx: ConnectorContext, options: { limit: number }): Promise<ActivityBatch>
  // onRemoved (here and on listPosts) reports only explicit removal markers. A missing thread or a 404 alone tells us nothing.
  fetchThread(ctx: ConnectorContext, discussionExternalId: string, onRemoved?: (externalId: string) => void, options?: ThreadReadOptions): Promise<RemoteDiscussion | null>
  /**
   * Optional (DEC-040): the posts of the channel written since `since`, newest first, at most `max`, each WITHOUT its comments (`comments` is empty): a cheap
   * list the AI triage judges by title. Read-only. Absent means the connector cannot list a channel's posts, so no triage is made for it. A post whose
   * `postedAt` is null is never older than `since` as far as the list can tell and is kept.
   */
  listPosts?(ctx: ConnectorContext, options: PostListOptions): Promise<RemoteDiscussion[]>
  /**
   * Optional (DEC-039): what is in the account's inbox that belongs to the channel (replies to the account's comments and posts, mentions of it),
   * newest first, at most `limit`. Read-only, through the account's signed-in session; it changes nothing on the platform (nothing is marked as read).
   * Absent means the platform has no inbox the app can read: the channel's `read_inbox` capability says so, and no reply or mention is collected.
   */
  readInbox?(ctx: ConnectorContext, options?: { limit: number }): Promise<RemoteInboxItem[]>
  fetchMetrics(ctx: ConnectorContext): Promise<MetricReading[]>
  /** Performs one publication attempt. Requires a valid ticket for exactly this request. */
  publish(ctx: ConnectorContext, ticket: SendTicket, request: PublishRequest): Promise<PublishOutcome>
  /** Looks for an own publication matching the request, used to resolve an 'unknown' outcome. */
  findPublished(ctx: ConnectorContext, request: PublishRequest): Promise<PublishedRef | null>
  /**
   * Optional: whether a post this account published (a confirmed send) is still up, looked at again later: a site may remove a post after it was
   * published. Read-only. Null: it could not be told (not in the list, not readable), which changes nothing. Absent: the platform is not checked.
   */
  readStanding?(ctx: ConnectorContext, ref: { externalId: string; url: string | null }): Promise<StandingReading | null>
  /**
   * Optional: what the place of a new post asks besides its words (the flairs its community offers, and whether one is required), read-only.
   * Null: the place has no such thing. Absent: the platform has nothing of the kind to read.
   */
  readPostForm?(ctx: ConnectorContext): Promise<PostForm | null>
  /**
   * Optional (DEC-096): remaining daily publishing allowance reported by the platform API (Threads, Instagram). Read-only.
   * Null when the platform gave no usable quota data; throws on refusal so the UI can explain without hiding the row.
   */
  readPublishingQuota?(ctx: ConnectorContext): Promise<PublishingQuota | null>
  /**
   * The Facebook place of a name, for a post's `location` (DEC-004): the id of the Facebook Page of the place whose name is the same place
   * (`samePlace`) and that Facebook gives a location, or why there is none (Meta refused the search, no such place). Reads only; only a
   * connector whose key may ask Meta's Graph API has it.
   */
  findPlace?(ctx: ConnectorContext, name: string): Promise<{ id: string; name: string } | { problem: string }>
}

export interface ConnectorRegistry {
  list(): Connector[]
  get(id: string): Connector | undefined
  /** Finds the connector that recognizes `input`; falls back to the universal connector. */
  resolve(input: string): Connector | undefined
  register(connector: Connector): void
}
