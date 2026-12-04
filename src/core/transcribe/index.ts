// The transcription module (Studio, DEC-103): the API of `transcripts.*` and `core.services.transcription`.

import { join } from 'node:path'
import { SPEECH_LANGUAGES } from '../../shared/transcripts'
import type { Core } from '../core'
import { MODELS_FOLDER, MODEL_FILES, ModelFetcher, SPEECH_MODEL, VAD_MODEL, type ModelFile } from './models'
import { TranscriptionService } from './service'

export { TranscriptionService } from './service'

export interface TranscriptionSetup {
  /** The files of the model; a test points them at a server of its own. */
  files?: { speech: ModelFile; vad: ModelFile }
}

export function register(core: Core, setup: TranscriptionSetup = {}): void {
  const files = setup.files ?? { speech: SPEECH_MODEL, vad: VAD_MODEL }
  const fetcher = new ModelFetcher(join(core.dataDir, MODELS_FOLDER), setup.files ? [files.vad, files.speech] : MODEL_FILES, () => core.events.changed('transcripts'))
  const service = new TranscriptionService(core, { tools: core.transcriptionTools, fetcher, files })
  core.services.transcription = service
  core.router.register({
    'transcripts.state': () => service.state(),
    'transcripts.fetchModel': () => service.fetchModel(),
    'transcripts.cancelFetch': () => service.cancelFetch(),
    'transcripts.removeModel': () => service.removeModel(),
    'transcripts.languages': () => [...SPEECH_LANGUAGES],
    'transcripts.get': (args) => service.get(typeof args?.mediaId === 'string' ? args.mediaId : ''),
    'transcripts.start': (args) => service.request(args),
    'transcripts.cancel': (args) => service.cancel(args),
    'transcripts.edit': (args) => service.edit(args)
  })
  core.onShutdown(() => service.shutdown())
  // What an earlier run left unfinished waits again; off the start's path, a failure is only logged.
  void service.recover().catch((error) => core.log.warn('studio', `Looking at unfinished transcriptions failed: ${error instanceof Error ? error.message : String(error)}`))
}
