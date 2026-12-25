// A publication: what is asked of a platform, and what became of it.

import type { LocationOutcome, PostLocation } from '../../shared/post-location'
import type { Attachment, CommunityNotice, InstagramPostForm, InstagramUserTag, IsoTime, VideoAs, VideoCover } from '../../shared/types'

export interface PublishRequest {
  kind: 'post' | 'reply'
  /** Channel URL for posts; comment URL for replies. */
  destination: string
  /** Platform id of the comment/post being replied to. */
  parentExternalId: string | null
  title: string | null
  text: string
  link: string | null
  attachments: Attachment[]
  /** The flair by name (Reddit's label a community asks of a post), chosen by the owner from the community's own list; null or left out: none. */
  flair?: string | null
  /** The one topic the post is filed under where the platform's composer has a field for it (Threads), as the owner approved it; null or left out: none. */
  topicTag?: string | null
  /** `reel`: the owner chose that the post's one video goes out as a Reel (only for a connector that says `reels`); null or left out: the usual video post. */
  videoAs?: VideoAs | null
  /**
   * The cover the owner chose for the post's one video: the moment (`atMs`) and the frame as a picture file. A connector that says `videoCover` gives
   * the platform whichever it takes; any other connector leaves it out. Null or left out: the platform's own choice.
   */
  videoCover?: VideoCover | null
  /** `story`: publish a single picture or video as a 24-hour Instagram Story (only for a connector that says `instagramMedia`). */
  postForm?: InstagramPostForm | null
  /** Custom accessibility alt text sent on an Instagram API picture post (DEC-097). */
  altText?: string | null
  /** People tagged on an Instagram API picture post (`[{ username, x, y }]`, DEC-097). */
  userTags?: InstagramUserTag[]
  /** When the attempt being reconciled started; findPublished must ignore anything created before it. */
  attemptedAt?: IsoTime
  /**
   * Given only to a connector with `ownSchedule` (DEC-077): the platform is asked to keep the post and publish it at this time by itself. The
   * answer is then `scheduled`, never `confirmed`: nothing is published yet.
   */
  publishAt?: IsoTime
  /**
   * The place the post is published with (DEC-002, DEC-004), resolved when it is sent: only on a post, and only on a platform that takes one
   * (`takesLocation`). A connector that can put a place on a post sends `facebookId` and says in its answer whether the place went on
   * (`location`); one that cannot leaves it out. Null or left out: no place.
   */
  location?: PostLocation | null
}

export type PublishOutcome =
  | { status: 'confirmed'; url: string; externalId: string; location?: LocationOutcome }
  /** Definitely not published (e.g. rejected before submission): safe to try again later. */
  | { status: 'failed'; error: string }
  /** Submitted but not confirmed: blocks any further attempt until reconciled. */
  | { status: 'unknown'; error: string; location?: LocationOutcome }
  /** The platform took the post to publish at `publishAt` by itself (only in answer to a request with `publishAt`). */
  | { status: 'scheduled'; externalId: string; location?: LocationOutcome }

/** What became of a post a platform was given to publish at a time: it went out, it is still kept, or the platform no longer has it. */
export type ScheduledReading = { state: 'published'; url: string; externalId: string } | { state: 'waiting' } | { state: 'gone' }

export interface PublishedRef {
  url: string
  externalId: string
}

/** What a community asks of a new post besides its words, read from the community itself: the labels it offers and whether one is required. */
export interface PostForm {
  /** The names a post may be given (Reddit's flairs a member can choose), in the order the community shows them. */
  flairs: string[]
  flairRequired: boolean
}

/** What a platform says about a confirmed post now: still up, or removed, with why in words. */
export interface StandingReading {
  state: 'live' | 'removed'
  note: string
  /** A removed post: what the community wrote under it (its bot's or a moderator's pinned comment), when there is such a comment and it could be read. */
  notice?: CommunityNotice | null
}
