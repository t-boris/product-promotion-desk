import type {
  FrameMove, Reel, ReelEstimate, ReelFile, ReelListItem, ReelScene, ReelScope, ReelServiceRole, ReelServicesView, ReelShape, VisualSource
} from '../reel'
import type { Id } from '../types'

/** AI video: from a script to a finished file. */
export interface ReelMethods {
  'reels.list': [{ productId: Id }, ReelListItem[]]
  'reels.get': [{ id: Id }, Reel]
  /** The unfinished or finished video that was started from an idea, a session or a post, or null. */
  'reels.of': [{ kind: 'idea' | 'session' | 'post'; originId: Id }, Reel | null]
  /** A new video. From a post: `originId` is a key of the post form's own (the form keeps its content itself), `title` names the post. */
  'reels.create': [{ productId: Id; origin: { kind: 'none' | 'idea' | 'session' | 'post'; originId?: Id; title?: string } }, Reel]
  /** Deletes the video's work with every file of it; the finished video stays in the library. */
  'reels.remove': [{ id: Id }, { removed: true }]
  'reels.update': [{ id: Id; title?: string; brief?: string; useOrigin?: boolean; site?: { on?: boolean; url?: string; plan?: string }; language?: string; voice?: string | null }, Reel]
  /** Changes the shape. Material of the site that is already captured is kept and cropped; capturing again is `reels.visit.start`. */
  'reels.shape': [{ id: Id; shape: ReelShape }, Reel]
  /** Starts a visit; refused without `confirmed` (the owner was told which AI engine reads the pages). A visit made before is replaced by it. */
  'reels.visit.start': [{ id: Id; confirmed: boolean }, Reel]
  /** The owner signed in to the site (or will not). */
  'reels.visit.signedIn': [{ id: Id; signedIn: boolean }, Reel]
  /** Brings the window the AI waits in to the front, so that the owner signs in there. */
  'reels.visit.showWindow': [{ id: Id }, { shown: boolean }]
  'reels.visit.allow': [{ id: Id; allow: boolean }, Reel]
  'reels.visit.stop': [{ id: Id }, Reel]
  /** After a stop: try the step again, go on with what was captured, or write the script without the site. */
  'reels.visit.next': [{ id: Id; next: 'retry' | 'captured' | 'without' }, Reel]
  /** A picture of the page the AI is on now, as a data address; null when there is none (or while a password field is on the page). */
  'reels.visit.look': [{ id: Id }, { picture: string | null }]
  'reels.stage': [{ id: Id; stage: 'ask' | 'visit' | 'script' | 'visuals' | 'approval' }, Reel]
  'reels.script.write': [{ id: Id }, Reel]
  /** Stops the AI that writes or changes the script. */
  'reels.script.stop': [{ id: Id }, Reel]
  'reels.script.change': [{ id: Id; remark: string }, Reel]
  /** The owner's own edit: the whole list of scenes, a scene without an id is new. */
  'reels.script.save': [{ id: Id; scenes: (Omit<ReelScene, 'id'> & { id?: Id })[] }, Reel]
  'reels.script.accept': [{ id: Id }, Reel]
  'reels.visuals.update': [
    {
      id: Id
      visualId: Id
      source?: VisualSource
      description?: string
      mediaId?: Id | null
      change?: string
      person?: 'unknown' | 'no' | 'yes'
      consent?: boolean
      shotStep?: number
      move?: FrameMove
      focus?: { x: number; y: number }
      from?: number
      to?: number
    },
    Reel
  ]
  /** Draws every visual that is not made yet. */
  'reels.visuals.prepare': [{ id: Id }, Reel]
  /** Draws one visual again, with the owner's remark. */
  'reels.visuals.redraw': [{ id: Id; visualId: Id; remark: string }, Reel]
  'reels.visuals.approve': [{ id: Id; visualId: Id; approved: boolean }, Reel]
  /** Deletes a screenshot's file and the record of its step from the computer. */
  'reels.shot.remove': [{ id: Id; step: number }, Reel]
  /** Deletes a fragment of the recording, or the whole recording, from the computer. */
  'reels.recording.cut': [{ id: Id; from: number; to: number }, Reel]
  'reels.recording.remove': [{ id: Id }, Reel]
  'reels.recording.approve': [{ id: Id; approved: boolean }, Reel]
  'reels.approve': [{ id: Id }, Reel]
  'reels.estimate': [{ id: Id; scope: ReelScope }, ReelEstimate]
  /** Makes what was estimated. `key` is the estimate's own: anything changed since, and nothing starts. */
  'reels.make': [{ id: Id; scope: ReelScope; key: string }, Reel]
  /** Puts the video together again from what is already made; costs nothing. */
  'reels.assemble': [{ id: Id }, Reel]
  /** Makes a scene of the site's material again on this computer, with another move of the frame, another approved screenshot or another fragment. */
  'reels.redoLocal': [{ id: Id; sceneId: Id; move?: FrameMove; focus?: { x: number; y: number }; shotStep?: number; from?: number; to?: number }, Reel]
  /** Which version of a redone scene stays in the video. */
  'reels.chooseTake': [{ id: Id; sceneId: Id; takeId: Id }, Reel]
  'reels.picture': [{ id: Id; file: ReelFile; side?: number }, string]
  'reels.read': [{ id: Id; file: ReelFile; offset: number; length?: number }, { base64: string; total: number }]
  'reels.services': [void, ReelServicesView]
  'reels.services.choose': [{ role: ReelServiceRole; serviceId: string }, ReelServicesView]
  /** Keeps the key in the protected storage and checks it; a key the service refuses is not kept. */
  'reels.services.setKey': [{ role: ReelServiceRole; serviceId: string; key: string }, ReelServicesView]
  'reels.services.removeKey': [{ role: ReelServiceRole; serviceId: string }, ReelServicesView]
  'reels.services.check': [{ role: ReelServiceRole; serviceId: string }, ReelServicesView]
  /** A short sample of a voice (a fixed sentence, never the script), as a data address. */
  'reels.voice.sample': [{ voice: string; language: string }, string]
}
