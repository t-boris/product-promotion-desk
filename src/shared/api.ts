// The single contract between the UI and the core (DEC-006).
// The UI only ever calls `Transport.invoke` / `Transport.subscribe`; whether that travels over
// Electron IPC or over the loopback HTTP server is invisible to it.

import type { AccountMethods } from './api-methods/accounts'
import type { ApplicationMethods } from './api-methods/application'
import type { AssistantMethods } from './api-methods/assistant'
import type { ChannelMethods } from './api-methods/channels'
import type { EngineMethods } from './api-methods/engines'
import type { FeedMethods } from './api-methods/feed'
import type { MediaMethods } from './api-methods/media'
import type { OutreachMethods } from './api-methods/outreach'
import type { PeopleMethods } from './api-methods/people'
import type { PostMethods } from './api-methods/posts'
import type { ProductMethods } from './api-methods/products'
import type { PromotionMethods } from './api-methods/promotion'
import type { ReelMethods } from './api-methods/reels'
import type { ResearchMethods } from './api-methods/research'
import type { StudioMethods } from './api-methods/studio'
import type { AnalysisStage, AutomationState, Id, Run } from './types'
import type { QuickCard } from './quick-post'

export type { SourcePreview, ClaimInput } from './api-methods/products'
export type { FindingPlace, FindingSendState, FindingSendResult, FindingReplyPlace, FindingReplies } from './api-methods/feed'
export type { PublishingQuota, PublishingQuotaInfo, PostFormInfo } from './api-methods/channels'
export type { DraftInput } from './api-methods/posts'

/** method → [arguments, result], one interface for each subject. Every handler is implemented in src/core/api/*. */
export interface ApiMethods
  extends ApplicationMethods,
    EngineMethods,
    ProductMethods,
    AccountMethods,
    ChannelMethods,
    FeedMethods,
    PostMethods,
    MediaMethods,
    StudioMethods,
    ReelMethods,
    ResearchMethods,
    AssistantMethods,
    OutreachMethods,
    PromotionMethods,
    PeopleMethods {}

export type ApiMethod = keyof ApiMethods

/** Methods that return a secret: served over Electron IPC only, never over the loopback web mode (DEC-014). */
export const LOCAL_ONLY_METHODS: ReadonlySet<string> = new Set<ApiMethod>(['vault.revealPassword', 'vault.copyPassword', 'mailboxes.copyWebPassword'])
export type ApiArgs<M extends ApiMethod> = ApiMethods[M][0]
export type ApiResult<M extends ApiMethod> = ApiMethods[M][1]

export type ChangeScope =
  | 'products'
  | 'passport'
  | 'accounts'
  | 'channels'
  | 'opportunities'
  | 'results'
  | 'logs'
  | 'attention'
  | 'settings'
  | 'ai'
  | 'media'
  | 'people'
  /** The work with companies: campaigns, letters, answers. */
  | 'outreach'
  | 'research'
  | 'assistant'
  | 'studio'
  | 'reels'
  /** A transcription or the download of the speech model moved on (several times a second while one runs). */
  | 'transcripts'
  /** The cloud copy: signed in or out, the work came or went, a save or a download moved on. */
  | 'cloud'

/**
 * Pushed from the core to every connected UI. `navigate` is the exception: the main process sends it straight to its own windows
 * (the "Settings…" menu item, BUG-048), never through the core's events, so the loopback web mode is not driven by the desktop menu.
 */
export type ApiEvent =
  | { type: 'automation'; state: AutomationState }
  | { type: 'changed'; scope: ChangeScope }
  | { type: 'analysis'; productId: Id; stage: AnalysisStage }
  | { type: 'run'; run: Run }
  | { type: 'navigate'; hash: string }
  /**
   * The core asks an open window to draw the card of a post it made by itself (a post of a series): the card is drawn only by the window's canvas,
   * the same drawing the post form saves. The window stores the picture in the product's library and answers with `studio.cards.drawn`.
   */
  | { type: 'card'; requestId: string; productId: Id; card: QuickCard }

export interface ApiErrorShape {
  code: string
  message: string
}

export class ApiError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.code = code
  }
}

export interface Transport {
  invoke<M extends ApiMethod>(method: M, args: ApiArgs<M>): Promise<ApiResult<M>>
  subscribe(handler: (event: ApiEvent) => void): () => void
}

/** Names used on the Electron IPC channel and the HTTP routes. */
export const IPC_INVOKE = 'ppd:invoke'
export const IPC_EVENT = 'ppd:event'
export const WEB_TOKEN_HEADER = 'x-ppd-token'
