// What the file loader decides without the screen: how a chosen path is shown, which paths of a drop are taken, and the words for each purpose.

import type { FilePurpose } from '../../shared/types'

/** A path in two parts for the screen: the name of the file or folder, and the folder it is in. */
export function fileParts(path: string): { name: string; folder: string } {
  const trimmed = path.replace(/[\\/]+$/, '')
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  if (cut < 0) return { name: trimmed, folder: '' }
  return { name: trimmed.slice(cut + 1) || trimmed, folder: trimmed.slice(0, cut) || trimmed.slice(0, cut + 1) }
}

const PICTURE_EXTENSION = /\.(png|jpe?g|gif|webp)$/i
const ATTACHMENT_EXTENSION = /\.(png|jpe?g|gif|webp|mp4|m4v|mov|webm)$/i
const VIDEO_EXTENSION = /\.(mp4|m4v|mov|webm)$/i

/** The purposes that take a picture only: a file of another kind is refused in words, not passed on. */
export function takesPicturesOnly(purpose: FilePurpose): boolean {
  return purpose === 'source_image' || purpose === 'picture' || purpose === 'pictures'
}

/** Whether the purpose is one thing (a file, a folder, a picture) or may be several files at once. */
export function takesMany(purpose: FilePurpose): boolean {
  return purpose === 'pictures' || purpose === 'attachments' || purpose === 'material' || purpose === 'session_material'
}

/**
 * The paths of what was dropped on the loader. A dropped file's path comes from the application's bridge (`pathOf`); a file it gives no path for (it was dragged
 * out of a browser, not from the file manager) is counted as skipped.
 */
export function pathsOfDrop(files: readonly File[], pathOf: ((file: File) => string) | undefined): { paths: string[]; skipped: number } {
  const paths: string[] = []
  let skipped = 0
  for (const file of files) {
    let path: string
    try {
      path = pathOf ? pathOf(file) : ''
    } catch {
      path = ''
    }
    if (path) paths.push(path)
    else skipped += 1
  }
  return { paths, skipped }
}

/**
 * What of the dropped paths the purpose takes: one thing unless the purpose takes many, and only pictures where it takes pictures. What is left out is said in one
 * sentence (never silently), so a dropped file that was not taken is not a mystery.
 */
export function acceptDrop(purpose: FilePurpose, paths: readonly string[], skipped = 0): { accepted: string[]; notice: string | null } {
  let accepted = [...paths]
  const notes: string[] = []
  if (skipped > 0) notes.push(skipped === 1 ? 'One item had no place on this computer and was left out.' : `${skipped} items had no place on this computer and were left out.`)
  if (takesPicturesOnly(purpose)) {
    const pictures = accepted.filter((path) => PICTURE_EXTENSION.test(path))
    if (pictures.length < accepted.length) notes.push('Only PNG, JPEG, GIF and WebP pictures can be chosen here.')
    accepted = pictures
  }
  if (purpose === 'attachments') {
    const taken = accepted.filter((path) => ATTACHMENT_EXTENSION.test(path))
    if (taken.length < accepted.length) notes.push('Only PNG, JPEG, GIF and WebP pictures and MP4, MOV, M4V and WebM videos can be chosen here.')
    accepted = taken
  }
  if (purpose === 'video') {
    const videos = accepted.filter((path) => VIDEO_EXTENSION.test(path))
    if (videos.length < accepted.length) notes.push('Only MP4, MOV, M4V and WebM videos can be chosen here.')
    accepted = videos
  }
  if (!takesMany(purpose) && accepted.length > 1) {
    notes.push('One was taken: the first.')
    accepted = accepted.slice(0, 1)
  }
  return { accepted, notice: notes.length > 0 ? notes.join(' ') : null }
}

export interface LoaderWords {
  /** The button that opens the system's dialog. */
  choose: string
  /** The same button once something is chosen. */
  change: string
  /** What the area says before anything is chosen. */
  drop: string
  /** What the typed path is called where there is no dialog. */
  typed: string
}

export function loaderWords(purpose: FilePurpose): LoaderWords {
  switch (purpose) {
    case 'source_document':
      return { choose: 'Choose file…', change: 'Change…', drop: 'Drop a file here, or', typed: 'Path of the file' }
    case 'source_image':
      return { choose: 'Choose image…', change: 'Change…', drop: 'Drop an image here, or', typed: 'Path of the image' }
    case 'source_folder':
      return { choose: 'Choose folder…', change: 'Change…', drop: 'Drop the project folder here, or', typed: 'Path of the folder' }
    case 'picture':
      return { choose: 'Choose picture…', change: 'Change…', drop: 'Drop a picture here, or', typed: 'Path of the picture' }
    case 'pictures':
      return { choose: 'Choose pictures…', change: 'Choose more…', drop: 'Drop pictures here, or', typed: 'Path of a picture' }
    case 'attachments':
      return { choose: 'Choose pictures or videos…', change: 'Choose more…', drop: 'Drop pictures or videos here, or', typed: 'Path of a picture or a video' }
    case 'video':
      return { choose: 'Choose a video…', change: 'Change…', drop: 'Drop a video here, or', typed: 'Path of the video' }
    case 'material':
      return { choose: 'Choose files or a folder…', change: 'Add more…', drop: 'Drop files or a folder here, or', typed: 'Path of a file or a folder' }
    case 'session_material':
      return { choose: 'Choose files…', change: 'Add more…', drop: 'Drop pictures, videos, recordings or text files here, or', typed: 'Path of a file' }
  }
}

/**
 * Why a dropped video was not added: it came with no place on this computer (dragged out of a browser, or the window is open in a browser), and a
 * video is copied from where it is, never read into the window. `choose` is the button of the screen that can add it, null where none is shown.
 */
export const noPathRefusal = (name: string, choose: string | null): string =>
  choose === null ? `${name}: drop it from the Finder into the application's window; a video cannot be added from here.` : `${name}: drop it from the Finder, or press “${choose}”; a video cannot be added from here.`
