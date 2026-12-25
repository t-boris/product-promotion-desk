// What kind of mission a toolbox is for: the tools and the instructions the AI is given in it, and how a mission that looks saves what it saw.

import type { McpTool } from '../mcp/protocol'
import { ACCOUNT_CHECK_INSTRUCTIONS } from './account-check'
import { JOIN_INSTRUCTIONS } from './join'
import { NUMBERS_INSTRUCTIONS, PEOPLE_INSTRUCTIONS, RESEARCH_INSTRUCTIONS, WATCH_INSTRUCTIONS, numbersTools, peopleTools, researchTools, watchTools } from './toolbox-look-tools'
import { joinTools, postInstructions, postTools } from './toolbox-post-tools'
import { INSTRUCTIONS, TOOLS, checkTools, uploadTool } from './toolbox-tools'
import type { ToolboxDeps } from './toolbox-types'
import { VISIT_INSTRUCTIONS, VISIT_TOOLS } from './visit'
import type { WatchSetup } from './watch'

/** Throws when a toolbox is asked to be two missions at once: the tools of one are the barrier of the other. */
export function assertOneMode(deps: ToolboxDeps): void {
  if (deps.watch?.numbers && deps.watch.people) throw new Error('A look reads numbers or people, never both.')
  if ([deps.post, deps.join, deps.watch, deps.research, deps.check, deps.visit].filter((mode) => mode !== undefined).length > 1) throw new Error('A mission is a post, a join, a watch, a research, an account check or a visit, never more than one of them.')
}

/** The sign-up and profile missions' tools: an upload only when there are files, a lesson only when somebody keeps it. */
function signUpTools(deps: ToolboxDeps): McpTool[] {
  const names = Object.keys(deps.files ?? {})
  const withUpload = names.length > 0 ? [...TOOLS.slice(0, 4), uploadTool(names), ...TOOLS.slice(4)] : TOOLS
  return deps.remember ? withUpload : withUpload.filter((t) => t.name !== 'remember_lesson')
}

function toolsOfWatch(watch: WatchSetup): McpTool[] {
  if (watch.people) return peopleTools(watch)
  return watch.numbers ? numbersTools(watch) : watchTools(watch)
}

function instructionsOfWatch(watch: WatchSetup): string {
  if (watch.people) return PEOPLE_INSTRUCTIONS
  return watch.numbers ? NUMBERS_INSTRUCTIONS : WATCH_INSTRUCTIONS
}

export function missionTools(deps: ToolboxDeps): McpTool[] {
  if (deps.visit) return VISIT_TOOLS
  if (deps.check) return checkTools()
  if (deps.watch) return toolsOfWatch(deps.watch)
  if (deps.research) return researchTools(deps.research)
  if (deps.join) return joinTools(deps.join)
  if (deps.post) return postTools(deps.post.authority.content)
  return signUpTools(deps)
}

export function missionInstructions(deps: ToolboxDeps): string {
  if (deps.visit) return VISIT_INSTRUCTIONS
  if (deps.check) return ACCOUNT_CHECK_INSTRUCTIONS
  if (deps.watch) return instructionsOfWatch(deps.watch)
  if (deps.research) return RESEARCH_INSTRUCTIONS
  if (deps.join) return JOIN_INSTRUCTIONS
  if (deps.post) return postInstructions(deps.post.authority.content)
  return INSTRUCTIONS
}

/** Whether the mission has a smaller set of tools than the sign-up missions, and a call outside it is refused (a visit keeps its own). */
export const keepsToItsTools = (deps: ToolboxDeps): boolean => [deps.post, deps.join, deps.watch, deps.research, deps.check].some((mode) => mode !== undefined)

/** What the missions that only look have in common: the pages they start from and the pace they keep. */
export const lookingAt = (deps: ToolboxDeps): { places: string[]; minGapMs: number; now?: () => number } | undefined => deps.watch ?? deps.research

/** The tool a look saves with: posts, topics, people, or the numbers under the owner's own posts. */
export function recordTool(deps: ToolboxDeps): string {
  if (deps.research) return 'research_record'
  if (deps.watch?.people) return 'people_record'
  return deps.watch?.numbers ? 'numbers_record' : 'watch_record'
}
