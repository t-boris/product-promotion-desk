// What the work with pictures, sound and video needs from outside the core: programs, decoders and the dialogs of the system.

import type { FilePurpose } from '../../shared/types'

/**
 * Makes a smaller copy of a picture, for a site that refuses a picture for its size. The core has no image tools of its own (and no
 * Electron): the main process supplies this with Electron's own image support. The original is never changed.
 */
export interface ImageShrinker {
  /** Writes a copy of the image no larger than `maxBytes` into `outDir` and returns its path; rejects when it cannot be made that small. */
  shrink(source: string, maxBytes: number, outDir: string): Promise<string>
}

/**
 * Reads the sound of a recording the system's own converter refuses (WebM, Opus) and writes it as a WAV file (16 kHz, one channel, 16 bits).
 * The main process supplies it with Chromium's decoder in a hidden window; the whole file is held in memory while it works, so the caller
 * gives it only files under a size limit. Rejects when the file has no sound it can decode.
 */
export interface SoundDecoder {
  decode(source: string, wavPath: string, signal?: AbortSignal): Promise<void>
}

/** One program run to its end: never throws, never leaves a process behind (the engines' own runner, src/ai/process.ts, is one). */
export type ProcessRunner = (options: {
  command: string
  args: string[]
  cwd?: string
  env: NodeJS.ProcessEnv
  timeoutMs: number
  signal?: AbortSignal
  maxStdoutBytes?: number
  onStderrLine?: (line: string) => void
}) => Promise<{ outcome: 'exited' | 'timeout' | 'aborted' | 'spawn_error' | 'output_limit'; exitCode: number | null; stdout: string; stderr: string }>

/**
 * What transcription on the computer needs from outside the core (Studio, DEC-103): the program (null where there is none: only a Mac with
 * Apple silicon has one), the runner of programs, and the decoder for the sound the system's converter refuses.
 */
export interface TranscriptionTools {
  /** The absolute path of `whisper-cli`, or null on a computer it was not built for. */
  binary: string | null
  run: ProcessRunner
  decoder?: SoundDecoder
}

/** Draws one subtitle as a transparent PNG of the video's own size, its words at the bottom inside the frame. */
export type SubtitleDrawer = (text: string, size: { width: number; height: number }) => Promise<Buffer>

/** What making an AI video needs from outside the core: the program that puts a video together (null where there is none) and the drawing of subtitles. */
export interface ReelTools {
  /** The absolute path of `ffmpeg`, or null on a computer it was not built for. */
  ffmpeg: string | null
  run: ProcessRunner
  subtitle: SubtitleDrawer
}

/**
 * What the post editor needs from the operating system and cannot get without Electron (DEC-005): the file dialog, a small copy of a
 * picture for the screen and the file manager. The main process supplies this; without it the core still works (no dialog, the whole file
 * is shown as the thumbnail when it is small).
 */
export interface MediaTools {
  /** Opens the system's file dialog for pictures; the absolute paths the owner chose, or an empty list when the dialog was closed. */
  pick(): Promise<string[]>
  /** Opens the system's file dialog the way `purpose` needs it (a file, a picture, several pictures or a folder); the absolute paths chosen, or an empty list when it was closed. */
  choose(purpose: FilePurpose): Promise<string[]>
  /** A copy of the picture whose longest side is at most `side` pixels, as a data address. */
  thumbnail(path: string, side: number): Promise<string>
  /** A frame of a video as a picture whose longest side is at most `side` pixels, as a data address; null where the system cannot make one (the container is not one it reads). */
  poster?(path: string, mime: string, side: number): Promise<string | null>
  /** Shows the file in the system's file manager. */
  reveal(path: string): void
  /**
   * Opens the system's Save dialog with `suggestedName` and writes the picture where the owner chose: a copy of a stored file, or the bytes of a picture drawn on
   * the screen. Returns the path it wrote, or null when the dialog was closed (nothing is written then).
   */
  save(source: { path: string } | { bytes: Buffer }, suggestedName: string): Promise<string | null>
}
