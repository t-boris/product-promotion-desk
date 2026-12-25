import type {
  FeedAnalysisView, FeedPeriod, FindingAssist, FindingCard, FindingComment, FindingCounts, FindingLabel, FindingPicture, FindingTranslation, Id,
  OpportunityState, TagsView
} from '../types'

/** The comment of a thread the owner answers, named by what it is (its author and its text): positions move when the post is read again. */
export interface FindingPlace {
  position: number
  author: string
  text: string
}

/**
 * How a press of Send ended: `sent` (confirmed), `unknown` (it may be there: the owner looks at the post and says), `failed` (it was not posted, with why),
 * `held` (nothing was posted; the AI browser could not be used now, press again) and `refused` (nothing was posted; something stops it, with what).
 */
export type FindingSendState = 'sent' | 'unknown' | 'failed' | 'held' | 'refused' | 'scheduled'

export interface FindingSendResult {
  state: FindingSendState
  message: string
  /** The time a scheduled answer goes out (ISO), for `scheduled`. */
  at?: string
  /** The opportunity that carries this answer (it holds the draft, the approval and the attempt); null when nothing was made. */
  opportunityId: Id | null
  /** Where the comment is, when the application knows. */
  url: string
}

/** One place of a post that was answered from the Feed: `position` null is the post itself. */
export interface FindingReplyPlace {
  position: number | null
  opportunityId: Id
  state: OpportunityState
  reason: string
  text: string
  url: string
  /** When this answer goes out by itself (ISO): set only while it is approved and waiting for its time. Null otherwise. */
  scheduledAt: string | null
}

export interface FindingReplies {
  /** The account that would speak. */
  accountLabel: string
  /** Why nothing can be sent from this post now; an empty text when something can. */
  blocked: string
  places: FindingReplyPlace[]
}

/** The Feed: what was found in the channels, reading and translating it, and answering from it. */
export interface FeedMethods {
  /**
   * What the AI judged of a channel's posts (DEC-040), newest first, at most `limit` (default 100, at most 300). `labels` keeps the given labels (all when
   * absent; a pending finding has no label and is listed only when `labels` is absent). Read-only.
   */
  'findings.list': [{ productId: Id; channelId?: Id; labels?: FindingLabel[]; limit?: number }, FindingCard[]]
  'findings.counts': [{ productId: Id; /** Only the findings of this channel; every channel of the product when absent. */ channelId?: Id }, FindingCounts]
  /** The owner looked at these findings: they stop counting as unseen. */
  'findings.markSeen': [{ ids: Id[] }, void]
  /** The owner asks to read these again: they count as unseen once more. */
  'findings.markUnseen': [{ ids: Id[] }, void]
  'findings.setStarred': [{ id: Id; starred: boolean }, void]
  /** The pictures the AI named for a post, in the order the page showed them. */
  'findings.pictures': [{ id: Id }, FindingPicture[]]
  /** One picture of a post as a data address, its longest side at most `side` pixels; null while the file is not there. */
  'findings.picture': [{ id: Id; side?: number }, { dataUrl: string } | null]
  /** Saves the stored file of a picture of a post through the system's Save dialog; null when the dialog was closed. */
  'findings.savePicture': [{ id: Id }, { path: string } | null]
  /** "Check with AI": the AI opens one post in its account's browser and reads it in full (the post, the comments, the pictures). Resolves when it is over. */
  'findings.readNow': [{ id: Id }, { state: 'read' | 'unavailable' | 'failed' | 'stopped'; message: string }]
  /** The comments under a post the AI read and judged worth a reply, in reading order (at most 25); empty for a post nobody read. Read-only. */
  'findings.thread': [{ id: Id }, FindingComment[]]
  /**
   * The AI writes (or, with `current` and `instruction`, rewrites) the comment to leave at ONE place of a thread it read: `place` is the position of a
   * comment (see findings.thread) or null for the post itself. Checked like every AI draft; nothing is stored or sent. Refused for a post the AI has not read.
   */
  'findings.writeReply': [{ id: Id; place: number | null; current?: string; instruction?: string }, { text: string }]
  /**
   * Send in the reply window: the AI puts the owner's own text, exactly as written, under the post (`place` null) or under one comment of its thread, in the
   * account's browser. The owner's press is the approval. It resolves when the send is over; `refused` and `held` mean nothing was posted.
   */
  'findings.send': [{ id: Id; place: FindingPlace | null; text: string }, FindingSendResult]
  /** Approves exactly this text for this place and puts it on a schedule: the AI browser sends it at `at` (ISO, in the future, within 30 days). */
  'findings.schedule': [{ id: Id; place: FindingPlace | null; text: string; at: string }, FindingSendResult]
  /** Takes a scheduled answer off its schedule and withdraws its approval: it is a draft of the reply window again. */
  'findings.unschedule': [{ opportunityId: Id }, { ok: true }]
  /** "Edit in full": keeps this text as the draft of this place WITHOUT approving or sending it, and says which item holds it (the full card is shown for it). */
  'findings.saveDraft': [{ id: Id; place: FindingPlace | null; text: string }, { opportunityId: Id }]
  /** What was sent from this post before, place by place, the account that sends, and why a send is not possible now (an empty text when it is). */
  'findings.replies': [{ id: Id }, FindingReplies]
  /**
   * The analysis of the whole Feed that was last made for a channel (every channel when absent) and a period (7 days when absent): the themes the noted posts
   * raise, which draws the most comments and the best score, which grows, the questions nobody answered. The numbers are counted from the posts now; null while
   * none was made. Read-only.
   */
  'feed.analysis': [{ productId: Id; channelId?: Id | null; days?: FeedPeriod }, FeedAnalysisView | null]
  /** The AI makes the analysis again from the posts the Feed holds (no browser, nothing sent). It resolves when it is kept; refused with too few posts. */
  'feed.analyze': [{ productId: Id; channelId?: Id | null; days?: FeedPeriod }, FeedAnalysisView]
  /**
   * The kept translation of a post and its comments into `language` (one of `READING_LANGUAGES`), or null while none was made. Read-only: nothing is asked of the AI.
   */
  'findings.translation': [{ id: Id; language: string }, FindingTranslation | null]
  /**
   * The AI translates the post (its title and own text) and the comments under it into `language`: plain text, no tools, no browser, nothing sent. A kept
   * translation of the same text is returned as it is unless `refresh`. Resolves when it is kept; a failure is told in words and nothing is changed.
   */
  'findings.translate': [{ id: Id; language: string; refresh?: boolean }, FindingTranslation]
  /** The kept explanation of a post in `language`, or null while none was made. Read-only. */
  'findings.assistance': [{ id: Id; language: string }, FindingAssist | null]
  /**
   * The AI explains a post in `language`: what it is about, what the person wants, what is worth noticing, where they are right and wrong, what could be
   * answered. A post the AI has not read is read first (in the account's browser, reading only). The model searches the web only when the post needs facts.
   * With `question` it answers that question about the post (kept with the explanation); with `refresh` it explains again. Nothing is posted or sent.
   */
  'findings.assist': [{ id: Id; language: string; question?: string; refresh?: boolean }, FindingAssist]
  /** The AI gives tags to the noted posts of a product that have none (no browser, no search, nothing sent). Resolves when they are kept. */
  'findings.tag': [{ productId: Id }, { tagged: number; left: number }]
  /** The tags of a period with their numbers counted from the posts (and, per tag, the last 30 days). `offsetMinutes`: the viewer's offset from UTC, for the days. Read-only. */
  'tags.view': [{ productId: Id; channelId?: Id | null; days?: FeedPeriod; offsetMinutes?: number }, TagsView]
}
