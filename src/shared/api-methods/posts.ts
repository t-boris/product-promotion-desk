import type {
  QuickAssessArgs, QuickAssessment, QuickCaptionArgs, QuickCaptionResult, QuickPictureArgs, QuickPictureResult, QuickTrendsArgs, QuickTrendsResult
} from '../quick-ai'
import type { CardSlide, PostType, QuickCard } from '../quick-post'
import type { PostOriginIds } from '../studio'
import type {
  Attachment, ComposeResult, DraftCheckResult, DraftHelpField, DraftHelpResult, GroupChannelOption, Id, InstagramPostForm, InstagramUserTag, IsoTime,
  MaterialPreview, MixCard, MixSetting, OpportunityCard, OpportunityKind, OpportunitySource, OpportunityState, PostGroupCard, PostGroupOutcome,
  PostLength, PostMarkup, ProductUpdate, SectionEditResult, SectionQuick, VideoAs, VideoCover
} from '../types'

export interface DraftInput {
  title?: string | null
  text: string
  link?: string | null
  attachments?: Attachment[]
  /** `markdown` for a post written in the post editor; left out, the draft is `legacy` (the text is sent as it is written). */
  markup?: PostMarkup
  /** The flair of the post, by name, from the community's own list; null takes it off. Left out on a replacing draft, the earlier draft's flair stays (a post's other editors do not know it). */
  flair?: string | null
  /** The one topic of the post on a platform that has a field for it (Threads); null takes it off. Left out on a replacing draft, the earlier draft's topic stays. */
  topicTag?: string | null
  /** `reel`: the post's one video goes out as a Reel where the channel takes one (a Facebook Page through its API); null: the usual video post. Left out on a replacing draft, the earlier draft's choice stays while the post is still one video. */
  videoAs?: VideoAs | null
  /** The cover of the post's one video: the moment and the frame (a picture of the product's library, found by `picture.mediaId`); null takes it off. Left out on a replacing draft, the earlier draft's cover stays while the post is still that video. */
  videoCover?: VideoCover | null
  /** `story`: publish a single picture or video as a 24-hour Instagram Story through the Instagram API; null: feed post. Left out on a replacing draft, the earlier draft's choice stays while the attachments still fit. */
  postForm?: InstagramPostForm | null
  /** Custom accessibility alt text for an Instagram API picture post (up to 1000 chars); null clears it. Left out on a replacing draft, the earlier draft's text stays while pictures remain. */
  altText?: string | null
  /** People tagged on an Instagram API picture post (`[{ username, x, y }]`, up to 20); null or [] clears them. Left out on a replacing draft, earlier tags stay while pictures remain. */
  userTags?: InstagramUserTag[] | null
  /**
   * `quick` for a post written in the quick-post composer (one picture, a caption in `text`, no title; DEC-046), `article` for the long form. Left out on
   * a draft that replaces an earlier one, it keeps that draft's type (editing never changes the type); on a first draft it is `article`.
   */
  postType?: PostType
  /** The template card parameters of a quick post whose picture is a card; null when it is not. Left out on a replacing draft, the earlier draft's card stays. */
  card?: QuickCard | null
}

