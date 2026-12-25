// The services an AI video is made with (REQ-020): which one the owner chose for the video and, apart from it, for the voice, and the key of each in the
// protected storage. A key is never shown, logged or put into a message; what is kept beside it is only whether it worked the last time.

import { ApiError } from '../../shared/api'
import type { ReelKeyState, ReelServiceRole, ReelServicesView, ReelServiceView } from '../../shared/reel'
import type { Core } from '../core'
import { reelServiceKey } from '../vault'
import { GoogleMedia, ServiceError, VOICES, VOICE_LANGUAGES } from './google'

export const GOOGLE = 'google-gemini'
const LABEL: Record<ReelServiceRole, string> = { video: 'Google Gemini Omni', voice: 'Google Gemini Speech' }
const KEY_URL = 'https://aistudio.google.com/api-keys'
const SETTING = 'reel.services'

interface Kept {
  chosen: Partial<Record<ReelServiceRole, string>>
  checked: Partial<Record<ReelServiceRole, { state: 'works' | 'refused'; problem: string | null }>>
}

const isRole = (value: unknown): value is ReelServiceRole => value === 'video' || value === 'voice'

export class ReelServices {
  readonly google: GoogleMedia

  constructor(private readonly core: Core) {
    this.google = new GoogleMedia(core.http, core.sleep)
  }

  private kept(): Kept {
    const kept = this.core.settings.getRaw<Partial<Kept>>(SETTING, {})
    return { chosen: kept.chosen ?? {}, checked: kept.checked ?? {} }
  }

  private keep(change: (kept: Kept) => void): void {
    const kept = this.kept()
    change(kept)
    this.core.settings.setRaw(SETTING, kept)
    this.core.events.changed('reels')
  }

  private valid(args: { role: ReelServiceRole; serviceId: string }): ReelServiceRole {
    if (!isRole(args?.role) || args.serviceId !== GOOGLE) throw new ApiError('invalid_input', 'That service is not offered.')
    return args.role
  }

  private state(role: ReelServiceRole): { key: ReelKeyState; problem: string | null } {
    if (!this.core.secrets.has(reelServiceKey(role, GOOGLE))) return { key: 'none', problem: null }
    const checked = this.kept().checked[role]
    return checked ? { key: checked.state, problem: checked.problem } : { key: 'saved', problem: null }
  }

  private one(role: ReelServiceRole): ReelServiceView {
    return { id: GOOGLE, role, label: LABEL[role], chosen: this.kept().chosen[role] === GOOGLE, ...this.state(role), keyUrl: KEY_URL, languages: role === 'voice' ? VOICE_LANGUAGES : [], voices: role === 'voice' ? VOICES : [] }
  }

  view(): ReelServicesView {
    return { video: [this.one('video')], voice: [this.one('voice')] }
  }

  /** What is missing before a service can be used; null when nothing is. A key that was never checked counts: the service itself will say. */
  missing(role: ReelServiceRole): 'service' | 'key' | null {
    const service = this.one(role)
    if (!service.chosen) return 'service'
    return service.key === 'none' || service.key === 'refused' ? 'key' : null
  }

  label(role: ReelServiceRole): string {
    return LABEL[role]
  }

  choose(args: { role: ReelServiceRole; serviceId: string }): ReelServicesView {
    const role = this.valid(args)
    this.keep((kept) => {
      kept.chosen[role] = GOOGLE
    })
    return this.view()
  }

  async setKey(args: { role: ReelServiceRole; serviceId: string; key: string }): Promise<ReelServicesView> {
    const role = this.valid(args)
    const key = typeof args.key === 'string' ? args.key.trim() : ''
    if (!/^[\w.-]{20,200}$/.test(key)) throw new ApiError('invalid_input', 'This does not look like a Google key. Copy it whole from Google AI Studio.')
    if (!(await this.core.secrets.available())) throw new ApiError('no_vault', 'The protected storage of this Mac cannot be used now, so the key was not kept.')
    await this.checkNew(role, key)
    await this.core.secrets.set(reelServiceKey(role, GOOGLE), key)
    this.keep((kept) => {
      kept.chosen[role] = GOOGLE
      kept.checked[role] = { state: 'works', problem: null }
    })
    return this.view()
  }

  /** Asks Google about a key before it is kept. A key that only ran out of its limit or its money is a good key. */
  private async checkNew(role: ReelServiceRole, key: string): Promise<void> {
    try {
      await this.google.check(key, role)
    } catch (error) {
      if (!(error instanceof ServiceError)) throw error
      if (error.kind === 'key') throw new ApiError('key_refused', `${error.message} The key was not kept.`)
      if (error.kind !== 'limit' && error.kind !== 'money') throw new ApiError('key_unchecked', `The key could not be checked and was not kept. ${error.message}`)
    }
  }

  removeKey(args: { role: ReelServiceRole; serviceId: string }): ReelServicesView {
    const role = this.valid(args)
    this.core.secrets.delete(reelServiceKey(role, GOOGLE))
    this.keep((kept) => {
      delete kept.checked[role]
    })
    return this.view()
  }

  async check(args: { role: ReelServiceRole; serviceId: string }): Promise<ReelServicesView> {
    const role = this.valid(args)
    const key = await this.key(role)
    try {
      await this.google.check(key, role)
      this.noted(role, null)
    } catch (error) {
      if (!(error instanceof ServiceError)) throw error
      if (error.kind !== 'key') throw new ApiError('key_unchecked', error.message)
      this.noted(role, error)
    }
    return this.view()
  }

  /** What a use of the key showed: a key the service refuses is marked, so nothing starts with it again. */
  noted(role: ReelServiceRole, error: ServiceError | null): void {
    if (error && error.kind !== 'key') return
    this.keep((kept) => {
      kept.checked[role] = error ? { state: 'refused', problem: error.message } : { state: 'works', problem: null }
    })
  }

  /** The key itself, for a call about to be made. */
  async key(role: ReelServiceRole): Promise<string> {
    const key = await this.core.secrets.get(reelServiceKey(role, GOOGLE))
    if (!key) throw new ApiError('no_key', `The key of ${LABEL[role]} is missing. Add it in Settings.`)
    return key
  }
}
