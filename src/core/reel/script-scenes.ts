// The scenes of a script as they are kept, whoever wrote them: the AI or the owner by hand. A scene that is still there keeps its id, and with it what was
// made for it.

import { ApiError } from '../../shared/api'
import { REEL_MAX_SECONDS, SCENE_MAX_SECONDS, SCENE_MIN_SECONDS, scriptSeconds, type ReelScene } from '../../shared/reel'
import type { Id } from '../../shared/types'
import { oneLine } from '../assist/kit'
import { newId } from '../db/database'
import { SHOWN_MAX, TITLE_MAX, WORDS_MAX, cleanWords, type SceneDraft } from './prompts'
import type { ReelDoc } from './store'

export type GivenScene = Omit<ReelScene, 'id'> & { id?: Id }

/** The scenes the AI wrote. `known` are the ids it may go on using: none when the script is written anew. */
export function writtenScenes(drafts: readonly SceneDraft[], known: ReadonlySet<Id>): ReelScene[] {
  const used = new Set<Id>()
  return drafts.map((draft): ReelScene => {
    const id = draft.id !== undefined && known.has(draft.id) && !used.has(draft.id) ? draft.id : newId()
    used.add(id)
    return { id, kind: draft.kind, seconds: draft.seconds, title: draft.title, shown: draft.shown, happens: draft.happens, words: draft.words }
  })
}

const text = (value: string | null | undefined): string => String(value ?? '')

function sceneSeconds(raw: unknown): number {
  const seconds = Math.round(Number(raw) * 10) / 10
  return Number.isFinite(seconds) ? Math.min(SCENE_MAX_SECONDS, Math.max(SCENE_MIN_SECONDS, seconds)) : 5
}

function ownerScene(doc: ReelDoc, raw: GivenScene, id: Id): ReelScene {
  const kind = raw.kind === 'screenshot' || raw.kind === 'recording' ? raw.kind : 'animated'
  if (kind !== 'animated' && !doc.visit) throw new ApiError('invalid_input', 'A scene can show the site only after the AI visited it.')
  return {
    id,
    kind,
    seconds: sceneSeconds(raw.seconds),
    title: oneLine(text(raw.title), TITLE_MAX) || oneLine(text(raw.shown), 40),
    shown: text(raw.shown).slice(0, SHOWN_MAX),
    happens: text(raw.happens).slice(0, SHOWN_MAX),
    words: cleanWords(text(raw.words)).slice(0, WORDS_MAX)
  }
}

/** The scenes as the owner left them on the screen. */
export function ownerScenes(doc: ReelDoc, given: readonly GivenScene[]): ReelScene[] {
  const old = doc.script?.scenes ?? []
  const used = new Set<Id>()
  return given.map((raw) => {
    const before = old.find((scene) => scene.id === raw?.id && !used.has(scene.id))
    const id = before?.id ?? newId()
    used.add(id)
    return ownerScene(doc, raw, id)
  })
}

/** Refuses a script a video cannot be made from: without scenes, too long, with a silent scene or one that shows nothing. */
export function requireWhole(scenes: readonly ReelScene[]): void {
  if (scenes.length === 0) throw new ApiError('invalid_state', 'There is no script yet.')
  const total = Math.round(scriptSeconds(scenes) * 10) / 10
  if (total > REEL_MAX_SECONDS) throw new ApiError('invalid_input', `The script lasts ${total} seconds, and a video at most ${REEL_MAX_SECONDS}. Shorten or remove a scene.`)
  const silent = scenes.findIndex((scene) => scene.words.trim() === '')
  if (silent >= 0) throw new ApiError('invalid_input', `Scene ${silent + 1} has no words: the voice speaks in every scene.`)
  const empty = scenes.findIndex((scene) => scene.kind === 'animated' && scene.shown.trim() === '')
  if (empty >= 0) throw new ApiError('invalid_input', `Say what is seen in scene ${empty + 1}.`)
}