/** Posts and replies: review queues, the AI’s help in the editors, publishing, the content mix and one post for several channels. */
export interface PostMethods {
  // opportunities, review queues, publications (REQ-003, REQ-004)
  /**
   * Opportunities, newest first, at most 300. `productId` keeps those of one product; `source` those of one source (DEC-039): the Feed's chips are
   * `source: 'new_post'`, `'comment'`, `'reply_to_me'` and `'mention'`. Every filter is optional and they combine.
   */
  'opportunities.list': [{ channelId?: Id; productId?: Id; kind?: OpportunityKind; source?: OpportunitySource; states?: OpportunityState[]; withoutFeedAnswers?: boolean }, OpportunityCard[]]
  'opportunities.get': [{ id: Id }, OpportunityCard]
  'opportunities.prepareDraft': [{ id: Id }, OpportunityCard]
  'opportunities.saveDraft': [{ id: Id; draft: DraftInput }, OpportunityCard]
  'opportunities.approve': [{ id: Id }, OpportunityCard]
  /** The owner hides the comment the item answers from other readers on its platform, or shows it again. Only where the card says it can. */
  'opportunities.hideComment': [{ id: Id; hidden: boolean }, OpportunityCard]
  'opportunities.reject': [{ id: Id; reason?: string }, OpportunityCard]
  /** Deletes a deleted post of the owner's for good, with its drafts and approvals; only one that never went out. */
  'opportunities.purge': [{ id: Id }, { id: Id }]
  'opportunities.defer': [{ id: Id }, OpportunityCard]
  'opportunities.send': [{ id: Id }, OpportunityCard]
  /** Re-checks an 'unknown' send with the platform; only then may a new attempt happen. */
  'opportunities.reconcile': [{ id: Id }, OpportunityCard]
  /**
   * The owner settles an 'unknown' send by checking the platform themselves: it was published (optionally with its
   * link) or it was not. Without this an unreachable platform check would lock the item forever.
   */
  'opportunities.resolveUnknown': [{ id: Id; outcome: 'published' | 'not_published'; url?: string }, OpportunityCard]
  /** The AI's proposal of one flair from that list for the post as it is now (the owner presses for it): a name from the list, or null. Nothing is stored. */
  'drafts.suggestFlair': [{ channelId: Id; title: string; text: string }, { flair: string | null }]
  // The rules an AI draft passes, read against the owner's own text before it is approved. Local: no engine, nothing stored.
  'drafts.check': [{ opportunityId: Id; form?: { title: string; text: string; link: string; markup?: PostMarkup; cardHeadline?: string } }, DraftCheckResult]
  'drafts.outline': [{ form: { title: string; text: string }; kind: 'carousel' | 'video' }, { kind: 'carousel' | 'video'; parts: { show: string; say: string }[] }]
  /** The caption of a picture post cut into the slides of a carousel the application draws (a headline and a short text each). Nothing is stored. */
  'drafts.slides': [{ caption: string }, { slides: CardSlide[] }]
  'drafts.words': [{ form: { title: string; text: string } }, { topic: string; keywords: string[] }]
  /** The owner's own draft put into another language (one of `READING_LANGUAGES`). Nothing is stored: the editor takes the answer and the owner saves. */
  'drafts.translate': [{ form: { title: string; text: string }; language: string }, { title: string; text: string }]
  /**
   * The AI writes (the field is empty, or `post`) or improves (the field is filled, steered by the owner's `instruction`) the title or the
   * text of a reply or of a post. A card is named by `opportunityId`; a new publication that has no card yet, by `channelId`. `form` is
   * the editor as it is; `about` is what a new post is about. The text passes the checks every AI draft passes (approved facts, nothing
   * prohibited, no price or promotion without a claim, links only to the product's own addresses) and is
   * handed back once to be fixed, then refused as suggest_failed with the reasons. Nothing is saved: the owner reads the text and saves the
   * draft. Refused like every AI help: engine_unavailable; no_knowledge for a post written from nothing when no fact is approved yet; invalid_input for
   * a malformed call or a draft too long to be read whole (never cut). If the product knowledge changes while the AI writes, the text is refused
   * (suggest_failed). Like the AI drafts, it works with any ready engine.
   */
  'drafts.refine': [{ field: DraftHelpField; opportunityId?: Id; channelId?: Id; form: { title: string; text: string }; instruction?: string; about?: string; sessionId?: Id; /** For `post` written from an idea of the Studio: the same call also suggests a picture or a video. */ propose?: boolean }, DraftHelpResult]
  /**
   * What is in the material the owner gave for a post (files and folders, full paths): the files in the order they will be read, a count in words, what is left out and
   * why. Reads files, writes nothing, asks no AI. `exclude` lists files the owner took out of the list.
   */
  'material.preview': [{ paths: string[]; exclude?: string[] }, MaterialPreview]
  /**
   * The AI makes ONE post from the owner's material (files and folders, read by the application, never by the AI) and what the owner says the post should be like
   * (`brief`, up to 2000 characters, several lines allowed) and how long it should be. The answer is a title, a Markdown text and the pictures the AI placed, each already a
   * picture of the library (`![alt](media:ID)`); a picture that could not be kept is left out and named in `notes`. The text passes the checks every AI text passes (nothing
   * prohibited, no price, discount or free offer without an approved fact, links only to the product's own addresses, no credentials); the owner's material stands where
   * approved facts stand for a post made from nothing. Nothing is saved: the owner reads and changes the post and saves it like any other. Refused like every AI help:
   * engine_unavailable; no_knowledge when there is no document, no wish and no approved fact; invalid_input for a malformed call or nothing to work from;
   * suggest_failed when the answer is blocked by the checks after one repair, or the product knowledge changed while the AI wrote.
   */
  'drafts.compose': [
    { channelId?: Id; opportunityId?: Id; material: string[]; exclude?: string[]; brief?: string; length?: PostLength; form: { title: string; text: string } },
    ComposeResult
  ]
  /**
   * "Change a part": the owner selected characters `start` to `end` of the post's text and says what should change (`quick`: shorter, longer, simpler, warmer, rewrite;
   * and/or `instruction`, up to 600 characters). The AI is shown the title, the words around the section and the section, and returns only the new section, which the
   * screen shows beside the old one. Pictures of the section (`![alt](media:ID)`) stay; the new part may hold only the pictures the old one held. The text passes the checks every
   * AI text passes, except that what the old section already said (a price, a link) stays the owner's. Nothing is saved. Refused like every AI help: engine_unavailable;
   * invalid_input for a malformed call, a selection that is empty, longer than 6000 characters or not inside the text, nothing asked for, or a reply; suggest_failed when
   * the answer is blocked by the checks after one repair, or the product knowledge changed while the AI wrote.
   */
  'drafts.editSection': [
    { channelId?: Id; opportunityId?: Id; form: { title: string; text: string }; start: number; end: number; quick?: SectionQuick; instruction?: string },
    SectionEditResult
  ]
  /**
   * The AI in the quick-post composer (REQ-004). Four helps, each the owner's own press, none of them stores or changes anything: the owner reads the
   * answer and presses to use it. All of them stand on the approved product knowledge; with none approved, no_knowledge. engine_unavailable like every AI
   * help; invalid_input for a malformed call, a platform that is not one of the quick ones, or a caption too long to be read whole (never cut);
   * suggest_failed when the AI's answer is blocked by the safety checks after one repair, or when the product knowledge changed while it worked.
   * `quick.caption` writes (empty caption) or improves the caption for the platform's form; `quick.picture` proposes a card's headline, style and colour or
   * an illustration's description; `quick.assess` is the marketer, which judges the caption and the picture against the goal the approved knowledge states.
   */
  'quick.caption': [QuickCaptionArgs, QuickCaptionResult]
  'quick.picture': [QuickPictureArgs, QuickPictureResult]
  'quick.assess': [QuickAssessArgs, QuickAssessment]
  /**
   * The trend analyst: only when the owner asks. The AI looks at the platform's own search pages for the channel's topics in the channel's account's
   * browser (the AI browser, read-only: it opens pages and reads them, and clicks, types, replies, follows and posts nothing) and proposes an angle from
   * what it saw. The progress is the run of the AI browser (`ai.activity`, subject `quickTrendsSubject(channelId)`). A search that cannot run or finds
   * nothing is a state with a message, never an error: the owner can write and make the picture all the same. engine_unavailable and no_knowledge as for
   * every help; invalid_input for a channel that is not a quick one or is not the product's.
   */
  'quick.trends': [QuickTrendsArgs, QuickTrendsResult]
  'publications.suggest': [{ channelId: Id }, OpportunityCard]
  /** AI-suggested non-promotional personal post for a human profile account (no product mention, no links; draft only). */
  'publications.suggestPersonal': [{ channelId: Id }, OpportunityCard]
  /**
   * `ideaId`: the idea of the Studio the post was made from (an idea of the same product); the post remembers it. `sessionId`, `angleId`: the session of
   * the workbench it was made in and the angle chosen there. A post made in a session on a topic keeps the topic as an idea.
   */
  'publications.create': [{ channelId: Id; draft: DraftInput } & PostOriginIds, OpportunityCard]

