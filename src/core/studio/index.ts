import type { Core } from '../core'
import { StudioIdeas } from './ideas'
import { StudioSeries } from './series'
import { StudioMaterials } from './session-material'
import { StudioSessions } from './sessions'
import { StudioTranslate } from './translate'

/**
 * Registers the Studio (DEC-103): the ideas a product keeps for its posts, and the sessions of the workbench in which one idea is developed into
 * angles. The AI proposes ideas, mixes, angles and crosses; the owner keeps, stars, rejects, edits, drops and chooses, and makes a post in the
 * existing post form. A session may be given material (pictures, videos, recordings, notes, documents) the AI grounds its angles in.
 * `core.services.studio` is what links a saved post to its idea, its session and its angle. A series lays several posts of a session on dates:
 * the AI writes each as a draft with a planned time, and every one waits for the owner's approval in Posts. What the AI says to the owner here is
 * in the application's language; "Translate" shows an idea, an angle or a reply in any other language without changing it.
 */
export function registerStudio(core: Core): void {
  const ideas = new StudioIdeas(core)
  const materials = new StudioMaterials(core)
  const sessions = new StudioSessions(core, ideas, materials)
  const series = new StudioSeries(core, sessions, materials)
  const translate = new StudioTranslate(core, ideas, sessions)
  core.services.studio = ideas
  core.services.studioMaterials = materials
  core.services.studioSeries = series
  core.router.register({
    'studio.ideas.page': (args) => ideas.page(args),
    'studio.ideas.get': (args) => ideas.get(args),
    'studio.ideas.sources': (args) => ideas.sources(args),
    'studio.ideas.add': (args) => ideas.add(args),
    'studio.ideas.update': (args) => ideas.update(args),
    'studio.ideas.remove': (args) => ideas.remove(args),
    'studio.ideas.suggest': (args) => ideas.suggest(args),
    'studio.ideas.mix': (args) => ideas.mix(args),
    'studio.sessions.open': (args) => sessions.open(args),
    'studio.sessions.get': (args) => sessions.get(args),
    'studio.sessions.list': (args) => sessions.list(args),
    'studio.sessions.say': (args) => sessions.say(args),
    'studio.sessions.choose': (args) => sessions.choose(args),
    'studio.angles.update': (args) => sessions.updateAngle(args),
    'studio.angles.cross': (args) => sessions.cross(args),
    'studio.materials.list': (args) => materials.list(args),
    'studio.materials.addFiles': (args) => materials.addFiles(args),
    'studio.materials.addPicture': (args) => materials.addPicture(args),
    'studio.materials.addNote': (args) => materials.addNote(args),
    'studio.materials.editNote': (args) => materials.editNote(args),
    'studio.materials.remove': (args) => materials.remove(args),
    'studio.materials.setFrames': (args) => materials.setFrames(args),
    'studio.materials.forPost': (args) => materials.forPost(args),
    'studio.series.options': (args) => series.options(args),
    'studio.series.list': (args) => series.list(args),
    'studio.series.make': (args) => series.make(args),
    'studio.series.stop': (args) => series.stop(args),
    'studio.translate': (args) => translate.translate(args)
  })
}
