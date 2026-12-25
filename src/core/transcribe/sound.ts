// The sound of a recording as the transcription program takes it: a WAV file, 16 kHz, one channel, 16 bits. No ffmpeg: the system's own
// converter does it with flat memory (measured: an hour of video in 1.3 s); what it refuses (WebM, Opus in some containers) is decoded by
// Chromium in a hidden window, which holds the whole file in memory, so that way has a size limit.

import { stat } from 'node:fs/promises'
import type { ProcessRunner, SoundDecoder } from '../ports'

export const AFCONVERT = '/usr/bin/afconvert'
/** The most a file may be for the window's decoder: it is read whole into memory (measured: 5.8 GB for a 912 MB video). */
export const DECODE_MAX_BYTES = 300 * 1024 * 1024
const CONVERT_TIMEOUT_MS = 10 * 60 * 1000
const WAV_HEADER = 44
/** 16 000 samples a second, two bytes each. */
const BYTES_PER_MS = 32

/** The recording has no sound that can be read: said to the owner as it is, not as a failure of theirs. */
export class NoSoundError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NoSoundError'
  }
}

export const TOO_LARGE_TO_DECODE = `The sound of this file can only be read by loading it whole, and it is larger than ${Math.round(DECODE_MAX_BYTES / 1024 / 1024)} MB. Save it as MP4, MOV or M4A and add it again.`

const sizeOf = async (path: string): Promise<number> => {
  try {
    return (await stat(path)).size
  } catch {
    return 0
  }
}

export interface SoundDeps {
  run: ProcessRunner
  decoder: SoundDecoder | null
  convert?: string
}

/**
 * Writes the sound of `source` to `wav` and resolves with its length in milliseconds. `isVideo` only words the refusal: a video may simply have
 * no sound track. Rejects with NoSoundError when neither way can read it; an abort rejects with the signal's reason.
 */
export async function soundToWav(deps: SoundDeps, source: string, wav: string, isVideo: boolean, signal?: AbortSignal): Promise<number> {
  const result = await deps.run({ command: deps.convert ?? AFCONVERT, args: ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', source, wav], env: { PATH: '/usr/bin:/bin' }, timeoutMs: CONVERT_TIMEOUT_MS, signal })
  if (result.outcome === 'aborted') throw new Error('cancelled')
  const converted = result.outcome === 'exited' && result.exitCode === 0 ? await sizeOf(wav) : 0
  const size = converted > WAV_HEADER ? converted : await decodeToWav(deps.decoder, source, wav, isVideo, signal)
  return Math.round((size - WAV_HEADER) / BYTES_PER_MS)
}

/** The second way, for what the system's converter refuses: the window's decoder. Resolves with the size of the WAV file it wrote. */
async function decodeToWav(decoder: SoundDecoder | null, source: string, wav: string, isVideo: boolean, signal?: AbortSignal): Promise<number> {
  const none = isVideo ? 'This video has no sound the computer can read.' : 'The sound of this file could not be read.'
  if (!decoder) throw new NoSoundError(none)
  if ((await sizeOf(source)) > DECODE_MAX_BYTES) throw new NoSoundError(TOO_LARGE_TO_DECODE)
  try {
    await decoder.decode(source, wav, signal)
  } catch (error) {
    if (signal?.aborted) throw new Error('cancelled', { cause: error })
    throw new NoSoundError(none)
  }
  const size = await sizeOf(wav)
  if (size <= WAV_HEADER) throw new NoSoundError(none)
  return size
}
