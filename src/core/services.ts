// Cross-module service contracts. Modules attach their implementation to `core.services` in `register()`
// and consume other modules only through these interfaces, so they can be built and tested independently.

import type { Account, AgentAsk, CapabilityKey, Channel, Claim, Id, MetricSnapshot, PostResultsView, PostStanding, SendAction } from '../shared/types'
import type { PostMissionService } from './browser-agent/post-submit'
import type { PublicFiles } from './ports'
import type { NotificationSink } from './pipeline/attention-notify'
import type { WatchMissionService } from './browser-agent/watch'
import type { ResearchMissionService } from './browser-agent/research'
import type { ResearchQuestions } from './research/questions'
import type { ResearchReplies } from './research/replies'
import type { ResearchSearch } from './research/search'
import type { ResearchCustomerAnswers } from './research/customer-answers'
import type { StudyRef } from '../shared/research'
import type { SearchEnd } from '../shared/assistant'
import type { ResearchEvidence } from './research/evidence'
import type { ResearchAnalysis } from './research/analysis'
import type { ResearchStudies } from './research/studies'
import type { MediaService } from './media/service'
import type { DownloadDeps } from './pipeline/picture-download'
import type { PeopleBook } from './pipeline/people-book'
import type { PeopleSync } from './pipeline/people-sync'
import type { MediaSuggestion, MediaSuggestionKind } from '../shared/studio'
import type { IdeaLinks } from './studio/ideas'
import type { StudioMaterials } from './studio/session-material'
import type { TranscriptionService } from './transcribe/service'
import type { OutreachHome } from '../shared/outreach'

/** Implemented by the passports module (I-1); consumed by drafting and sending (I-5, I-6). */
/** How a search of a study ended: its own key (an end is told once), the stories it added and what a failed step said. */
export interface SearchEnded {
  key: string
  end: SearchEnd
  added: number
  detail: string | null
}

export interface KnowledgeProvider {
  /** Currently approved passport version, or null before the first approval. */
  activeVersionId(productId: Id): Id | null
  /** Approved facts of the active version that may be used in promotional text. Prohibited claims are never returned. */
  approvedClaims(productId: Id): Claim[]
  /** Claims the user prohibited from any use in publications. */
  prohibitedClaims(productId: Id): Claim[]
}

/** Implemented by the pipeline module (I-5); called by the passports module when facts change. */
export interface PipelineHooks {
  /**
   * Sends pending drafts that relied on any of `changedLineageIds` back to review and invalidates their approvals.
   * Returns the number of affected opportunities. Historical (sent) publications are never touched.
   */
  invalidateForChangedFacts(productId: Id, changedLineageIds: Id[]): number
  /**
   * The channel's address changed (it was `oldAddress`): every post of the channel that is not out and holds an approval for another address
   * than it would go to now returns to review with `reason`. Returns how many. What was sent, and a post its platform already holds, stays as it is.
   */
  reviewAgainForAddress(channelId: Id, oldAddress: string, reason: string): number
}


// ───────────────────────────── Pipeline services (I-4, I-5, I-6 implement; I-7, I-8 consume) ─────────────────────────────


export interface MonitorOutcome {
  status: 'ok' | 'failed' | 'suspended' | 'skipped'
  /** Short human-readable result shown in the run log. */
  summary: string
  newOpportunities: number
  /**
   * Only for `skipped`: when the channel is tried again, when that is sooner than its regular interval (a look at a channel that could not start, DEC-042). Nothing
   * failed, so no backoff is counted.
   */
  retryAt?: string
}

/** Discussion collection (I-4). A failure of one channel is returned as an outcome and never thrown. */
export interface MonitorService {
  /**
   * One observation cycle. The first cycle stores existing comments as the baseline and creates no opportunities. `scheduled`: the scheduler started it,
   * not the owner's press, so a look in the browser gives way to the owner's own tasks on the account (see the AI agent service).
   */
  runChannel(channelId: Id, options?: { scheduled?: boolean }): Promise<MonitorOutcome>
}

/** Draft preparation, mode handling and restricted automatic replies (I-5). */
export interface DraftingService {
  /**
   * Prepares drafts for the channel's discovered opportunities and applies the channel mode:
   * observe → leave as events; draft → save drafts; approval → queue for approval; auto → send only
   * explicitly enabled simple categories through the SendGate. Returns counts for the run summary.
   */
  processChannel(channelId: Id): Promise<{ prepared: number; autoSent: number; needsUser: number }>
}