  // content mix and the owner's own updates (DEC-033). The mix itself is saved with channels.updateSettings({ mix }).
  /** The mix of a channel as the owner sees it: each kind, when it last gave a draft and when the next is due, what waits, what is unused. */
  'mix.get': [{ channelId: Id }, MixCard]
  /**
   * The AI's proposal for the mix, from the steps of the channel's plan (asks the AI for a plan first when it has none with a rhythm).
   * Nothing is saved or switched on: the owner edits it and saves it.
   */
  'mix.propose': [{ channelId: Id }, MixSetting[]]
  /** Adds a note ("What's new") the AI may write one own-update post from. A note says what the owner did, in a line or two. */
  'updates.add': [{ productId: Id; text: string }, ProductUpdate]
  'updates.list': [{ productId: Id }, ProductUpdate[]]
  /** Removes a note that was not used. */
  'updates.remove': [{ id: Id }, void]

  // one post for several channels (DEC-032): a group is a wrapper, each version is an ordinary post of one channel
  /** Writes the post once for two or more channels of one product. Nothing is approved or sent. */
  /** `ideaId`: as for `publications.create`; every version is linked, and they count as one post of the idea. */
  'postGroups.create': [{ productId: Id; channelIds: Id[]; draft: DraftInput } & PostOriginIds, PostGroupCard]
  /** "Also post to…": an existing post of the owner joins a group (made if it has none) and gets a version for each channel. */
  'postGroups.extend': [{ opportunityId: Id; channelIds: Id[] }, PostGroupCard]
  'postGroups.get': [{ id: Id }, PostGroupCard]
  /** Groups of a product that still have a version, newest first. */
  'postGroups.list': [{ productId: Id }, PostGroupCard[]]
  /** The product's channels with whether this post fits each as it is; the app suggests those that fit. Nothing is chosen for the owner. */
  /** `from`: the channel of the post the rows are asked for ("Also post to…"): its own site address is not the other channels'. */
  'postGroups.channels': [{ productId: Id; draft: DraftInput; chosen?: Id[]; from?: Id }, GroupChannelOption[]]
  /** The AI rewrites the master for each version's platform (the limits, plain text). A version the owner edited by hand stays unless `force`. */
  'postGroups.adapt': [{ id: Id; opportunityIds?: Id[]; force?: boolean }, PostGroupOutcome]
  /** The owner's one press after reading every version: approves each version, each by its own exact content. `seen` is the draft of each version the owner was shown. */
  'postGroups.approve': [{ id: Id; seen: Record<Id, Id> }, PostGroupOutcome]
  /** Sets one planned send time on every approved version whose latest draft is the one in `seen`; versions that cannot take a time are named with their reason. */
  'postGroups.schedule': [{ id: Id; at: IsoTime; seen: Record<Id, Id> }, PostGroupOutcome]
  /** Places each approved version whose latest draft is the one in `seen` on the next free posting time of its channel; channels without posting times are named and left unscheduled. */
  'postGroups.enqueue': [{ id: Id; seen: Record<Id, Id> }, PostGroupOutcome]
  /** The owner's one press: sends the approved versions one after another; one that fails stops nothing else. */
  'postGroups.sendAll': [{ id: Id }, PostGroupOutcome]
  /** Deletes the versions that were not sent; a sent one stays. */
  'postGroups.remove': [{ id: Id }, PostGroupCard]
  /** Sets or clears the planned send time of a post or a reply, on any channel. Scheduling never approves. */
  'publications.schedule': [{ id: Id; at: IsoTime | null }, OpportunityCard]
  /** Puts the item on its channel's next free posting time (the channel's `postingSlots`); refused when the channel has none. */
  'publications.enqueue': [{ id: Id }, OpportunityCard]
}
