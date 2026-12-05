// The Studio (DEC-103): posts grown from kept ideas. What the core and the screen say to each other about an idea: where it came from, how the AI
// scored it, what the owner did with it and which posts were made from it. An idea is never text to publish: "Make a post" hands it to the post form.

import type { IdeaPostVersion, IdeaResults } from './studio-series'
import { clockOf, type MediaTranscript } from './transcripts'
import type { Id, IsoTime } from './types'

export const MAX_IDEA_TITLE = 120
export const MAX_IDEA_DETAIL = 800
export const MAX_IDEA_SOURCE_NOTE = 200
export const MAX_SCORE_REASON = 160
/** The owner's wish for a batch of ideas or for a mix: a line or two. */
export const MAX_IDEA_WISH = 300

/** How many ideas one request to the AI may ask for. */
export const IDEAS_COUNT_MIN = 4
export const IDEAS_COUNT_MAX = 12
export const IDEAS_COUNT_DEFAULT = 8
/** How many ideas a mix takes and how many it gives by default. */
export const MIX_MIN = 2
export const MIX_MAX = 5
export const MIX_COUNT_DEFAULT = 3
export const MIX_COUNT_MAX = 6

export const IDEAS_PAGE_DEFAULT = 30
export const IDEAS_PAGE_MAX = 100

/** Who or what an idea came from: the AI, the owner's own hand, a mix of other ideas, a theme of the Feed, the audience's words, a date ahead. */
export const IDEA_SOURCES = ['ai', 'owner', 'mix', 'feed', 'words', 'dates'] as const
export type IdeaSource = (typeof IDEA_SOURCES)[number]
/** The sources the owner can add an idea with (the AI's and a mix are made only by their own calls). */
export const OWNER_IDEA_SOURCES = ['owner', 'feed', 'words', 'dates'] as const
export type OwnerIdeaSource = (typeof OWNER_IDEA_SOURCES)[number]

/** What the owner said about an idea. `new` is also where a star taken off or a rejection taken back returns it. */
export const IDEA_STATUSES = ['new', 'starred', 'rejected'] as const
export type IdeaStatus = (typeof IDEA_STATUSES)[number]

/**
 * The four judgements the AI gives with an idea, 1 to 10 each with one line of why. `appeal`: will the audience stop for it. `clickbait`: how much
 * the hook promises more than the post gives (high is a warning). `honesty`: can everything be backed by the approved statements. `effort`: what the
 * owner must make or shoot (high is much work).
 */
export const IDEA_SCORE_KEYS = ['appeal', 'clickbait', 'honesty', 'effort'] as const
export type IdeaScoreKey = (typeof IDEA_SCORE_KEYS)[number]
export interface IdeaScore {
  value: number
  reason: string
}
export type IdeaScores = Record<IdeaScoreKey, IdeaScore>

/** A post made from an idea: one row of the Posts screen (a post for several channels is one). */
export interface IdeaPost {
  /** One of the post's versions: the Posts screen finds its row by it. */
  opportunityId: Id
  title: string
  /** The post on each of its channels, in the order they were made: where each stands and the latest numbers of the sent ones. */
  versions: IdeaPostVersion[]
}

export interface StudioIdea {
  id: Id
  productId: Id
  title: string
  /** What the post would say and why it would work. Empty for an idea the owner added with a title only. */
  detail: string
  source: IdeaSource
  /** What it grew from, in words: the theme, the phrase, the date, the wish. */
  sourceNote: string
  /** For a mix: the ideas it was made of that are still kept. */
  parents: { id: Id; title: string }[]
  /** Null for an idea the AI did not make: nothing judged it. */
  scores: IdeaScores | null
  /** The keys of the platforms it suits; may be empty. */
  platforms: string[]
  status: IdeaStatus
  /** The posts made from it that were not deleted. */
  posts: IdeaPost[]
  /** What its sent posts brought together; null while none was sent. */
  results: IdeaResults | null
  createdAt: IsoTime
  updatedAt: IsoTime
}

/** What the list is narrowed to. `used`: a post was made from it. `all`: every idea that is not rejected (the rejected ones have their own chip). */
export const IDEA_FILTERS = ['new', 'starred', 'used', 'rejected', 'all'] as const
export type IdeaFilter = (typeof IDEA_FILTERS)[number]
/** `results`: the ideas whose sent posts brought the most first; an idea with no sent post stands after them. */
export const IDEA_SORTS = ['newest', 'appeal', 'honesty', 'results'] as const
export type IdeaSort = (typeof IDEA_SORTS)[number]

export type IdeaCounts = Record<IdeaFilter, number>

