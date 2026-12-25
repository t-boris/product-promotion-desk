import type { ChannelAccountView } from '../channel-account'
import type { AccountAddressOffer } from '../channel-address'
import type { TrialMetric } from '../channel-trial'
import type { SendWays } from '../post-format'
import type {
  Channel, ChannelMode, ChannelSettings, ChannelSuggestion, Discussion, Id, IsoTime, Run, SavedSiteProfile, SiteProfileDraft, TrialProposal, TrialView
} from '../types'

/** Remaining daily publishing allowance read from a platform API (Threads, Instagram — DEC-096). */
export interface PublishingQuota {
  /** Posts published in the current rolling window. */
  used: number
  /** Maximum posts allowed in the rolling window (e.g. 250 on Threads, 100 on Instagram). */
  limit: number
  /** Length of the rolling window in hours (typically 24). */
  windowHours: number
  /** When this allowance was read from the platform. */
  readAt: IsoTime
  /** Separate reply allowance when the platform reports one (Threads). */
  replies?: { used: number; limit: number }
}

/** Publishing quota returned by `channels.publishingQuota`: unsupported on platforms without a quota endpoint. */
export interface PublishingQuotaInfo {
  supported: boolean
  quota: PublishingQuota | null
  problem: string | null
}

/** What the community of a channel offers for a post (the editor's Flair line is filled from it). */
export interface PostFormInfo {
  /** Whether the platform has a form with flairs that the application can read (Reddit). Without it the editor shows no Flair line. */
  supported: boolean
  /** The names the community offers to everyone, in its own order. */
  flairs: string[]
  /** Whether the community refuses a post without a flair. */
  flairRequired: boolean
  /** Why the form could not be read now, in words for the owner; null when it was read. */
  problem: string | null
}

/** The channels of a product: connecting, settings, reading, and the trial of a channel. */
export interface ChannelMethods {
  'channels.list': [{ productId?: Id } | undefined, Channel[]]
  /**
   * Connects a channel of the product through any account of the platform (DEC-015). Fails with `role_exists` when another
   * login of this product on the platform already plays the same role.
   */
  'channels.connect': [{ productId: Id; accountId: Id; target: string; name?: string | null }, Channel]
  /** Sets or clears (null / empty) the owner's display name for a channel; `target` and `url` stay untouched. */
  'channels.rename': [{ channelId: Id; name: string | null }, Channel]
  /** The owner's star on a channel (first in the Overview's tiles and in the list of channels). */
  'channels.setStarred': [{ channelId: Id; starred: boolean }, Channel]
  /** Hides a channel from the Overview's tiles only (it keeps working); hiding a starred one takes the star off. */
  'channels.setOverviewHidden': [{ channelId: Id; hidden: boolean }, Channel]
  /**
   * Moves the channel to another account of its platform and keeps everything it has (discussions, drafts, sends, plan, settings). Its abilities
   * start over and it is assessed again; an approval given for the old account no longer covers a send. Refused while a send's result is unknown.
   */
  'channels.setAccount': [{ channelId: Id; accountId: Id }, Channel]
  /**
   * The account's own address, offered to the channel in two cases (`kind`): the platform cannot tell whether the channel is the place of the
   * account's key (a newer Facebook Page has two numbers), or the channel is the owner's own place of this account and its address names another
   * profile than the account is (a mistyped handle). Null everywhere else: a page that is only watched is never offered it.
   */
  'channels.accountAddress': [{ channelId: Id }, AccountAddressOffer | null]
  /**
   * Gives the channel the address `channels.accountAddress` offers, keeping its history; then it is assessed again. Posts approved for the old
   * address wait for the owner's approval again. Refused when none is offered, or when another channel of the product has that address.
   */
  'channels.useAccountAddress': [{ channelId: Id }, Channel]
  /** AI ideas for channels of this product, from its approved passport. Unverified; nothing is connected. */
  'channels.preparePlan': [{ channelId: Id }, Channel]
  /** `platform`: ideas for that platform only (the add-a-channel flow), a key of `platforms.list` or "other"; without it the AI may name any. */
  'channels.suggest': [{ productId: Id; platform?: string }, ChannelSuggestion[]]
  /**
   * Reads the site at `url` through the account's browser (read-only) and has the AI prepare a draft profile for the
   * universal connector. Never saves anything and never fails because the AI could not help: the draft then carries
   * manual `instructions`.
   */
  'channels.draftProfile': [{ productId: Id; accountId: Id; url: string }, SiteProfileDraft]
  /** Re-validates the reviewed definition and stores it as a new version for `host`. Only the owner's screen calls it. */
  'channels.saveProfile': [{ host: string; definition: unknown }, SavedSiteProfile]
  'channels.assess': [{ channelId: Id }, Channel]
  /** Remaining daily publishing allowance from the platform API (Threads, Instagram — DEC-096); `{ supported: false }` on other channels. */
  'channels.publishingQuota': [{ channelId: Id }, PublishingQuotaInfo]
  /** Who the channel posts as, the other addresses of its place, and the last account check before a mission (DEC-105). */
  'channels.accountCheck': [{ channelId: Id }, ChannelAccountView]
  /** "Not this one": the identity a check kept for the channel is not the one it posts as; the next check looks again. */
  'channels.notThisIdentity': [{ channelId: Id }, ChannelAccountView]
  'channels.runAccountCheck': [{ channelId: Id }, ChannelAccountView]
  /** How a post to the channel would go out if the owner pressed Send: what the approval judges it by, for the preview to judge it the same. */
  'channels.sendWays': [{ channelId: Id }, SendWays]
  /** What the channel's platform charges the owner's developer app for an answer sent now, in words; null where an answer costs nothing. */
  'channels.replyPrice': [{ channelId: Id }, string | null]
  'channels.updateSettings': [{ channelId: Id; settings: Partial<ChannelSettings> }, Channel]
  'channels.setMode': [{ channelId: Id; mode: ChannelMode }, Channel]
  /** Runs the first observation cycle (baseline) and sets the channel active. */
  'channels.activate': [{ channelId: Id }, Channel]
  'channels.setPaused': [{ channelId: Id; paused: boolean }, Channel]
  'channels.remove': [{ id: Id }, void]
  'channels.discussions': [{ channelId: Id }, Discussion[]]
  'channels.selectOlder': [{ channelId: Id; discussionIds: Id[]; selected: boolean }, Discussion[]]
  'channels.checkNow': [{ channelId: Id }, Run]
  /**
   * What the community of a channel offers for a post (the flairs and whether it requires one), read from the platform with the account's own session and kept
   * for ten minutes; `refresh` reads it again. Read-only. A platform with no such form is `supported: false`; a community that could not be read now is
   * `supported` with a `problem` in words (the post can still be written, and a send that the community would refuse for a missing flair stops before it presses).
   */
  'channels.postForm': [{ channelId: Id; refresh?: boolean }, PostFormInfo]
  /** The trial of a channel (DEC-058): the running one with its numbers, and the earlier ones with their verdicts. */
  'trials.get': [{ channelId: Id }, TrialView]
  'trials.start': [{ channelId: Id; hypothesis: string; weeks: number; hoursPerWeek: number; metric: TrialMetric; ownLabel?: string | null; threshold: number }, TrialView]
  /** The owner's verdict: keep, stop (the channel is parked) or extend by two weeks. */
  'trials.decide': [{ channelId: Id; verdict: 'keep' | 'stop' | 'extend'; ownResult?: number | null }, TrialView]
  /** The AI proposes the terms of a trial for the form. Nothing is stored. */
  'trials.propose': [{ channelId: Id }, TrialProposal]
}
