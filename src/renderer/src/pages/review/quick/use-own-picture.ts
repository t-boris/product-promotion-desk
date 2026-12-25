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
  const [add, adding] = useAction(async (files: File[], origin: 'pasted' | 'dropped', skipped: number) => {
    const { items, refused } = await addImageFiles(productId, files, origin)
    const told = [...refused]
    if (items.length > 1) told.push('A quick post has one picture: the first was used.')
    if (skipped > 0) told.push(notPictures(skipped))
    if (items.length > 0) use(items[0], told)
    else setNotices(told)
  })
  const [addVideo, addingVideo] = useAction(async (file: File, told: string[]) => {
    const { items, refused } = await addVideoFiles(productId, [file], canPick ? 'Choose a file…' : null)
    if (items.length > 0) use(items[0], told)
    else setNotices(afterAdding(false, refused, told))
  })
  const drop = (files: FileList): void => {
    const images = imageFilesOf(files)
    if (images.length > 0) {
      void add(images, 'dropped', files.length - images.length)
      return
    }
    const { take, notices: told } = videoDrop(files.length, videoFilesOf(files))
    if (take !== null) void addVideo(take, told)
    else if (files.length > 0) setNotices(['Only PNG, JPEG, GIF and WebP pictures, or one video, can be added to a post.'])
  }
  return {
    use: (item) => use(item),
    pick: () => void pick(),
    paste: (images) => void add(images, 'pasted', 0),
    drop,
    notices,
    clearNotices: () => setNotices([]),
    busy: picking.busy || adding.busy || addingVideo.busy,
    addingPicture: adding.busy,
    addingVideo: addingVideo.busy,
    error: picking.error ?? adding.error ?? addingVideo.error
  }
}
