import { ApiError } from '../../shared/api'
import { AiError, type AiEngine } from '../ports'
import { APP_NAME } from '../../shared/app-name'
import type { AppSettings, EngineId } from '../../shared/types'
import { parseModelName } from '../../shared/engine-model'
import { isUiLanguage } from '../../shared/language'
import { MAX_SCHEDULE_GRACE_HOURS, MIN_SCHEDULE_GRACE_HOURS, isScheduleGraceHours } from '../../shared/schedule'
import { isThemeChoice } from '../../shared/themes'
import { parseWebPort } from '../../shared/web-port'
import { MAX_LOCATION_LENGTH, cleanLocation } from '../../shared/post-location'
import type { Core } from '../core'
import { PostPlaces } from '../pipeline/post-places'

const isSwitch = (value: unknown): boolean => typeof value === 'boolean'

/** What a setting may be, checked in this order; the first one that is not allowed refuses the whole request. */
const SETTING_RULES: { key: keyof AppSettings; allows: (value: unknown) => boolean; refusal: string }[] = [
  // Who publishes is a choice of two: anything else is refused, never stored, so an unknown value can never read as "the AI browser".
  { key: 'publishWith', allows: (value) => value === 'connector' || value === 'ai_browser', refusal: 'Publishing is done either by the connector or by the AI browser.' },
  { key: 'scheduleGraceHours', allows: isScheduleGraceHours, refusal: `A scheduled item may be late by ${MIN_SCHEDULE_GRACE_HOURS} to ${MAX_SCHEDULE_GRACE_HOURS} whole hours.` },
  { key: 'startAtLogin', allows: isSwitch, refusal: 'This setting is either on or off.' },
  { key: 'keepAwake', allows: isSwitch, refusal: 'This setting is either on or off.' },
  { key: 'audienceReads', allows: isSwitch, refusal: 'This setting is either on or off.' },
  // The look is one of the themes the application has, and the animated background a plain on/off: anything else is refused and never stored (visual-system.md §33).
  { key: 'theme', allows: isThemeChoice, refusal: 'Choose "Follow macOS" or one of the themes the application has.' },
  { key: 'animatedBackground', allows: isSwitch, refusal: 'The animated background is either on or off.' },
  { key: 'language', allows: isUiLanguage, refusal: 'Choose English or Russian for the interface language.' },
  // The Facebook places known for the names are the place finder's to keep: no patch writes them.
  { key: 'postPlaces', allows: () => false, refusal: 'The Facebook places are found by the application, or given in the "Location of posts" card.' }
]

/** The place of posts is one the owner wrote, never nothing (DEC-005): the most general level always names a place, so every post has one to try. */
function checkedPostLocation(value: unknown): string {
  const place = cleanLocation(value)
  if (!place) throw new ApiError('invalid_input', 'Write the place posts are published with, like "Miami, Florida".')
  if (place.length > MAX_LOCATION_LENGTH) throw new ApiError('invalid_input', `A place is at most ${MAX_LOCATION_LENGTH} characters.`)
  return place
}

/** A web port the server cannot listen on is refused, so no screen, link or script can store one (BUG-044). Nothing of the request is stored then. */
function checkedPatch(patch: Partial<AppSettings>): Partial<AppSettings> {
  for (const { key, allows, refusal } of SETTING_RULES) {
    if (patch[key] !== undefined && !allows(patch[key])) throw new ApiError('invalid_input', refusal)
  }
  if (patch.postLocation !== undefined) patch = { ...patch, postLocation: checkedPostLocation(patch.postLocation) }
  // A model is kept only when it is one the engine offers: it goes through `engines.setModel`, never through the settings as a whole.
  if (patch.models !== undefined || patch.assistantModels !== undefined) throw new ApiError('invalid_input', 'Choose the model in the engine\'s own card, from the list the engine offers.')
  if (patch.webMode?.port === undefined) return patch
  const port = parseWebPort(String(patch.webMode.port))
  if (!port.ok) throw new ApiError('invalid_input', port.message)
  return { ...patch, webMode: { ...patch.webMode, port: port.port } }
}

function knownEngine(core: Core, id: EngineId): AiEngine {
  const engine = core.engines.get(id)
  if (!engine) throw new ApiError('not_found', `Unknown AI engine: ${id}`)
  return engine
}

