// Drafts, approvals and sending (REQ-003, REQ-004), and the card a post is reviewed on.

import type { InstagramPostForm, InstagramUserTag } from '../instagram-media'
import type { LocationOutcome } from '../post-location'
import type { PostNumbers } from '../post-numbers'
import type { PostType, QuickCard } from '../quick-post'
import type { Id, IsoTime } from './basics'
import type { Comment, CommentHiding, Discussion, Opportunity } from './discussions'
import type { Attachment, VideoAs, VideoCover } from './media'

/**
 * How the words of a draft are marked up. `legacy`: the text is sent as it is written (every draft before the editor, every reply, every
 * text the AI wrote). `markdown`: the owner wrote it in the post editor with marks (emphasis, headings, lists, quotes, links) and pictures
 * placed in the text; each platform gets the form it can show (DEC-030).
 */
export type PostMarkup = 'legacy' | 'markdown'

export interface Draft {
  id: Id
  opportunityId: Id
  title: string | null
  text: string
  link: string | null
  attachments: Attachment[]
  /** How the text is marked up (see `PostMarkup`); part of what an approval binds when it is `markdown`. */
  markup: PostMarkup
  /** The name of the flair the post goes out with, chosen from the community's own list (Reddit); null: none. Part of what an approval binds when set. */
  flair: string | null
  /** The one topic the post is filed under where the platform has a field for it (Threads); null: none. Typed by the application on the site. Part of what an approval binds when set. */
  topicTag: string | null
  /** How the post's one video goes out where the platform has two forms for it (a Facebook Page through its API): `reel`, or null for the usual video post. Chosen by the owner on the post. Part of what an approval binds when set. */
  videoAs: VideoAs | null
  /** The cover of the post's one video, chosen by the owner on the post; null: the platform's own choice (the first frame). Part of what an approval binds when set. */
  videoCover: VideoCover | null
  /** Instagram API post form (`story` for a 24-hour Story, null for a feed post/reel/carousel — DEC-097). Part of what an approval binds when set. */
  postForm: InstagramPostForm | null
  /** Custom accessibility alt text sent on an Instagram API picture post (DEC-097). Part of what an approval binds when set. */
  altText: string | null
  /** People tagged on an Instagram API picture post (`[{ username, x, y }]`, DEC-097). Part of what an approval binds when non-empty. */
  userTags: InstagramUserTag[]
  /**
   * `article` (every draft before DEC-046) or `quick` (one picture plus a caption; the caption is in `text`, the title is empty). Screens choose their
   * layout by this field, never by guessing from an empty title.
   */
  postType: PostType
  /** The template card of a quick post (DEC-046): what is needed to draw it again. Null when the picture is an illustration or the owner's file, and for an article. */
  card: QuickCard | null
  /** Passport version used to prepare the draft. */
  knowledgeVersionId: Id | null
  /** Lineage ids of the approved claims the draft relies on; a change to any of them forces re-review. */
  usedClaimLineageIds: Id[]
  /** Why this response was proposed. */
  rationale: string
  author: 'ai' | 'user'
  createdAt: IsoTime
}

export interface Approval {
  id: Id
  draftId: Id
  /** sha256 over text, title, link, attachments, account and destination. */
  contentHash: string
  accountId: Id
  destination: string
  approvedBy: 'user' | 'auto_rule'
  /** For automatic approvals: the rule that allowed sending. */
  ruleId: string | null
  approvedAt: IsoTime
  invalidatedAt: IsoTime | null
  invalidReason: string | null
}

/** sending: attempt in flight. unknown: outcome unresolved, blocks further attempts. */
export type SendState = 'sending' | 'confirmed' | 'failed' | 'unknown'

export interface SendAction {
  id: Id
  opportunityId: Id
  draftId: Id
  approvalId: Id
  contentHash: string
  accountId: Id
  destination: string
  state: SendState
  attemptedAt: IsoTime
  completedAt: IsoTime | null
  resultUrl: string | null
  resultExternalId: string | null
  /** e.g. "user approval <id>" or "auto rule thanks-v1". */
  authorizationBasis: string
  knowledgeVersionId: Id | null
  error: string | null
  /** What the platform said when a confirmed post was looked at again: still up, or removed. Null: not read (yet, or the platform cannot be read). */
  standing: PostStanding | null
  /** In words, why: "Reddit's filters removed it". Null while `standing` is null. */
  standingNote: string | null
  standingCheckedAt: IsoTime | null
  /** What the site shows under the post, as the application last read it (likes or points, comments, views; null where the site shows none), and when. Null until the first reading. */
  numbers: (PostNumbers & { readAt: IsoTime }) | null
  /** What the community itself wrote under a removed post (its bot's or a moderator's pinned comment); null when there is none or the post is up. */
  standingNotice: CommunityNotice | null
  /** What became of the place of this post (REQ-003): on the post, or not and why. Null where no place applied (a reply, a platform that takes none). */
  location: LocationOutcome | null
}

/** A confirmed post as the platform shows it now. */
export type PostStanding = 'live' | 'removed'

/** A community's own words under a post it took down: who wrote them (its bot or a moderator) and the text, as the site shows it. */
export interface CommunityNotice {
  by: string
  text: string
}

/** Audit row shown in the action history (REQ-006): what was sent, where, when and on what basis. */
export interface HistoryEntry {
  action: SendAction
  opportunity: Opportunity
  draft: Draft
  channelTarget: string
  accountLabel: string
}

/** Everything the review UI needs about one opportunity or publication. */
export interface OpportunityCard {
  opportunity: Opportunity
  channelTarget: string
  /** The platform of the channel ("reddit", "facebook"): what the post editor shows the post as, and what a picture needs to be sent. */
  channelPlatform: string
  /** Whether the application reads the channel; a channel it does not read can be posted to only by the AI browser (DEC-035). */
  channelReads: boolean
  /** How many posting times the channel has (DEC-053): with none, "Next free time" has nothing to offer. */
  channelPostingSlots: number
  accountLabel: string
  comment: Comment | null
  /** How the channel's platform lets the account hide the comment from other readers, and show it again, from here; null where it does not. */
  commentHiding: CommentHiding | null
  discussion: Discussion | null
  /** Parent chain and nearby comments available as conversation context. */
  thread: Comment[]
  draft: Draft | null
  approval: Approval | null
  lastAction: SendAction | null
}
