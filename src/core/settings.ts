import type { AppSettings } from '../shared/types'
import { DEFAULT_LANGUAGE, languageFromSettings } from '../shared/language'
import { DEFAULT_SCHEDULE_GRACE_HOURS } from '../shared/schedule'
import { DEFAULT_THEME, appearanceOf } from '../shared/themes'
import { DEFAULT_WEB_PORT } from '../shared/web-port'
import { DEFAULT_POST_LOCATION } from '../shared/post-location'
import { parseJson, toJson, type Db } from './db/database'

export const DEFAULT_SETTINGS: AppSettings = {
  engineId: null,
  models: { claude: '', codex: '' },
  assistantModels: { claude: { chat: '', background: '' }, codex: { chat: '', background: '' } },
  notifications: true,
  webMode: { enabled: false, port: DEFAULT_WEB_PORT },
  publishWith: 'connector',
  scheduleGraceHours: DEFAULT_SCHEDULE_GRACE_HOURS,
  startAtLogin: false,
  keepAwake: true,
  theme: DEFAULT_THEME,
  animatedBackground: false,
  language: DEFAULT_LANGUAGE,
  audienceReads: true,
  postLocation: DEFAULT_POST_LOCATION,
  postPlaces: {}
}

/** The models of both engines for the assistant and the background work; what was never chosen is the default. */
function assistantModelsOf(stored: Partial<AppSettings['assistantModels']> | undefined): AppSettings['assistantModels'] {
  return {
    claude: { ...DEFAULT_SETTINGS.assistantModels.claude, ...(stored?.claude ?? {}) },
    codex: { ...DEFAULT_SETTINGS.assistantModels.codex, ...(stored?.codex ?? {}) }
  }
}

/** Key/value settings persisted in SQLite. Also used for small pieces of runtime state (e.g. pause flag). */
export class SettingsStore {
  constructor(private readonly db: Db) {}

  getRaw<T>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined
    return row ? parseJson<T>(row.value, fallback) : fallback
  }

  setRaw(key: string, value: unknown): void {
    this.db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, toJson(value))
  }

  app(): AppSettings {
    const stored = this.getRaw<Partial<AppSettings>>('app', {})
    return {
      ...DEFAULT_SETTINGS,
      ...stored,
      webMode: { ...DEFAULT_SETTINGS.webMode, ...(stored.webMode ?? {}) },
      models: { ...DEFAULT_SETTINGS.models, ...(stored.models ?? {}) },
      assistantModels: assistantModelsOf(stored.assistantModels),
      // An older database has neither, and a stored value that is not a known choice reads as the default, so a bad value can never blank the page.
      ...appearanceOf(stored),
      language: languageFromSettings(stored)
    }
  }

  updateApp(patch: Partial<AppSettings>): AppSettings {
    const merged: AppSettings = {
      ...this.app(),
      ...patch,
      webMode: { ...this.app().webMode, ...(patch.webMode ?? {}) },
      models: { ...this.app().models, ...(patch.models ?? {}) },
      assistantModels: { ...this.app().assistantModels, ...(patch.assistantModels ?? {}) }
    }
    // What is stored is always a theme the application has, a known language and a real on/off (the API refuses anything else before it gets here).
    const next: AppSettings = { ...merged, ...appearanceOf(merged), language: languageFromSettings(merged) }
    this.setRaw('app', next)
    return next
  }
}