/** Authorized sending and reconciliation (I-6). Every outgoing action goes through here and the SendGate. */
export interface SendingService {
  send(opportunityId: Id): Promise<SendAction>
  /** Resolves an 'unknown' outcome by asking the platform; returns the updated action, or null if none was pending. */
  reconcile(opportunityId: Id): Promise<SendAction | null>
  /** Reconciles every unresolved action; used after launch and periodically. Returns how many were resolved. */
  reconcileAllUnknown(): Promise<number>
  /** Sends approved standalone publications whose scheduled time has arrived. Returns how many were attempted. */
  sendDuePublications(): Promise<number>
  /** Looks at the posts platforms hold for their time, and hands over the approved ones far enough ahead (DEC-077). Resolves with how many were handed over. */
  keepOwnSchedules(): Promise<number>
  /** What the schedule is waiting for (DEC-054): the planned times of the approved items that will go out by themselves, and whether something is being sent now. */
  awaited(): { dueTimes: string[]; sending: boolean }
  /** Looks again at confirmed posts that are due (a site may have removed one). Returns the changes worth telling the owner. `stop` ends the scan between posts. */
  checkStandings(stop?: () => boolean): Promise<StandingChange[]>
  /** Reads what the site shows under the sent posts that are due for it (likes, comments, views). Returns how many posts got a reading. */
  readPostNumbers(stop?: () => boolean): Promise<number>
  postResults(channelId: Id): PostResultsView
  readPostResultsNow(channelId: Id): Promise<PostResultsView>
}

/** A confirmed post whose standing on the platform changed in a way the owner should hear of: taken down, or back up. */
export interface StandingChange {
  actionId: Id
  channelId: Id
  /** The channel's target, e.g. "r/Laserengraving". */
  where: string
  url: string | null
  from: PostStanding | null
  to: PostStanding
  /** Why, in words. */
  note: string
}

/** The content mix (DEC-033): prepares the drafts that are due. It prepares drafts and nothing else: never an approval, never a send. */
export interface MixService {
  /** Looks at every channel that may be worked on and prepares what is due. Returns how many drafts were prepared. */
  /** `stop` says the scan must end now (automation was paused, the app is closing); it is asked between channels. */
  runDue(stop?: () => boolean): Promise<number>
}

/** The weekly review (DEC-057): the scheduler's job prepares the review of the week that ended, once, when it is due. */
export interface WeeklyReviewService {
  prepareDue(stop?: () => boolean): Promise<number>
}

/** The AI-answer check (DEC-061): the scheduler's job asks the buyer questions again when the last check is a month old. */
export interface AnswerCheckService {
  askDue(stop?: () => boolean): Promise<number>
}

/** Wider listening (DEC-062): the scheduler's job looks again when the last look is a week old. */
export interface ListeningService {
  lookDue(stop?: () => boolean): Promise<number>
}

/** Platform metrics snapshots (I-8). */
export interface MetricsService {
  refresh(channelId: Id): Promise<MetricSnapshot[]>
}

/** Implemented by the channels module (I-3); called by the sending service after a confirmed publication. */
export interface ChannelsService {
  /** Marks a capability verified by actual authorized use (onboarding never publishes test messages). */
  markCapabilityVerified(channelId: Id, key: CapabilityKey, detail: string): void
  /** Asks the AI for a plan of the channel and stores it (DEC-013); the content mix reads the rhythm of its steps (DEC-033). */
  preparePlan?(channelId: Id): Promise<Channel>
}

/** Implemented by the channels module; read by the attention list: an AI working on an account that waits for the owner is something that needs them (DEC-018). */
export interface AgentQuestions {
  questions(): AgentAsk[]
  /** True while a mission is running on the account (the browser of an account is not changed meanwhile, DEC-026). */
  working(accountId: Id): boolean
}

/**
 * One active computer (the cloud copy, 2026-12-12): only the computer that holds the work acts on the outside world. Without the cloud copy
 * (signed out) every computer is its own active one, as before.
 */
export interface DeskGate {
  /** True when this computer may act on the outside world: not signed in to the cloud copy, or the holder of the work. Asked right before a press. */
  isActiveComputer(): boolean
  /** True when new work may start: the active computer, and not handing the work over to another one. Asked before anything starts. */
  acceptsNewWork(): boolean
  /** The copies of the database the cloud keeps, for work that has to reach every copy (the cleanup of a campaign, REQ-030). */
  copies?: DeskCopies
}

export interface DeskCopies {
  /** `off`: not signed in here; `holder`: this computer holds the work; `away`: another computer does. */
  role(): 'off' | 'holder' | 'away'
  computer(): { id: Id; name: string }
  /** Saves the work as it is now and, once that is safe, deletes every older copy. False when it could not be saved; then nothing is deleted. */
  replace(): Promise<boolean>
  /** A small note the computers of one owner leave each other beside the copies: ids only, never anything of the work. */
  note(name: string): Promise<unknown>
  leaveNote(name: string, value: unknown): Promise<void>
}