/**
 * The engine and the model name as given, checked: only a model the engine itself offers, which the owner picks from its list, is ever handed
 * to the engine's command line. Empty means "no model of its own".
 */
async function offeredModel(core: Core, id: EngineId, model: string): Promise<{ engine: AiEngine; name: string }> {
  const engine = knownEngine(core, id)
  const name = parseModelName(model)
  if (name === null) throw new ApiError('invalid_input', 'That is not the name of a model.')
  if (name !== '') {
    const offered = await core.router.call('engines.models', { id })
    if (!offered.some((m) => m.id === name)) throw new ApiError('invalid_model', `${engine.label} does not offer the model "${name}". Choose one from its list.`)
  }
  return { engine, name }
}

/** Application-level handlers: info, settings, places, AI engines, logs (I-2). */
export function register(core: Core): void {
  core.router.register({
    'app.info': () => ({
      name: APP_NAME,
      version: core.appVersion,
      platform: process.platform,
      dataDir: core.dataDir,
      webMode: core.webMode
    }),
    'app.settings.get': () => core.settings.app(),
    'app.settings.update': (patch) => {
      const next = core.settings.updateApp(checkedPatch(patch))
      core.events.changed('settings')
      return next
    },
    'logs.list': ({ limit, level }) => core.log.list(limit ?? 200, level)
  })
  registerPlaces(core)
  registerEngines(core)
}

function registerPlaces(core: Core): void {
  core.router.register({
    'places.list': () => new PostPlaces(core).list(),
    'places.find': async (args) => {
      const name = cleanLocation(args?.name)
      if (!name || name.length > MAX_LOCATION_LENGTH) throw new ApiError('invalid_input', 'Name the place to look for.')
      return new PostPlaces(core).find(name)
    },
    'places.setLink': (args) => {
      const name = cleanLocation(args?.name)
      if (!name || name.length > MAX_LOCATION_LENGTH) throw new ApiError('invalid_input', 'Name the place first.')
      if (typeof args.link !== 'string' || args.link.length > 500) throw new ApiError('invalid_input', 'Paste the address of the place\'s Facebook page.')
      return new PostPlaces(core).setLink(name, args.link)
    }
  })
}

function registerEngines(core: Core): void {
  core.router.register({
    'engines.list': () => core.engines.checkAll(),
    'engines.check': async ({ id }) => knownEngine(core, id).check(),
    'engines.select': async ({ id }) => {
      const engine = knownEngine(core, id)
      const status = await engine.check()
      if (!status.installed) throw new ApiError('engine_unavailable', status.detail)
      const next = core.settings.updateApp({ engineId: id })
      core.log.info('engines', `AI engine selected: ${engine.label}`)
      core.events.changed('settings')
      return next
    },
    'engines.models': async ({ id }) => {
      knownEngine(core, id)
      try {
        return await core.engines.models(id)
      } catch (error) {
        throw new ApiError(error instanceof AiError && error.kind === 'unavailable' ? 'engine_unavailable' : 'failed', error instanceof Error ? error.message : String(error))
      }
    },
    'engines.setModel': async ({ id, model }) => {
      const { engine, name } = await offeredModel(core, id, model)
      const models = { ...core.settings.app().models, [id]: name }
      const next = core.settings.updateApp({ models })
      core.log.info('engines', name ? `${engine.label} will use the model ${name}` : `${engine.label} will use its own default model`)
      core.events.changed('settings')
      return next
    },
    'engines.setAssistantModel': async ({ id, use, model }) => {
      if (use !== 'chat' && use !== 'background') throw new ApiError('invalid_input', 'Choose what the model is for.')
      const { engine, name } = await offeredModel(core, id, model)
      const models = core.settings.app().assistantModels
      const ofEngine = { ...models[id], [use]: name }
      const assistantModels = { ...models, [id]: ofEngine }
      const next = core.settings.updateApp({ assistantModels })
      core.log.info('engines', `${engine.label}: the model of ${use === 'chat' ? 'the assistant\'s conversation' : 'the background work'} is ${name || 'the general one'}`)
      core.events.changed('settings')
      return next
    }
  })
}
