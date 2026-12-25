// What the settings form holds while the owner edits it: the draft, the choice of a custom interval, and what a press of Save or Discard does.

import { useState } from 'react'
import type { Channel } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { useOpenForm } from '../../ui'
import { CUSTOM_INTERVAL, isIntervalPreset } from './check-schedule'
import { fromDraft, toDraft, type SettingsDraft } from './form'

export type SetSetting = <K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) => void

export function useSettingsDraft(channel: Channel) {
  const initial = toDraft(channel.settings)
  const [draft, setDraft] = useState<SettingsDraft>(initial)
  const [formError, setFormError] = useState<string | null>(null)
  const [save, state] = useAction((settings: Partial<Channel['settings']>) => call('channels.updateSettings', { channelId: channel.id, settings }))
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  const saveVariant = useOpenForm(dirty)
  const set: SetSetting = (key, value) => setDraft((d) => ({ ...d, [key]: value }))
  // "Custom…" is the owner's choice and stays while they type, even when the minutes typed equal a preset. A stored value that is no preset starts as Custom.
  const [customInterval, setCustomInterval] = useState(!isIntervalPreset(initial.checkIntervalMin))

  function pickInterval(value: string): void {
    setCustomInterval(value === CUSTOM_INTERVAL)
    if (value !== CUSTOM_INTERVAL) set('checkIntervalMin', value)
  }

  function discard(): void {
    setDraft(initial)
    setCustomInterval(!isIntervalPreset(initial.checkIntervalMin))
  }

  async function submit(): Promise<void> {
    const parsed = fromDraft(draft)
    if (!parsed.ok) {
      setFormError(parsed.error)
      return
    }
    setFormError(null)
    await save(parsed.settings)
  }

  return { initial, draft, set, customInterval, pickInterval, dirty, saveVariant, saving: state.busy, error: formError ?? state.error, submit, discard }
}
