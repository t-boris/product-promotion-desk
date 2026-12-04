import type { Core } from '../core'
import { StudioIdeas } from './ideas'
import { StudioSessions } from './sessions'

/**
 * Registers the Studio (DEC-103): the ideas a product keeps for its posts, and the sessions of the workbench in which one idea is developed into
 * angles. The AI proposes ideas, mixes, angles and crosses; the owner keeps, stars, rejects, edits, drops and chooses, and makes a post in the
 * existing post form. `core.services.studio` is what links a saved post to its idea, its session and its angle.
 */
export function registerStudio(core: Core): void {
  const ideas = new StudioIdeas(core)
  const sessions = new StudioSessions(core, ideas)
  core.services.studio = ideas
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
    'studio.angles.cross': (args) => sessions.cross(args)
  })
}
