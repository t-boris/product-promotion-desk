// Pictures and videos: the library of a product, and what a post carries (DEC-030).

import type { Id, IsoTime } from './basics'

export interface Attachment {
  name: string
  path: string
  mime: string
  sha256: string
  /** The picture of the media library this file is (DEC-030). A picture placed inside a text is found by it: `![alt](media:<id>)`. */
  mediaId?: Id
}

/** A video is kept in the library and carried with a post like a picture, but is judged by its own rules (size, how many, which platforms take it). One answer to "is it a video". */
export const isVideoMime = (mime: string | null | undefined): boolean => typeof mime === 'string' && mime.startsWith('video/')
/** A recording kept for the Studio (its speech is transcribed). It is never a part of a post: posts carry pictures and videos only. */
export const isAudioMime = (mime: string | null | undefined): boolean => typeof mime === 'string' && mime.startsWith('audio/')

/** `card`: the template card of a quick post, drawn by the application (DEC-045). `frame`: a frame of a post's video the owner chose as its cover. */
export type MediaOrigin = 'picked' | 'pasted' | 'dropped' | 'generated' | 'card' | 'frame'

/** The shape of a picture the AI makes: a square one, a wide one (landscape) or a tall one (portrait). */
export type MediaShape = 'square' | 'wide' | 'tall'

/**
 * What a file is being chosen for (the system's file dialog opens differently for each): a document or an image or a project folder as a source of a product,
 * one picture, several pictures, the pictures and videos of a post, one video (the video of a quick post), or the material of a post. The dialog's title,
 * its filters and whether it picks a folder or many files follow from this, never from the screen.
 */
export type FilePurpose = 'source_document' | 'source_image' | 'source_folder' | 'picture' | 'pictures' | 'attachments' | 'video' | 'material' | 'session_material'

export const FILE_PURPOSES: readonly FilePurpose[] = ['source_document', 'source_image', 'source_folder', 'picture', 'pictures', 'attachments', 'video', 'material', 'session_material']

/** A picture of a product's library. The file lives in the application's data folder and never changes; a draft that uses it is bound to its bytes. */
export interface MediaItem {
  id: Id
  productId: Id
  name: string
  /** Absolute path inside the data folder. */
  path: string
  mime: string
  sha256: string
  bytes: number
  width: number | null
  height: number | null
  origin: MediaOrigin
  /** What it shows, in the owner's words: the description it was made from, or the alternative text of a picture the owner added. */
  description: string
  createdAt: IsoTime
}

/** A form a platform gives a video besides the usual video post. */
export type VideoAs = 'reel'

/**
 * The cover of a post's one video: the frame the owner chose, shown as a plain picture before the video plays. `atMs` is the moment of the frame in the
 * video; `picture` is that frame itself, kept in the library. A platform takes whichever it knows (a moment, or a picture), or neither.
 */
export interface VideoCover {
  atMs: number
  picture: Attachment
}