export interface IdeasPageQuery {
  productId: Id
  status?: IdeaFilter
  /** Searches the title, the detail and what the idea came from. */
  query?: string
  sort?: IdeaSort
  offset?: number
  limit?: number
}

export interface IdeasPage {
  total: number
  ideas: StudioIdea[]
  /** How many ideas each chip would show under the same search. */
  counts: IdeaCounts
}

/** What a request to the AI gave: the ideas kept (as `new`), and how many of its ideas were left out because the owner already keeps them. */
export interface IdeasMade {
  ideas: StudioIdea[]
  repeated: number
}

/** Something the application already knows that can become an idea with one press. */
export const IDEA_SOURCE_KINDS = ['feed', 'words', 'dates', 'notes'] as const
export type IdeaSourceKind = (typeof IDEA_SOURCE_KINDS)[number]
export interface IdeaSourceItem {
  kind: IdeaSourceKind
  /** Stable for the same item while it is offered. */
  key: string
  title: string
  detail: string
  sourceNote: string
}
export interface IdeaSourcesView {
  counts: Record<IdeaSourceKind, number>
  items: IdeaSourceItem[]
}

/** The source an idea made from such an item is kept with: a note of the owner is the owner's own. */
export const sourceOfKind = (kind: IdeaSourceKind): OwnerIdeaSource => (kind === 'notes' ? 'owner' : kind)

