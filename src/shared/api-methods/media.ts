import type { MediaTranscript, SpeechLanguage, TranscriptionState } from '../transcripts'
import type { FilePurpose, Id, MediaItem, MediaOrigin, MediaShape } from '../types'

/** Pictures, videos and recordings: the library of a product, files the owner chooses, transcripts. */
export interface MediaMethods {
  // pictures (DEC-030): the library of a product, ingestion (a dialog, a paste, a drop) and the AI's image tool
  /**
   * What can be done here: the system dialog and the file manager (not in the loopback web mode) and, when `checkEngine` is set, whether an
   * engine with an image tool is installed and ready (and why not). Checking an engine starts a process, so only a screen that is about to
   * make a picture asks for it.
   */
  'media.status': [{ checkEngine?: boolean }, { canPick: boolean; canReveal: boolean; canMake: boolean | null; makeReason: string | null }]
  /** Opens the system's file dialog (main process) and adds what the owner chose; an empty list when the dialog was closed. */
  'media.pick': [{ productId: Id; only?: 'video' }, MediaItem[]]
  /**
   * Opens the system's file dialog for `purpose` and returns the absolute paths the owner chose (one, unless the purpose takes many); an empty list when the
   * dialog was closed. The path is only handed to the screen that asked: nothing is read or copied here.
   */
  'files.choose': [{ purpose: FilePurpose }, string[]]
  /** Adds a picture from bytes: pasted from the clipboard or dropped on the editor. The file is checked like any attachment. */
  'media.add': [{ productId: Id; name: string; base64: string; origin: Exclude<MediaOrigin, 'generated'>; description?: string }, MediaItem]
  /** Adds a picture or a video from a file on this computer (a file dropped on the editor, which is not read into the screen): copied into the library, the original is not touched. */
  'media.addPath': [{ productId: Id; path: string; origin: 'picked' | 'dropped' }, MediaItem]
  'media.list': [{ productId: Id }, MediaItem[]]
  /** One item of the library by its id (its type, size in bytes and pixels), or null when there is none: a screen that shows an attachment learns its shape. */
  'media.item': [{ id: Id }, MediaItem | null]
  /** A small copy for the screen as a data address (the CSP allows nothing else), or null when the file is gone or, for a video, the system has no frame of it. */
  'media.thumb': [{ id: Id; side?: number }, { dataUrl: string } | null]
  /** A piece (at most 4 MiB, from `offset`) of a video of the library, so the screen can play it: the screen builds the video from the pieces. Refused for a picture. */
  'media.read': [{ id: Id; offset: number; length?: number }, { base64: string; total: number }]
  'media.describe': [{ id: Id; description: string }, MediaItem]
  /** Takes a picture out of the library; refused while a draft uses it. */
  'media.remove': [{ id: Id }, void]
  /** The AI makes a picture from the description the owner wrote or edited (Codex's image tool); the result is a new item of the library. */
  'media.make': [{ productId: Id; description: string; shape: MediaShape }, MediaItem]
  /** Shows the picture's file in the system's file manager (for a post the owner publishes by hand). */
  'media.reveal': [{ id: Id }, void]
  /** Saves the stored file of a picture of the library through the system's Save dialog; null when the dialog was closed. */
  'media.save': [{ id: Id }, { path: string } | null]
  /** Whether this computer can turn speech into text, and where the speech model stands (missing, downloading, ready). */
  'transcripts.state': [void, TranscriptionState]
  /** Starts the download of the speech model (resumed where it stopped) and answers at once: the progress is in `transcripts.state`. */
  'transcripts.fetchModel': [void, TranscriptionState]
  'transcripts.cancelFetch': [void, TranscriptionState]
  /** Removes the speech model from the disk; the transcripts already made stay. */
  'transcripts.removeModel': [void, TranscriptionState]
  /** The languages the speech model knows: English, Russian and Spanish first. */
  'transcripts.languages': [void, SpeechLanguage[]]
  /** The transcript of a recording of the library, or null when none was asked for. */
  'transcripts.get': [{ mediaId: Id }, MediaTranscript | null]
  /** Queues a recording (an audio file, or a video for its sound). `again` replaces a transcript that exists, in the language chosen (`auto` detects it). */
  'transcripts.start': [{ mediaId: Id; language?: string; again?: boolean }, MediaTranscript]
  'transcripts.cancel': [{ mediaId: Id }, MediaTranscript]
  /** The owner's correction of a finished transcript's text: it is what the AI is given. */
  'transcripts.edit': [{ mediaId: Id; text: string }, MediaTranscript]
  /** Saves a picture drawn on the screen (a page capture, the card of a quick post) from its bytes; refused when they are not a picture. Null when the dialog was closed. */
  'pictures.saveDataUrl': [{ dataUrl: string; name: string }, { path: string } | null]
  /** Shows a picture that was saved just now in the file manager (any other path is refused). */
  'pictures.revealSaved': [{ path: string }, void]
}