/** Work with companies: its cleanup reaches every copy, its mail check and reminders run on the scheduler. */
export interface OutreachService {
  /** Deletes what is overdue here and goes on with the copies that were not reached yet. */
  cleanUp(): Promise<void>
  checkDue(stop?: () => boolean): Promise<number>
  /** Before a product is deleted: refuses while a campaign still holds data of companies, and forgets the password of its mailbox. */
  releaseProduct(productId: Id): void
  /** The campaigns of a product with their counts, without any company in them. */
  home(productId: Id): OutreachHome
  notifyThrough(sink: NotificationSink): void
}

export interface CoreServices {
  /** The cloud copy's one active computer; absent means this computer is the active one. */
  desk?: DeskGate
  outreach?: OutreachService
  /** The picture library (DEC-030); the draft input adds the pictures of a draft to it and reads them from it. */
  media?: MediaService
  agent?: AgentQuestions
  /** Implemented by the channels module; the send flow runs an approved publication through it when the owner chose the AI browser (B1). */
  postMissions?: PostMissionService
  /** Implemented by the channels module; the monitor's watch flow has the AI look at a channel the app has no connector for, in the account's browser (DEC-042). */
  watchMissions?: WatchMissionService
  /** Implemented by the channels module; the scheduler has it renew the keys of API accounts that end (a Threads access token, DEC-080). */
  keys?: { renewDue(): Promise<number>; current(account: Account): Promise<string | null> }
  /** The owner's place for files on a public address (DEC-081): whether one is set up, and the place itself for a connector's send. */
  publicFiles?: { ready(): boolean; open(): Promise<PublicFiles | null> }
  /** Implemented by the channels module; the quick-post helper has the AI search a platform for trends, in the account's browser, on the owner's press (REQ-004). */
  researchMissions?: ResearchMissionService
  /** Product studies (REQ-018), including the entry point for manual and scheduled work. */
  research?: ResearchStudies
  /** The only writer of research records, and what the generic reader asks about a thread (DEC-066). */
  researchEvidence?: ResearchEvidence
  researchAnalysis?: ResearchAnalysis
  researchSearch?: ResearchSearch
  researchCustomers?: ResearchCustomerAnswers
  /** The marketing assistant: research tells it that a search of a study ended, and it says in the panel what was learned (REQ-004). */
  assistant?: {
    searchEnded(ref: StudyRef, end: SearchEnded): void
    /** Where its notifications go once automation runs; what came before that is sent then. */
    notifyThrough(sink: NotificationSink): void
  }
  researchQuestions?: ResearchQuestions
  researchReplies?: ResearchReplies
  /** How a picture of a post is fetched (the network and the name lookup); absent means the real ones. A seam for tests: nothing sets it in the application. */
  pictureDeps?: DownloadDeps
  channels?: ChannelsService
  knowledge?: KnowledgeProvider
  pipeline?: PipelineHooks
  monitor?: MonitorService
  drafting?: DraftingService
  sending?: SendingService
  metrics?: MetricsService
  mix?: MixService
  weekly?: WeeklyReviewService
  answers?: AnswerCheckService
  listening?: ListeningService
  /**
   * The people met: `book` is the one way a person is added by what the application read (a comment, a follow, a like); `sync` fills it from the
   * comments already stored, after a check of a channel and once when the application starts.
   */
  people?: { book: PeopleBook; sync: PeopleSync }
  /** Who follows a channel's account and who liked its posts: the scheduler's job reads the lists that are due (once a day per channel). */
  audience?: { readDue(stop?: () => boolean): Promise<number> }
  /** Site visits (DEC-073): the scheduler's job reads again when the last reading is old. */
  visits?: { readDue(stop?: () => boolean): Promise<number>; visitorsBetween(productId: string, from: string, to: string): Promise<number> }
  /** The Studio (DEC-103): a post saved from an idea is linked to it. */
  studio?: IdeaLinks
  /** The material of the Studio's sessions: the writers of the post form read its text for a post made from a session. */
  studioMaterials?: StudioMaterials
  /**
   * What the writers of a post take from the Studio besides the material: the other angles kept in the session a post is made from ('' when
   * there are none, or the session is another product's), and the keeping of the picture or video the AI suggested with a post it wrote whole.
   */
  studioWriting?: { keptAngles(sessionId: unknown, productId: string): string; keepSuggestion(productId: string, proposed: { kind: MediaSuggestionKind; text: string }): MediaSuggestion }
  /** The series of the Studio: `idle` resolves when no series is being written (the tests wait on it). */
  studioSeries?: { idle(): Promise<void> }
  /** Speech of the library's recordings turned into text on the computer (Studio, DEC-103). */
  transcription?: TranscriptionService
}
