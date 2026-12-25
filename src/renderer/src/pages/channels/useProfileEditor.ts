import { useEffect, useState } from 'react'
import type { Profile } from '../../../../shared/types'
import { useFileDrop } from '../../FileLoader'
import { call, useAction } from '../../hooks'
import { draftChanged, draftOf, profileStage, settingsOfDraft, type Draft } from './profile-draft'

/**
 * One profile while the owner edits it: the draft, its pictures, and what can be done with it. Every action that reads the stored profile
 * saves the draft first, so the AI and the approval work with what the owner sees.
 */
export function useProfileEditor(profile: Profile) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(profile))
  const [editing, setEditing] = useState(false)

  // What the screen holds follows what is stored whenever that changes (a proposal, a save, a new picture); only a new stored version resets what the owner is typing.
  const version = `${profile.id}:${profile.updatedAt}`
  useEffect(() => {
    setDraft(draftOf(profile))
  }, [version])
  const picture = useStoredImage('profiles.picture', profile.id, profile.hasPicture, version)
  const cover = useStoredImage('profiles.cover', profile.id, profile.hasCover, version)

  const dirty = draftChanged(draft, draftOf(profile))
  const persist = async (): Promise<void> => {
    if (!dirty) return
    await call('profiles.save', { id: profile.id, ...settingsOfDraft(draft) })
  }
  const decisions = useProfileDecisions(profile.id, draft, persist, () => setEditing(false))
  const images = useImageActions(profile.id, draft, persist)

  const states = [...decisions.states, ...images.states]
  const busy = states.some((state) => state.busy)
  // A picture file dropped anywhere on the picture and its buttons is used at once, like the one chosen with the button.
  const pictureDrop = useFileDrop('picture', ([path]) => void images.useFile(path), busy)
  const coverDrop = useFileDrop('picture', ([path]) => void images.useCoverFile(path), busy)

  return {
    profile,
    draft,
    edit: (change: Partial<Draft>): void => setDraft({ ...draft, ...change }),
    setField: <K extends keyof Draft['fields']>(key: K, value: Draft['fields'][K]): void => setDraft((d) => ({ ...d, fields: { ...d.fields, [key]: value } })),
    togglePlatform: (key: string): void => setDraft((d) => ({ ...d, platforms: d.platforms.includes(key) ? d.platforms.filter((p) => p !== key) : [...d.platforms, key] })),
    startEditing: (): void => setEditing(true),
    cancel: (): void => {
      setDraft(draftOf(profile))
      setEditing(false)
    },
    dirty,
    roleIncomplete: draft.roleName.trim() === '' && draft.roleVoice.trim() !== '',
    stage: profileStage(profile, editing, dirty),
    decisions,
    images,
    picture,
    cover,
    pictureDrop,
    coverDrop,
    busy,
    error: states.find((state) => state.error !== null)?.error ?? null
  }
}
export type ProfileEditor = ReturnType<typeof useProfileEditor>

/** The picture or the cover that is stored for the profile, read again with each stored version; an answer for an earlier one is dropped. */
function useStoredImage(method: 'profiles.picture' | 'profiles.cover', profileId: string, exists: boolean, version: string): string | null {
  const [image, setImage] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    if (!exists) setImage(null)
    else void call(method, { id: profileId }).then((result) => current && setImage(result?.dataUrl ?? null))
    return () => {
      current = false
    }
  }, [profileId, exists, version])
  return image
}

/** The AI proposes, the owner saves and approves. */
function useProfileDecisions(id: string, draft: Draft, persist: () => Promise<void>, closeForm: () => void) {
  const [propose, proposing] = useAction(async () => {
    await persist()
    await call('profiles.propose', { id, purpose: draft.purpose.trim() || undefined })
    closeForm()
  })
  const [save, saving] = useAction(() => persist())
  const [approve, approving] = useAction(async () => {
    await persist()
    await call('profiles.approve', { id })
    closeForm()
  })
  return { propose, proposing, save, saving, approve, approving, states: [proposing, saving, approving] }
}

/** The picture and the page cover: made by the AI from the idea in the form, or a file of the owner. */
function useImageActions(id: string, draft: Draft, persist: () => Promise<void>) {
  const [makePicture, making] = useAction(async () => {
    await persist()
    await call('profiles.makePicture', { id })
  })
  const [useFile, usingFile] = useAction(async (path: string) => {
    await persist()
    await call('profiles.setPicture', { id, path: path.trim() })
  })
  const [makeCover, makingCover] = useAction(async () => {
    await persist()
    await call('profiles.makeCover', { id, idea: draft.fields.coverIdea?.trim() || undefined })
  })
  const [useCoverFile, usingCoverFile] = useAction(async (path: string) => {
    await persist()
    await call('profiles.setCover', { id, path: path.trim() })
  })
  return { makePicture, making, useFile, usingFile, makeCover, makingCover, useCoverFile, usingCoverFile, states: [making, usingFile, makingCover, usingCoverFile] }
}
