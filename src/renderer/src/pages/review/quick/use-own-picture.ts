import { useState } from 'react'
import { isVideoMime, type Attachment, type MediaItem } from '../../../../../shared/types'
import { call, useAction } from '../../../hooks'
import { imageFilesOf } from '../editor-marks'
import { toAttachment } from '../PostEditorParts'
import { addImageFiles, addVideoFiles, videoFilesOf } from '../useMedia'
import { afterAdding, videoDrop } from './own-files'

export interface PictureIntake {
  /** Puts a picture of the library (or one just made) in the post. */
  use: (item: MediaItem) => void
  pick: () => void
  paste: (images: File[]) => void
  drop: (files: FileList) => void
  /** What was said about the files, a line each. */
  notices: string[]
  clearNotices: () => void
  /** A file is on its way: the dialog is open, or a picture or a video is being added. */
  busy: boolean
  addingPicture: boolean
  addingVideo: boolean
  error: string | null
}

const notPictures = (count: number): string => `${count} file${count === 1 ? ' that is' : 's that are'} not a picture ${count === 1 ? 'was' : 'were'} left out.`

/** What is said once the pictures were added: why some were refused, that only the first is used, and how many files were no pictures. */
function toldOfPictures(refused: readonly string[], added: number, skipped: number): string[] {
  const told = [...refused]
  if (added > 1) told.push('A quick post has one picture: the first was used.')
  if (skipped > 0) told.push(notPictures(skipped))
  return told
}

/**
 * The files that are pasted or dropped: they are put in the library, and the first one is taken (`onTaken`). When none could be, what is left to
 * say goes to `onNotices`.
 */
function useFilesBrought({ productId, canPick, onTaken, onNotices }: { productId: string; canPick: boolean; onTaken: (item: MediaItem, told: string[]) => void; onNotices: (lines: string[]) => void }) {
  const [add, adding] = useAction(async (files: File[], origin: 'pasted' | 'dropped', skipped: number) => {
    const { items, refused } = await addImageFiles(productId, files, origin)
    const told = toldOfPictures(refused, items.length, skipped)
    if (items.length > 0) onTaken(items[0], told)
    else onNotices(told)
  })
  const [addVideo, addingVideo] = useAction(async (file: File, told: string[]) => {
    const { items, refused } = await addVideoFiles(productId, [file], canPick ? 'Choose a file…' : null)
    if (items.length > 0) onTaken(items[0], told)
    else onNotices(afterAdding(false, refused, told))
  })
  const drop = (files: FileList): void => {
    const images = imageFilesOf(files)
    if (images.length > 0) {
      void add(images, 'dropped', files.length - images.length)
      return
    }
    const { take, notices: told } = videoDrop(files.length, videoFilesOf(files))
    if (take !== null) void addVideo(take, told)
    else if (files.length > 0) onNotices(['Only PNG, JPEG, GIF and WebP pictures, or one video, can be added to a post.'])
  }
  return {
    paste: (images: File[]) => void add(images, 'pasted', 0),
    drop,
    addingPicture: adding.busy,
    addingVideo: addingVideo.busy,
    error: adding.error ?? addingVideo.error
  }
}

/**
 * The ways a file comes into "Own picture": the dialog, a paste, a drop. A video that comes in is handed on like a picture; the post then moves to
 * "Video". `canPick`: this window has a file dialog, which a refusal can point to.
 */
export function usePictureIntake({ productId, canPick, onChoose }: { productId: string; canPick: boolean; onChoose: (file: Attachment, told: string[]) => void }): PictureIntake {
  // Each line is said on its own, so each is read (and translated) whole.
  const [notices, setNotices] = useState<string[]>([])
  const use = (item: MediaItem, told: string[] = []): void => {
    onChoose(toAttachment(item), told)
    // A video moves the post to "Video", which says the lines; a picture stays here, and so do they.
    setNotices(isVideoMime(item.mime) ? [] : told)
  }
  const [pick, picking] = useAction(async () => {
    setNotices([])
    const items = await call('media.pick', { productId })
    if (items.length > 0) use(items[0], items.length > 1 ? ['A post has one picture or one video: the first of the files you chose is used.'] : [])
  })
  const brought = useFilesBrought({ productId, canPick, onTaken: use, onNotices: setNotices })
  return {
    use: (item) => use(item),
    pick: () => void pick(),
    paste: brought.paste,
    drop: brought.drop,
    notices,
    clearNotices: () => setNotices([]),
    busy: picking.busy || brought.addingPicture || brought.addingVideo,
    addingPicture: brought.addingPicture,
    addingVideo: brought.addingVideo,
    error: picking.error ?? brought.error
  }
}
