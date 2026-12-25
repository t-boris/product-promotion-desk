import { useEffect, useState } from 'react'
import type { DraftInput } from '../../../../shared/api'
import type { PostType } from '../../../../shared/quick-post'
import { originIds, type MediaSuggestion } from '../../../../shared/studio'
import type { Id, IsoTime } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { plannedTimeNote } from '../posts/planned-note'
import { openReel } from '../studio/reel/start-reel'
import { dropPost, keepPost, newPostKey, type KeptPost } from './kept-post'
import { formAsSent, quickInput, quickReason, type QuickForm } from './quick/quick-form'
import { savePlan, saveReason, type SavePlan } from './quick/save-plan'
import { storeDrawn } from './quick/store-card'
import type { PublicationChannels } from './use-publication-channels'
import type { PublicationFields, PublicationStart } from './use-publication-fields'

/** The form left open while its video is made in the Studio. */
export interface LeftForm {
  /** Leaves for the Studio to make a video; the form is kept as it is. */
  createVideo: () => void
  error: string | null
  /** The post was given up: there is nothing to come back to. */
  drop: () => void
  /** The post was saved: nothing to come back to, and what is typed next is another post. */
  forget: () => void
}

/** Once the owner has left for a video, the form is kept under its key, and what is changed afterwards is kept too. `name`: what the video is called while the post has no words. */
export function useKeptForm(start: PublicationStart, fields: PublicationFields, { suggestion, name }: { suggestion: MediaSuggestion | null; name: string }): LeftForm {
  const { productId, channelId, plannedAt, origin, kept } = start
  const { form, quick, picked, lastKind, given } = fields
  const [keptKey, setKeptKey] = useState<string | null>(kept?.key ?? null)
  const asKept = (key: string): KeptPost => ({ key, productId, channelId, plannedAt, origin, form, quick, picked, lastKind, given, suggestion })
  useEffect(() => {
    if (keptKey) keepPost(asKept(keptKey))
  }, [keptKey, form, quick, picked, lastKind, given, suggestion])
  const [createVideo, creatingVideo] = useAction(async () => {
    const key = keptKey ?? newPostKey()
    keepPost(asKept(key))
    setKeptKey(key)
    await openReel(productId, { kind: 'post', originId: key, title: quick.caption.trim().split('\n')[0].slice(0, 80) || name })
  })
  const drop = (): void => dropPost(keptKey)
  return {
    createVideo: () => void createVideo(),
    error: creatingVideo.error,
    drop,
    forget: () => {
      setKeptKey(null)
      drop()
    }
  }
}

/** Saves the draft, or its version for each channel; the ids of what was made. */
async function createPosts(plan: SavePlan): Promise<Id[]> {
  if (plan.method === 'publications.create') return [(await call('publications.create', plan.args)).opportunity.id]
  return (await call('postGroups.create', plan.args)).versions.map((v) => v.card.opportunity.id)
}

/** A time chosen on the calendar goes on every version the channel can take; a refusal is reported, the draft stays. */
async function planAll(ids: readonly Id[], at: IsoTime): Promise<string[]> {
  const refused: string[] = []
  for (const id of ids) {
    try {
      await call('publications.schedule', { id, at })
    } catch (error) {
      refused.push(error instanceof Error ? error.message : String(error))
    }
  }
  return refused
}

interface SaveInput {
  start: PublicationStart
  fields: PublicationFields
  channels: PublicationChannels
  suggestion: MediaSuggestion | null
  left: LeftForm
  /** The post is saved and the form emptied: what the form itself does not hold is emptied too. */
  onSaved: () => void
  onCreated: (channelId: Id, note?: string) => void
}

/** "Save as draft": the post is made for the ticked channels, planned when it has a time, and the form is empty again. */
export function useSavePublication({ start, fields, channels, suggestion, left, onSaved, onCreated }: SaveInput) {
  const { productId, channelId, plannedAt, origin } = start
  const { intent } = channels
  const draftToSave = async (): Promise<DraftInput> => {
    if (fields.kind !== 'quick') return channels.input
    // A card, and every slide of a carousel, is drawn and stored when the post is saved, not before: nothing is stored for a post that is never saved.
    const sent = formAsSent(fields.quick, channels.reelShown)
    return quickInput(sent, await storeDrawn(productId, sent))
  }
  return useAction(async () => {
    const plan = savePlan(intent, productId, await draftToSave(), originIds(origin, suggestion))
    if (!plan) return
    const made = await createPosts(plan)
    const refused = plannedAt ? await planAll(made, plannedAt) : []
    left.forget()
    fields.clear()
    onSaved()
    onCreated(intent.kind === 'single' ? intent.channelId : channelId, plannedTimeNote(made.length, refused))
  })
}

const isEmpty = (input: DraftInput): boolean => !input.text && !input.title && !input.link && (input.attachments?.length ?? 0) === 0

/** Whether the post cannot be saved as it stands (`stopped`), and the one reason said beside the button. */
export function whyNotSaved(kind: PostType, quick: QuickForm, { input, intent }: PublicationChannels): { reason: string | null; stopped: boolean } {
  const noChannel = intent.kind === 'none'
  if (kind === 'quick') return { reason: saveReason(quick, intent), stopped: quickReason(quick) !== null || noChannel }
  if (isEmpty(input)) return { reason: 'Write a title, a text or a link first.', stopped: true }
  return { reason: noChannel ? intent.reason : null, stopped: noChannel }
}
