import type { Core } from './core'
import { register as registerApp } from './api/app'
import { register as registerPassports } from './passports'
import { register as registerChannels } from './channels'
import { register as registerAssist } from './assist'
import { register as registerPipeline } from './pipeline'
import { register as registerResearch } from './research'
import { register as registerAssistant } from './assistant'
import { register as registerOutreach } from './outreach'
import { register as registerMedia } from './media'
import { register as registerReel } from './reel'
import { register as registerFiles } from './files'
import { register as registerTranscription } from './transcribe'
import { register as registerCloud } from './cloud'

/** Every module attaches its API handlers and services to the core here. Order matters only for services lookups at call time. */
export function registerModules(core: Core): void {
  registerApp(core)
  registerFiles(core) // a place for files on a public address (DEC-081); before the channels: a connector's context asks for it
  registerPassports(core) // I-1: products, sources, analysis, claims, versions
  registerChannels(core) // I-3: accounts, channels, capability assessment
  registerAssist(core) // AI writes or improves one text field (assist.refine)
  registerMedia(core) // pictures of posts (DEC-030); before the pipeline: drafts read their pictures from it
  registerTranscription(core, core.speechModelFiles ? { files: core.speechModelFiles } : {}) // speech to text on the computer (DEC-103); before the pipeline: the Studio queues recordings with it
  registerPipeline(core) // I-4..I-8: monitoring, drafting, sending, scheduler, lifecycle, results
  registerReel(core) // AI videos: after the media library they are kept in and the Studio they grow from
  registerResearch(core)
  registerAssistant(core) // the marketing assistant: reads every module above, writes only its own conversation
  registerOutreach(core) // work with companies; before the cloud copy: an overdue cleanup deletes here before anything is saved there
  // The cloud copy (one active computer). Its save on quit is a shutdown hook registered here, before automation's (hooks run in reverse),
  // so it runs after automation stopped and before the database closes.
  registerCloud(core)
}
