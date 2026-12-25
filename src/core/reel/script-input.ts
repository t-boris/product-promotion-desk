// What the AI is given to write or change the script of a video from: the brief, the product, the origin of the video and what was seen on the site.

import type { ReelScene, ReelVisit, ReelVisual } from '../../shared/reel'
import { productBlock, type Claim } from '../assist/kit'
import type { Core } from '../core'
import { loadKnowledge } from '../pipeline/context'
import { originText } from './origin'
import type { SceneDraft, ScriptInput } from './prompts'
import { isSiteSource, keptRecording } from './site-material'
import { hostOf, type ReelDoc, type StoredReel } from './store'

/** Whether the script may use the visit: it was finished, or the owner went on with what was captured. */
const usable = (visit: ReelVisit): boolean => visit.carriedOn !== 'without' && (visit.state === 'done' || visit.carriedOn === 'captured')

function seenSite(doc: ReelDoc): ScriptInput['site'] {
  const visit = doc.visit
  if (!visit || !doc.site.on || !usable(visit)) return null
  const recording = keptRecording(doc)
  return {
    host: hostOf(doc.site.url) ?? 'the site',
    steps: visit.steps.filter((step) => step.state === 'done').map((step) => ({ n: step.n, title: step.title, saw: step.saw, shot: step.shot !== null, from: recording ? step.from : null, to: recording ? step.to : null })),
    notDone: visit.steps.filter((step) => step.state !== 'done').map((step) => step.title),
    recordingSeconds: recording?.seconds ?? null
  }
}

export function scriptInput(core: Core, reel: StoredReel): ScriptInput {
  const { doc } = reel
  const product = core.repos.product(reel.productId)
  const knowledge = loadKnowledge(core, reel.productId)
  return {
    brief: doc.brief.trim(),
    product: productBlock({ name: product.name, websiteUrl: product.websiteUrl, description: product.description }, knowledge.approved as Claim[]),
    prohibited: knowledge.prohibited,
    origin: originText(core, doc, reel.productId),
    shape: doc.shape ?? '9:16',
    language: doc.language,
    uiLanguage: core.settings.app().language,
    site: seenSite(doc)
  }
}

/** What of the site a scene shows now, for the AI that changes the script. */
function shownOfSite(scene: ReelScene, visual: ReelVisual | undefined): Partial<SceneDraft> {
  if (scene.kind === 'screenshot') return visual ? { step: visual.shotStep, move: visual.move, focus: visual.focus } : { step: null }
  if (scene.kind === 'recording') return visual ? { from: visual.from, to: visual.to } : { from: null, to: null }
  return {}
}

/** The scenes of the script as they are now. */
export const currentDrafts = (doc: ReelDoc): SceneDraft[] =>
  (doc.script?.scenes ?? []).map((scene) => ({ ...scene, ...shownOfSite(scene, doc.visuals.find((visual) => visual.sceneIds.includes(scene.id) && isSiteSource(visual.source))) }))
