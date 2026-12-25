// What the Material panel of the workbench decides without the screen: the words of each item's state, what the AI is given of it, how the speech
// model is offered, and the moments at which frames of a video are taken.

import { FRAMES_PER_VIDEO, type MaterialForPost, type MaterialGiven, type StudioMaterial } from '../../../../shared/studio'
import { clockOf, speechLanguageName, type MediaTranscript, type TranscriptState, type TranscriptionState } from '../../../../shared/transcripts'

export const KIND_LABEL: Record<StudioMaterial['kind'], string> = { picture: 'Picture', video: 'Video', audio: 'Recording', note: 'Note', document: 'Document' }

/** A size in megabytes as the download button says it: whole megabytes, never rounded up (574 MB of 574.9). */
export const megabytes = (bytes: number): number => Math.floor(bytes / 1_000_000)

export function sizeText(bytes: number): string {
  if (bytes >= 1_000_000) return `${Math.round(bytes / 100_000) / 10} MB`
  return `${Math.max(1, Math.round(bytes / 1000))} KB`
}

/** The line under an item's name, in parts: its kind (a word of the application), then its size and, once its sound was read, its length (data). */
export function aboutLine(item: StudioMaterial): { text: string; data: boolean }[] {
  const parts: { text: string; data: boolean }[] = [{ text: KIND_LABEL[item.kind], data: false }]
  if (item.media) parts.push({ text: sizeText(item.media.bytes), data: true })
  if (item.transcript?.durationMs) parts.push({ text: clockOf(item.transcript.durationMs), data: true })
  if (item.kind === 'note' || item.kind === 'document') parts.push({ text: `${item.text.length} characters`, data: false })
  return parts
}

/** What the AI is given of an item that does not fit whole; null when it gets all of it. */
export function givenLine(given: MaterialGiven | null): string | null {
  if (!given) return null
  if (given.chars === 0) return 'The AI is not given this text: the material before it fills what one answer can read.'
  if (given.untilMs !== null) {
    const minutes = Math.max(1, Math.round(given.untilMs / 60_000))
    return minutes === 1 ? 'The AI is given the first minute.' : `The AI is given the first ${minutes} minutes.`
  }
  return `The AI is given the first ${given.chars} of ${given.ofChars} characters.`
}

export const NOT_TRANSCRIBED = 'The speech is not transcribed yet.'
export const NO_SPEECH = 'No speech was found in it.'

/** Said while nothing was transcribed: why it cannot be on this computer, when that is known. */
const notTranscribed = (speech: TranscriptionState | null): string => (speech && !speech.available ? (speech.reason ?? NOT_TRANSCRIBED) : NOT_TRANSCRIBED)

/** What each state of a transcript says about itself; a finished one is shown whole and needs no line. */
const STATE_LINE: Record<TranscriptState, (transcript: MediaTranscript, speech: TranscriptionState | null) => string | null> = {
  waiting: (_, speech) => (speech && speech.model.at !== 'ready' ? NOT_TRANSCRIBED : 'Waiting to be transcribed…'),
  running: (transcript) => `Transcribing on this computer: ${transcript.progress}%`,
  no_speech: (transcript) => transcript.error ?? NO_SPEECH,
  failed: (transcript) => transcript.error ?? 'The speech could not be transcribed.',
  cancelled: () => 'The transcription was stopped.',
  done: () => null
}

/**
 * Where the speech of a video or a recording stands, in one line. `speech` is the state of transcription on this computer (null while it is not
 * known). Null for an item that has no speech to say anything about.
 */
export function speechLine(item: StudioMaterial, speech: TranscriptionState | null): string | null {
  if (item.kind !== 'video' && item.kind !== 'audio') return null
  const transcript = item.transcript
  return transcript ? STATE_LINE[transcript.state](transcript, speech) : notTranscribed(speech)
}

/** The heading of a finished transcript: its language and whether the owner corrected it. */
export function transcriptTitle(transcript: MediaTranscript): string {
  const language = transcript.language ? speechLanguageName(transcript.language) : null
  return ['Transcript', ...(language ? [language] : []), ...(transcript.edited ? ['corrected by you'] : [])].join(' · ')
}

/** Whether the item's transcription can be stopped, started, or done again. */
export const canCancel = (transcript: MediaTranscript | null): boolean => transcript?.state === 'waiting' || transcript?.state === 'running'
export const canRetry = (transcript: MediaTranscript | null): boolean => transcript?.state === 'failed' || transcript?.state === 'cancelled'

/** What the block about the speech model shows. */
export type ModelOffer =
  | { at: 'unavailable'; reason: string }
  | { at: 'missing'; label: string; error: string | null }
  | { at: 'downloading'; percent: number; line: string }
  | { at: 'ready' }

export function modelOffer(speech: TranscriptionState): ModelOffer {
  if (!speech.available) return { at: 'unavailable', reason: speech.reason ?? 'Speech cannot be turned into text on this computer.' }
  if (speech.model.at === 'ready') return { at: 'ready' }
  if (speech.model.at === 'downloading') {
    const { received, total } = speech.model
    return { at: 'downloading', percent: total > 0 ? Math.min(100, Math.floor((received / total) * 100)) : 0, line: `Downloading the speech model: ${megabytes(received)} of ${megabytes(total)} MB` }
  }
  return { at: 'missing', label: `Download the speech model (${megabytes(speech.modelBytes)} MB)`, error: speech.downloadError }
}

/** Whether any item waits for the speech model: then the panel offers the download where the owner looks. */
export function waitsForModel(items: readonly StudioMaterial[], speech: TranscriptionState | null): boolean {
  if (!speech || !speech.available || speech.model.at === 'ready') return false
  return items.some((item) => (item.kind === 'video' || item.kind === 'audio') && (item.transcript === null || item.transcript.state === 'waiting'))
}

/** The moments (milliseconds) at which frames of a video are taken: spread over its length, never the very first or the very last frame. */
export function frameMoments(durationSeconds: number, count = FRAMES_PER_VIDEO): number[] {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return [0]
  // A clip shorter than a second and a half is one picture.
  const taken = durationSeconds < 1.5 ? 1 : count
  return [...new Set(Array.from({ length: taken }, (_, i) => Math.floor(((i + 0.5) / taken) * durationSeconds * 1000)))]
}

/** The heading of the panel, which is also the button that opens it in a narrow window. */
export function panelTitle(count: number): string {
  return count === 0 ? 'Material' : `Material (${count})`
}

export const EMPTY_MATERIAL = 'Nothing yet. Add what you shot, recorded or noted: the AI looks at the pictures and the frames of the videos, reads the notes and what is said, and builds the angles on them.'

const READS_TOO = 'The AI here also reads your notes and what is said in your recordings.'

/**
 * What the post form says about the material of the session it was opened from: the file put in the post (`placed`, its name), and the lines
 * about the rest (each a sentence of its own). A quick post takes one picture or one video, so the others are said to be in the library. Null when the session has no material.
 */
export function materialNote(offered: MaterialForPost, placed: string | null): { placed: string | null; lines: string[] } | null {
  const others = offered.media.length - (placed === null ? 0 : 1)
  const parts: string[] = []
  if (placed !== null) parts.push(others === 0 ? 'is put in the post.' : others === 1 ? 'is put in the post; 1 more file of the session is in the library.' : `is put in the post; ${others} more files of the session are in the library.`)
  if (offered.hasText) parts.push(READS_TOO)
  return parts.length === 0 ? null : { placed, lines: parts }
}
