import { useState } from 'react'
import type { Attachment, MediaItem } from '../../../../../shared/types'
import { call, useAction } from '../../../hooks'
import { toAttachment } from '../PostEditorParts'
import { addVideoFiles, videoFilesOf } from '../useMedia'
import { afterAdding, notAVideo, videoDrop } from './own-files'

export interface VideoIntake {
  /** Puts a video of the library in the post. */
  use: (item: MediaItem) => void
  pick: () => void
  drop: (files: FileList) => void
  /** What was said about the files, a line each. */
  notices: string[]
  clearNotices: () => void
  /** The dialog is open, or a video is being added. */
  busy: boolean
  adding: boolean
  error: string | null
}

/** The ways a video comes into the post: the dialog, a drop, the library. `canPick`: this window has a file dialog, which a refusal can point to. */
export function useVideoIntake({ productId, canPick, carried = [], onChoose }: { productId: string; canPick: boolean; carried?: readonly string[]; onChoose: (video: Attachment) => void }): VideoIntake {
  // Each line is said on its own, so each is read (and translated) whole.
  const [notices, setNotices] = useState<string[]>(() => [...carried])
  /** Uses a file as the video, and says the rest; a file that is not a video is refused in words, whichever way it came in. */
  const use = (item: MediaItem, told: string[] = []): void => {
    const refusal = notAVideo(item)
    if (refusal === null) onChoose(toAttachment(item))
    setNotices(refusal === null ? told : afterAdding(false, [refusal], told))
  }
  const [pick, picking] = useAction(async () => {
    setNotices([])
    const items = await call('media.pick', { productId, only: 'video' })
    // The dialog of videos takes one file.
    if (items.length > 0) use(items[0])
  })
  const [add, adding] = useAction(async (file: File, told: string[]) => {
    const { items, refused } = await addVideoFiles(productId, [file], canPick ? 'Choose a video…' : null)
    if (items.length > 0) use(items[0], told)
    else setNotices(afterAdding(false, refused, told))
  })
  const drop = (files: FileList): void => {
    const { take, notices: told } = videoDrop(files.length, videoFilesOf(files))
    setNotices(take === null ? told : [])
    if (take !== null) void add(take, told)
  }
  return {
    use: (item) => use(item),
    pick: () => void pick(),
    drop,
    notices,
    clearNotices: () => setNotices([]),
    busy: picking.busy || adding.busy,
    adding: adding.busy,
    error: picking.error ?? adding.error
  }
}