/** How two titles are compared: case, spacing, quotes and punctuation do not make an idea a new one. */
export function ideaTitleKey(title: string): string {
  return title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** What the post form is told the post is about: the idea's title and, when it has one, its detail. */
export function ideaAbout(idea: Pick<StudioIdea, 'title' | 'detail'>): string {
  const title = idea.title.trim()
  const detail = idea.detail.trim()
  if (detail === '') return title
  return `${/[.!?…:]$/.test(title) ? title : `${title}.`} ${detail}`
}

// ───────────────────────────── the workbench (a session on one idea) ─────────────────────────────

export const MAX_SESSION_TOPIC = 300
/** What the owner writes to the AI in one turn. */
export const MAX_SESSION_TEXT = 2_000
export const MAX_SESSION_REPLY = 1_200
/** The running summary the application keeps of a session and gives to every call: what was decided, what the owner likes and rejects. */
export const MAX_SESSION_SUMMARY = 1_200
export const MAX_ANGLE_TITLE = 120
export const MAX_ANGLE_HOOK = 200
export const MAX_ANGLE_SKETCH = 600
export const MAX_ANGLE_LINE = 300
/** The most angle cards one answer of the AI carries. */
export const ANGLES_PER_TURN = 4
/** How many angles a cross takes. */
export const CROSS_MIN = 2
export const CROSS_MAX = 3
export const SESSIONS_LISTED = 20

/** The form a post of an angle takes. */
export const ANGLE_FORMATS = ['text', 'picture', 'carousel', 'video', 'story', 'question'] as const
export type AngleFormat = (typeof ANGLE_FORMATS)[number]

/** What the owner said about an angle. `new` is also where a keep or a drop taken back returns it. */
export const ANGLE_STATUSES = ['new', 'kept', 'dropped'] as const
export type AngleStatus = (typeof ANGLE_STATUSES)[number]

/**
 * What the owner asks with a turn. The quick asks send a fixed instruction (and what is typed with it); `free` is only what is typed. `cross` is
 * the turn `studio.angles.cross` writes: it is never asked through `studio.sessions.say`.
 */
export const SESSION_ASKS = ['angles', 'sharper', 'safer', 'another_side', 'compare', 'free'] as const
export type SessionAsk = (typeof SESSION_ASKS)[number]
export type TurnAsk = SessionAsk | 'cross'

/** How well an angle suits one platform of the product's channels, 1 to 10 with one line of why. */
export interface PlatformFit extends IdeaScore {
  platform: string
}

/** One way to make the post, proposed by the AI in a session. It is never text to publish. */
export interface StudioAngle {
  id: Id
  sessionId: Id
  /** The AI's turn that proposed it. */
  turnId: Id
  title: string
  /** The first line the reader sees. */
  hook: string
  /** How the post would go. */
  sketch: string
  /** Who it is for. */
  audience: string
  format: AngleFormat
  platforms: string[]
  scores: IdeaScores
  /** May be empty: the AI gives it only for the product's platforms. */
  fit: PlatformFit[]
  /** What could go wrong or be untrue; '' when the AI named nothing. */
  risks: string
  /** What the owner must make, shoot or provide; '' when nothing. */
  needs: string
  /** For a cross: the angles it was made of that are still kept in the session. */
  parents: { id: Id; title: string }[]
  /** What of the session's material the angle stands on, as the AI named it; only material that is still in the session. */
  uses: AngleUse[]
  status: AngleStatus
  createdAt: IsoTime
}

export interface StudioTurn {
  id: Id
  role: 'owner' | 'ai'
  /** The owner's words (may be empty under a quick ask), or the AI's reply. */
  text: string
  /** For the owner's turn: what was asked. `free` for the AI's. */
  ask: TurnAsk
  /** For the AI's turn: the angle cards it came with. */
  angles: StudioAngle[]
  createdAt: IsoTime
}

export interface StudioSession {
  id: Id
  productId: Id
  /** Null for a session started from a topic the owner typed. */
  ideaId: Id | null
  title: string
  chosenAngleId: Id | null
  createdAt: IsoTime
  updatedAt: IsoTime
}

/** A session whole: its idea (when it has one and the idea is still kept), the conversation in order, and every angle. */
export interface StudioSessionDetail extends StudioSession {
  idea: StudioIdea | null
  turns: StudioTurn[]
  /** Every angle of the session, the newest first. */
  angles: StudioAngle[]
}

/** A session in the list of recent ones. */
export interface StudioSessionListItem {
  id: Id
  ideaId: Id | null
  title: string
  turns: number
  kept: number
  /** The title of the chosen angle, or null. */
  chosen: string | null
  updatedAt: IsoTime
}

// ───────────────────────────── the material of a session ─────────────────────────────

/**
 * What the owner gave a session to work from: a picture, a video or a recording of the library, a note of their own, or the text of a document.
 * The AI is shown the pictures and frames of the videos, and reads the notes, the documents and what is said in the videos and recordings.
 */
export const MATERIAL_KINDS = ['picture', 'video', 'audio', 'note', 'document'] as const
export type MaterialKind = (typeof MATERIAL_KINDS)[number]

export const MAX_NOTE_TEXT = 8_000
export const MATERIALS_PER_SESSION = 40
/** How many frames the window takes of a video, spread over its length. */
export const FRAMES_PER_VIDEO = 6
/** The longest side of a frame taken for the AI. */
export const FRAME_SIDE = 1024
/** The most text of the material one call of the AI is given: of one item, and of all of them together. */
export const AI_MATERIAL_PER_ITEM = 8_000
export const AI_MATERIAL_TOTAL = 24_000
/** The most pictures (the owner's pictures first, then frames of the videos) one call of the AI is shown. */
export const AI_MATERIAL_IMAGES = 8
/** The most text of the material a writer of the post form is given. */
export const POST_MATERIAL_CHARS = 6_000
export const USES_PER_ANGLE = 4

export interface MaterialFrame {
  atMs: number
  /** The frame as a picture of the library. */
  mediaId: Id
}

/** How much of an item's text the AI is given when it does not fit whole. */
export interface MaterialGiven {
  chars: number
  ofChars: number
  /** For a transcript: the moment the given part ends at. */
  untilMs: number | null
}

/** A file the material did not take: its name, and why in words. */
export interface MaterialRefusal {
  name: string
  why: string
}

export interface StudioMaterial {
  id: Id
  sessionId: Id
  kind: MaterialKind
  /** The file's name; '' for a note. */
  title: string
  /** A note's text, or the text read from a document; '' for a file of the library. */
  text: string
  position: number
  createdAt: IsoTime
  /** The file of the library, for a picture, a video and a recording. */
  media: { id: Id; name: string; mime: string; bytes: number; width: number | null; height: number | null } | null
  /** For a video and a recording: what is said in it, once it was asked for. */
  transcript: MediaTranscript | null
  /** For a video: the frames taken of it for the AI. */
  frames: MaterialFrame[]
  /** Set when the AI is given only a part of this item's text; null when it gets all of it (or the item has none). */
  given: MaterialGiven | null
}

/** What of the material an angle stands on. */
export interface AngleUse {
  materialId: Id
  /** The material's name as the card shows it. */
  title: string
  /** The moment of a video or a recording, when the AI named one. */
  atMs: number | null
  why: string
}

/** A use as the angle card says it: "yacht.mp4 at 0:42 — the proposal moment". */
export function useLine(use: Pick<AngleUse, 'title' | 'atMs' | 'why'>): string {
  const what = use.atMs === null ? use.title : `${use.title} at ${clockOf(use.atMs)}`
  return use.why ? `${what} — ${use.why}` : what
}

/** What the post form is offered of a session's material when "Make the post" is pressed. */
export interface MaterialForPost {
  /** The pictures and videos of the session, in its order (a recording is never a part of a post). */
  media: { mediaId: Id; name: string; mime: string }[]
  /** The one to start with: what the chosen angle uses, else the first video, else the first picture; null when there is none. */
  preselect: Id | null
  /** Whether the writers of the form are given notes, documents or transcripts of the session. */
  hasText: boolean
}

/** The longest "what the post is about" the post form is given: an idea with its chosen angle fits whole. */
export const MAX_POST_ABOUT = 2_000

/** What a new post is made from in the Studio: an idea, a session on it (or on a topic), and the angle chosen there. */
export interface PostOrigin {
  ideaId: Id | null
  sessionId: Id | null
  /** The idea's title, or the session's topic. */
  title: string
  detail: string
  angle: Pick<StudioAngle, 'id' | 'title' | 'hook' | 'sketch' | 'format'> | null
}

/** What the saved post is told to remember: the ids only. */
export interface PostOriginIds {
  ideaId?: Id
  sessionId?: Id
  angleId?: Id
  /** The AI's suggestion of a picture or a video that came with the written post. */
  suggestionId?: Id
}

export function originIds(origin: PostOrigin | null | undefined, suggestion: Pick<MediaSuggestion, 'id'> | null = null): PostOriginIds {
  if (!origin) return {}
  return {
    ...(origin.ideaId ? { ideaId: origin.ideaId } : {}),
    ...(origin.sessionId ? { sessionId: origin.sessionId } : {}),
    ...(origin.angle ? { angleId: origin.angle.id } : {}),
    ...(suggestion ? { suggestionId: suggestion.id } : {})
  }
}

// ───────────────────────────── the picture or video the AI suggests for a post ─────────────────────────────

/** The longest suggestion: one plain line. */
export const MAX_MEDIA_SUGGESTION = 300

/** `carousel`: several cards swiped one after another; only the writer of a picture post may suggest it, and it brings the slides with it. */
export const MEDIA_SUGGESTION_KINDS = ['picture', 'video', 'carousel'] as const
export type MediaSuggestionKind = (typeof MEDIA_SUGGESTION_KINDS)[number]

/**
 * What the AI says would suit a post it wrote from an idea best: a picture or a video, in one plain line. It is said to the owner, so it is in the
 * application's language, and it is kept (by `id`) so that it can be shown on the saved post and translated. It is never published.
 */
export interface MediaSuggestion {
  id: Id
  kind: MediaSuggestionKind
  text: string
}

/** The application's words before the suggestion. */
export const suggestionLabel = (kind: MediaSuggestionKind): string => (kind === 'video' ? 'Suggested video:' : kind === 'carousel' ? 'Suggested carousel:' : 'Suggested picture:')

/** The origin of a post made from an idea alone. */
export const originOfIdea = (idea: Pick<StudioIdea, 'id' | 'title' | 'detail'>): PostOrigin => ({ ideaId: idea.id, sessionId: null, title: idea.title, detail: idea.detail, angle: null })

/** The origin of a post made from a session: its idea (or its topic) and the angle chosen in it, when one is. */
export function originOfSession(session: StudioSessionDetail): PostOrigin {
  const chosen = session.angles.find((angle) => angle.id === session.chosenAngleId) ?? null
  return {
    ideaId: session.idea?.id ?? null,
    sessionId: session.id,
    title: session.idea?.title ?? session.title,
    detail: session.idea?.detail ?? '',
    angle: chosen ? { id: chosen.id, title: chosen.title, hook: chosen.hook, sketch: chosen.sketch, format: chosen.format } : null
  }
}

/**
 * The origin of a post made with "Make a post" on an idea: the idea's session when it was developed in one of this product (so the post gets its
 * material, its chosen angle and the angles kept there), the idea alone otherwise.
 */
export function originOfAskedIdea(idea: Pick<StudioIdea, 'id' | 'title' | 'detail' | 'productId'>, session: StudioSessionDetail | null): PostOrigin {
  return session && session.ideaId === idea.id && session.productId === idea.productId ? originOfSession(session) : originOfIdea(idea)
}

const sentence = (text: string): string => (/[.!?…:]$/.test(text) ? text : `${text}.`)

/**
 * What the AI writers of the post form are told the post is about: the idea, and after it the chosen angle (its name, its hook, how the post goes,
 * its format). One line, always under `MAX_POST_ABOUT` (the parts have their own limits).
 */
export function postAbout(origin: PostOrigin): string {
  const idea = ideaAbout(origin)
  if (!origin.angle) return idea
  const { title, hook, sketch, format } = origin.angle
  return [sentence(idea), `Chosen angle: ${sentence(title.trim())}`, `Hook: "${hook.trim()}".`, `How the post goes: ${sentence(sketch.trim())}`, `Format: ${format}.`].join(' ')
}
