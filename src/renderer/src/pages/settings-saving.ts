import type { ApiArgs } from '../../../shared/api'
import type { AppSettings } from '../../../shared/types'
import { call, useAction } from '../hooks'

/** The settings as the screen has them, and the one action the cards of the screen save a change with: while it runs, their switches wait. */
export interface SettingsSaving {
  /** Undefined until the settings are read. */
  current: AppSettings | undefined
  update: (patch: ApiArgs<'app.settings.update'>) => Promise<AppSettings | undefined>
  updating: { busy: boolean; error: string | null }
  /** Nothing can be changed now: the settings are not read yet, or a change is being saved. */
  waiting: boolean
}

export function useSettingsSaving(current: AppSettings | undefined): SettingsSaving {
  const [update, updating] = useAction((patch: ApiArgs<'app.settings.update'>) => call('app.settings.update', patch))
  return { current, update, updating, waiting: !current || updating.busy }
}
