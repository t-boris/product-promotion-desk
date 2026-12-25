import { useState } from 'react'
import type { PostOrigin } from '../../../../shared/studio'
import type { Attachment, Id, IsoTime } from '../../../../shared/types'
import type { KeptPost } from '../review/kept-post'

/** What the owner is writing now: the channel the form starts on and, from a day of the calendar, the time it is planned for. */
export interface Writing {
  channelId: Id
  plannedAt: IsoTime | null
  /** What the post is made from in the Studio ("Make a post" on an idea, "Make the post" in the workbench), or absent. */
  origin?: PostOrigin
  /** The form as it was left for the Studio, where its video was made, and the finished video to put into it. */
  kept?: KeptPost
  video?: Attachment
}

export interface WritingState {
  /** The new post that is open, or null. */
  writing: Writing | null
  /** What could not be done when the last post was saved. */
  note: string | null
  setNote: (note: string | null) => void
  /** The finished video was put into a post that was already being written. */
  videoPut: boolean
  setVideoPut: (put: boolean) => void
  /** Opens the new-post form; the note about the post before it goes. */
  open: (next: Writing) => void
  close: () => void
}

export function useWriting(): WritingState {
  const [writing, setWriting] = useState<Writing | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [videoPut, setVideoPut] = useState(false)
  const open = (next: Writing): void => {
    setNote(null)
    setWriting(next)
  }
  const close = (): void => {
    setVideoPut(false)
    setWriting(null)
  }
  return { writing, note, setNote, videoPut, setVideoPut, open, close }
}
