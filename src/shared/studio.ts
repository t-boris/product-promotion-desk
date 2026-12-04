// The Studio (DEC-103): posts grown from kept ideas. What the core and the screen say to each other about an idea: where it came from, how the AI
// scored it, what the owner did with it and which posts were made from it. An idea is never text to publish: "Make a post" hands it to the post form.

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
  createdAt: IsoTime
  updatedAt: IsoTime
}

/** What the list is narrowed to. `used`: a post was made from it. `all`: every idea that is not rejected (the rejected ones have their own chip). */
export const IDEA_FILTERS = ['new', 'starred', 'used', 'rejected', 'all'] as const
export type IdeaFilter = (typeof IDEA_FILTERS)[number]
export const IDEA_SORTS = ['newest', 'appeal', 'honesty'] as const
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
}

export function originIds(origin: PostOrigin | null | undefined): PostOriginIds {
  if (!origin) return {}
  return { ...(origin.ideaId ? { ideaId: origin.ideaId } : {}), ...(origin.sessionId ? { sessionId: origin.sessionId } : {}), ...(origin.angle ? { angleId: origin.angle.id } : {}) }
}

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
