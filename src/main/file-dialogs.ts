// How the system's file dialog opens for each thing a file is chosen for (the `FilePurpose` of a screen): its title, what it lists and whether it takes a folder
// or many files. Pure, so the choice is tested without a dialog; the dialog itself is in media-tools.ts.

import type { FilePurpose } from '../shared/types'

export type DialogProperty = 'openFile' | 'openDirectory' | 'multiSelections'

export interface DialogShape {
  title: string
  properties: DialogProperty[]
  /** Absent: every file can be chosen. */
  filters?: { name: string; extensions: string[] }[]
}

const PICTURES = { name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }
const VIDEOS = { name: 'Videos', extensions: ['mp4', 'm4v', 'mov', 'webm'] }
const RECORDINGS = { name: 'Recordings', extensions: ['mp3', 'm4a', 'wav', 'aac', 'aiff', 'aif', 'ogg', 'opus', 'weba'] }
const TEXTS = { name: 'Text files', extensions: ['txt', 'md', 'markdown', 'mdx', 'html', 'htm', 'json', 'csv'] }

export function dialogShape(purpose: FilePurpose): DialogShape {
  switch (purpose) {
    case 'source_document':
      return { title: 'Choose a file', properties: ['openFile'] }
    case 'source_image':
      return { title: 'Choose an image', properties: ['openFile'], filters: [PICTURES] }
    case 'source_folder':
      return { title: 'Choose the project folder', properties: ['openDirectory'] }
    case 'picture':
      return { title: 'Choose a picture', properties: ['openFile'], filters: [PICTURES] }
    case 'pictures':
      return { title: 'Choose pictures', properties: ['openFile', 'multiSelections'], filters: [PICTURES] }
    case 'attachments':
      // What a post carries: pictures and videos, many at once; one list shows both kinds.
      return { title: 'Choose pictures or videos', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Pictures and videos', extensions: [...PICTURES.extensions, ...VIDEOS.extensions] }, PICTURES, VIDEOS] }
    case 'video':
      // The one video of a quick post (a Reel, a Facebook video): only videos are listed.
      return { title: 'Choose a video', properties: ['openFile'], filters: [VIDEOS] }
    case 'material':
      // The material of a post: any mix of documents, pictures, videos and folders (one dialog takes files and folders together on a Mac).
      return { title: 'Choose files or a folder for the post', properties: ['openFile', 'openDirectory', 'multiSelections'] }
    case 'session_material':
      // The material of a session of the Studio: pictures, videos, recordings and text files, many at once; one list shows them all.
      return {
        title: 'Choose material for the session',
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Pictures, videos, recordings and text files', extensions: [...PICTURES.extensions, ...VIDEOS.extensions, ...RECORDINGS.extensions, ...TEXTS.extensions] }, PICTURES, VIDEOS, RECORDINGS, TEXTS]
      }
  }
}
