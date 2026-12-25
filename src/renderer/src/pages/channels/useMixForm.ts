import { useRef, useState } from 'react'
import type { Channel, MixKind } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { applyProposal, formDirty, formFromCard, formSignature, formValid, settingsFromForm, withRow, type MixForm, type MixRow, type Proposal } from './mix-card'

/** The unsaved state of the form over the saved mix: the owner's edits, and the AI's proposal they started from. */
function useMixDraft(saved: MixForm | null) {
  const [draft, setDraft] = useState<MixForm | null>(null)
  const [proposal, setProposal] = useState<Proposal | null>(null)
  // The form starts again from the saved mix whenever that changes (saved here, or changed elsewhere), like the settings form does.
  const signature = saved ? formSignature(saved) : ''
  const [seen, setSeen] = useState(signature)
  if (seen !== signature) {
    setSeen(signature)
    setDraft(null)
    setProposal(null)
  }
  const form = draft ?? saved
  // The form as it is when the AI answers: the owner may keep editing while it works (it can take a minute or two).
  const latest = useRef({ draft, saved })
  latest.current = { draft, saved }

  /** The form goes back to what it was before the proposal, or to the saved mix (null). */
  function goBackTo(earlier: MixForm | null): void {
    setDraft(earlier)
    setProposal(null)
  }

  return { form, dirty: saved !== null && form !== null && formDirty(form, saved), proposal, latest, setDraft, setProposal, goBackTo }
}

/**
 * The form of the content mix. It starts from the saved mix (`mix.get`) and keeps the owner's edits and the AI's proposal as unsaved state,
 * until they are saved, discarded or undone.
 */
export function useMixForm(channel: Channel) {
  const card = useQuery('mix.get', { channelId: channel.id }, ['channels', 'opportunities', 'passport'])
  const saved: MixForm | null = card.data ? formFromCard(card.data) : null
  const { form, dirty, proposal, latest, setDraft, setProposal, goBackTo } = useMixDraft(saved)

  const [save, saving] = useAction(async (mix: NonNullable<ReturnType<typeof settingsFromForm>>) => {
    await call('channels.updateSettings', { channelId: channel.id, settings: { mix } })
    card.reload()
  })
  const [propose, proposing] = useAction(() => call('mix.propose', { channelId: channel.id }))

  async function askForProposal(): Promise<void> {
    const result = await propose()
    const { draft: current, saved: base } = latest.current
    if (!result || !base) return
    // The proposal replaces the form as it is now (nothing was saved or switched on), and "Undo" brings the owner's edits back.
    const applied = applyProposal(current ?? base, result)
    setDraft(applied)
    setProposal({ before: current, applied })
  }

  async function submit(): Promise<void> {
    if (!form) return
    const mix = settingsFromForm(form)
    if (mix) await save(mix)
  }

  function change(kind: MixKind, patch: Partial<Pick<MixRow, 'enabled' | 'days'>>): void {
    if (form) setDraft(withRow(form, kind, patch))
  }

  return {
    data: card.data,
    loadError: card.error,
    saved,
    form,
    dirty,
    valid: form !== null && formValid(form),
    proposal,
    change,
    askForProposal,
    proposing,
    submit,
    saving,
    goBackTo
  }
}
