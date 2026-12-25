// One post for several channels (DEC-032).

import type { PostType, QuickCard } from '../quick-post'
import type { Id, IsoTime } from './basics'
import type { Attachment, VideoCover } from './media'
import type { OpportunityCard, PostMarkup } from './posts'

/** The text the owner wrote once; each channel's version is made from it. */
export interface PostMaster {
  title: string | null
  text: string
  link: string | null
  attachments: Attachment[]
  markup: PostMarkup
  /** Left out in a group made before DEC-046: `article`. */
  postType?: PostType
  card?: QuickCard | null
  /** The cover of the post's video: it belongs to the video, so every version carries it. */
  videoCover?: VideoCover | null
}

/** A wrapper around ordinary posts: each version is a standalone opportunity of one channel with its own drafts, approval, send and failure. */
export interface PostGroup {
  id: Id
  productId: Id
  master: PostMaster
  createdAt: IsoTime
}

export type SendWay = 'connector' | 'ai_browser'

export interface PostVersion {
  /** The ordinary card of the version: it is edited, approved and sent through the same calls as any post. */
  card: OpportunityCard
  /** What stops this version from fitting its platform as it is (limits, a missing picture), or from being sent now (a paused channel). Empty: nothing. */
  problems: string[]
  /** The owner changed this version by hand: the AI's "Adapt" leaves it alone unless asked to start over. */
  edited: boolean
  /** How it goes out when the owner presses Send: by the connector, or by the AI in the account's browser (the owner's press, never scheduled). */
  way: SendWay
}

export interface PostGroupCard {
  group: PostGroup
  versions: PostVersion[]
}

/** A channel of the product the post could also go to, and whether it fits there as it is. */
export interface GroupChannelOption {
  channelId: Id
  platform: string
  target: string
  accountLabel: string
  /** The name the account posts under (its identity, else its label): the preview names it as the post's author on this channel. */
  accountName: string
  /** The link this channel's version carries: the one written, else the product's site address with this channel's own tags (DEC-044); null for none. */
  link: string | null
  fits: boolean
  /** One line: why it fits, or what is wrong. */
  reason: string
  /** The app suggests it: it fits and is not already chosen. */
  suggested: boolean
}

/** What happened to one version in a group-wide step (adapt, approve, send). */
export interface PostGroupResult {
  opportunityId: Id
  channelLabel: string
  status: 'done' | 'skipped' | 'failed'
  reason: string
  /** When a scheduling step set a time on this version, that time (so the screen can show it in the owner's local clock). */
  scheduledAt?: IsoTime
}

export interface PostGroupOutcome {
  card: PostGroupCard
  results: PostGroupResult[]
}
