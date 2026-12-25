// How whisper.cpp's command-line program is asked to transcribe one WAV file, and how what it prints is read. Measured on the owner's Mac with
// version 1.9.6 (tasks/todo.md, "Studio S3 groundwork"): `-oj -of <base>` writes `<base>.json` with the segments and their times, `-pp` prints
// `progress = NN%` to stderr, SIGTERM stops it.
//
// The no-speech guard is the program's own voice activity detection (`--vad` with the Silero model): without it the model invents words for a
// clip in which nobody speaks (measured: "-끝-" in "Korean", "*Gasp*" with a certainty of 1.00, so the words' own probabilities are no guard).
// With it three real videos without speech gave no segment at all, and English, Russian and Spanish speech came out word for word with times
// that are those of the original recording.

import type { TranscriptSegment } from '../../shared/transcripts'

export interface WhisperRun {
  model: string
  vadModel: string
  wav: string
  /** `auto`, or a language code. */
  language: string
  /** Where the JSON goes, without its extension. */
  outBase: string
}

export function whisperArgs(run: WhisperRun): string[] {
  return ['-m', run.model, '-f', run.wav, '-l', run.language, '-oj', '-of', run.outBase, '-pp', '--vad', '-vm', run.vadModel]
}

/** The percent of a progress line of the program ("whisper_print_progress_callback: progress =  37%"); null for any other line. */
export function progressOf(line: string): number | null {
  const match = /\bprogress\s*=\s*(\d{1,3})%/.exec(line)
  if (!match) return null
  return Math.min(100, Number(match[1]))
}

/** A segment that is only a mark of a sound, not words: "[MUSIC]", "(applause)", "*Gasp*", "♪". */
const SOUND_MARK = /^(?:[[(*♪][^\])*♪]*[\])*♪]?|[♪\s.…-]+)$/u

export interface WhisperResult {
  /** The language the program worked in (a code); null when nobody speaks. */
  language: string | null
  segments: TranscriptSegment[]
}

const UNREADABLE = 'The transcription program wrote a result this application does not read.'

/** One entry of the program's list as a segment; null when it has no words or only marks a sound. Throws when it is not what the program writes. */
function segmentOf(entry: { offsets?: { from?: unknown; to?: unknown }; text?: unknown }): TranscriptSegment | null {
  const from = entry?.offsets?.from
  const to = entry?.offsets?.to
  if (typeof from !== 'number' || typeof to !== 'number' || typeof entry.text !== 'string') throw new Error(UNREADABLE)
  const text = entry.text.replace(/\s+/g, ' ').trim()
  if (text === '' || SOUND_MARK.test(text)) return null
  return { fromMs: Math.max(0, Math.round(from)), toMs: Math.max(0, Math.round(to)), text }
}

/**
 * Reads the JSON the program wrote: `transcription` is the list of segments (`offsets.from`, `offsets.to` in milliseconds, `text`) and
 * `result.language` the language. Segments with no words, and those that only mark a sound, are left out: when none is left nobody speaks,
 * and the language (which the program then leaves at its default) says nothing. Throws when the JSON is not what the program writes.
 */
export function readWhisperJson(raw: unknown): WhisperResult {
  const root = raw as { result?: { language?: unknown }; transcription?: unknown } | null
  if (root === null || typeof root !== 'object' || !Array.isArray(root.transcription)) throw new Error(UNREADABLE)
  const segments = (root.transcription as Parameters<typeof segmentOf>[0][]).map(segmentOf).filter((segment) => segment !== null)
  const language = root.result?.language
  return { language: segments.length > 0 && typeof language === 'string' && language !== '' ? language : null, segments }
}

/** The whole text of a transcript: its segments, one after another. */
export const textOf = (segments: readonly TranscriptSegment[]): string => segments.map((segment) => segment.text).join(' ')

/**
 * How long a transcription may run before it is stopped: two minutes, and three times the recording's own length. With Metal it runs many times
 * faster than real time; a Mac that falls back to its processor is about as fast as the recording.
 */
export const timeoutFor = (durationMs: number): number => 120_000 + Math.max(0, Math.round(durationMs)) * 3
