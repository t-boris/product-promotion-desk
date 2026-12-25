import type {
  AngleStatus, IdeaSourcesView, IdeaStatus, IdeasMade, IdeasPage, IdeasPageQuery, MaterialForPost, MaterialRefusal, MediaSuggestion, OwnerIdeaSource,
  SessionAsk, StudioIdea, StudioMaterial, StudioSessionDetail, StudioSessionListItem
} from '../studio'
import type { SeriesOptions, SeriesRhythm, SeriesRow, StudioSeries } from '../studio-series'
import type { StudioTranslateKind, StudioTranslation } from '../studio-translate'
import type { Id } from '../types'

/** The Studio: ideas, the workbench, its material and series of posts. */
export interface StudioMethods {
  /** The material of a session of the Studio, in the order it was added. */
  'studio.materials.list': [{ sessionId: Id }, StudioMaterial[]]
  /** Files the owner chose or dropped (full paths): pictures, videos and recordings go to the library, text files are read. What is not taken is named in `refused`. */
  'studio.materials.addFiles': [{ sessionId: Id; paths: string[] }, { added: StudioMaterial[]; refused: MaterialRefusal[] }]
  /** A picture pasted or dropped as bytes. */
  'studio.materials.addPicture': [{ sessionId: Id; name: string; base64: string; origin?: 'pasted' | 'dropped' }, StudioMaterial]
  'studio.materials.addNote': [{ sessionId: Id; text: string }, StudioMaterial]
  'studio.materials.editNote': [{ id: Id; text: string }, StudioMaterial]
  /** Takes an item out of the session; a file stays in the library. */
  'studio.materials.remove': [{ id: Id }, void]
  /** The frames the window took of a video (JPEG, base64), each with its moment: kept in the library and shown to the AI. */
  'studio.materials.setFrames': [{ id: Id; frames: { atMs: number; base64: string }[] }, StudioMaterial]
  /** What "Make the post" offers the post form of a session's material: its pictures and videos, and the one to start with. */
  'studio.materials.forPost': [{ sessionId: Id }, MaterialForPost]
  // the Studio (DEC-103): the ideas a product keeps for its posts. The AI only proposes; nothing here writes, approves or posts a post.
  /** One page of the product's ideas, with how many each chip would show under the same search. `status` 'all' is every idea that is not rejected. */
  'studio.ideas.page': [IdeasPageQuery, IdeasPage]
  'studio.ideas.get': [{ id: Id }, StudioIdea]
  /** What the application already knows that can become an idea with one press (Feed themes, the audience's words, dates ahead, the owner's notes). No AI. */
  'studio.ideas.sources': [{ productId: Id }, IdeaSourcesView]
  /** The owner's own idea, or one of the items of `studio.ideas.sources`, kept as an idea. */
  'studio.ideas.add': [{ productId: Id; title: string; detail?: string; source?: OwnerIdeaSource; sourceNote?: string }, StudioIdea]
  'studio.ideas.update': [{ id: Id; title?: string; detail?: string; status?: IdeaStatus }, StudioIdea]
  'studio.ideas.remove': [{ id: Id }, { removed: true }]
  /** The AI proposes `count` ideas (4 to 12, 8 by default) from what the application knows and the owner's wish. They are kept as `new`. */
  'studio.ideas.suggest': [{ productId: Id; wish?: string; count?: number }, IdeasMade]
  /** The AI proposes `count` new ideas (3 by default) that combine 2 to 5 of the kept ones. The chosen ideas stay as they are. */
  'studio.ideas.mix': [{ productId: Id; ideaIds: Id[]; wish?: string; count?: number }, IdeasMade]
  /**
   * The workbench: a kept conversation about one idea (or about a topic the owner typed). `open` returns the session of the idea, making it when
   * there is none yet; with a `topic` and no idea it always starts a new one. Nothing here writes, approves or posts a post.
   */
  'studio.sessions.open': [{ productId: Id; ideaId?: Id; topic?: string }, StudioSessionDetail]
  'studio.sessions.get': [{ id: Id }, StudioSessionDetail]
  /** The session an idea is developed in, when it has one; null otherwise. Nothing is opened: "Make a post" on an idea asks it, so the post gets the session's material and angles. */
  'studio.sessions.ofIdea': [{ ideaId: Id }, StudioSessionDetail | null]
  /** The picture or video the AI suggested for a post made from an idea, as it is kept with the post; null when it has none. */
  'studio.suggestions.ofPost': [{ opportunityId: Id }, MediaSuggestion | null]
  /** The window answers the core's request to draw a card (the event `card`): the picture it stored in the library, or why it could not. */
  'studio.cards.drawn': [{ requestId: string; mediaId?: Id; error?: string }, { taken: boolean }]
  /** The product's sessions, the one worked on last first. */
  'studio.sessions.list': [{ productId: Id }, StudioSessionListItem[]]
  /**
   * The owner's turn and the AI's answer to it: one call of the engine (and one repair of a wrong answer). `ask` is a quick ask or `free` (then
   * `text` is required). Both turns, the new angle cards and the new running summary are kept together, or nothing is when the AI fails
   * (engine_unavailable, no_knowledge, proposal_failed).
   */
  'studio.sessions.say': [{ id: Id; text?: string; ask?: SessionAsk }, StudioSessionDetail]
  /** The angle the post is made from, one at a time; `null` clears it. A chosen angle is kept. */
  'studio.sessions.choose': [{ id: Id; angleId: Id | null }, StudioSessionDetail]
  /** Keep or drop an angle, or take either back (`new`). Dropping the chosen angle clears the choice. */
  'studio.angles.update': [{ id: Id; status: AngleStatus }, StudioSessionDetail]
  /** The AI joins two or three angles of a session into one new angle. The crossed angles stay as they are. */
  'studio.angles.cross': [{ sessionId: Id; angleIds: Id[]; wish?: string }, StudioSessionDetail]
  /** What the panel of a new series needs besides the session: the product's channels that can take posts, with their posting times and the times held. */
  'studio.series.options': [{ sessionId: Id }, SeriesOptions]
  /** The series of a session, the newest first, each post with where its making stands and what became of the draft. */
  'studio.series.list': [{ sessionId: Id }, StudioSeries[]]
  /**
   * Keeps a series (2 to 10 angles, at most 30 posts; the rows as the preview showed them) and starts writing its posts one after another: one call
   * of the AI each, through the writers of the post form. It returns at once; the rows move from `waiting` to `done` or `failed`. Every post is a
   * draft with a planned time and its origin: nothing is approved, and nothing is sent unless the owner approves it in Posts before its time.
   */
  'studio.series.make': [{ sessionId: Id; rhythm: SeriesRhythm; firstDay: string; rows: SeriesRow[] }, StudioSeries]
  /** Stops a series being written: the post in the making is finished, the rest are left unmade. What was made stays. */
  'studio.series.stop': [{ id: Id }, StudioSeries]
  /** Writes one post of a series again after it failed: only that one, the others stay as they are. */
  'studio.series.retry': [{ postId: Id }, StudioSeries]
  /**
   * The AI translates the texts of one card of the Studio (an idea, an angle, a reply of the AI) into `language` (one of `READING_LANGUAGES`), all
   * of them in one call. Nothing is stored and nothing is changed: the window shows the translation under the original while it is open.
   */
  'studio.translate': [{ kind: StudioTranslateKind; id: Id; language: string }, StudioTranslation]
}
