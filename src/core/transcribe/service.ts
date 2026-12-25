// Speech turned into text on the computer (Studio, DEC-103). A recording of the library (an audio file, or a video for its sound) is queued,
// its sound is written as a WAV file in a folder of the data folder that is removed afterwards, whisper.cpp transcribes it, and the text with
// its times is kept beside the file. One recording at a time: the model takes close to a gigabyte of memory while it works.
//
// Nothing here uses the network but the download of the model, and no recording leaves the computer. On a computer the program was not built
// for (anything but a Mac with Apple silicon) transcription is said to be unavailable; there is no other way behind it.

import { mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { ApiError } from '../../shared/api'
import { LANGUAGE_AUTO, MAX_TRANSCRIPT_TEXT, TRANSCRIPT_STATES, isSpeechLanguage, type MediaTranscript, type TranscriptSegment, type TranscriptionState } from '../../shared/transcripts'
import { isAudioMime, isVideoMime, type Id } from '../../shared/types'
import type { Core } from '../core'
import type { ProcessRunner, TranscriptionTools } from '../ports'
import { MODELS_FOLDER, MODEL_FILES, SPEECH_MODEL, VAD_MODEL, type ModelFetcher, type ModelFile } from './models'
import { NoSoundError, soundToWav } from './sound'
import { progressOf, readWhisperJson, textOf, timeoutFor, whisperArgs } from './whisper'

type Row = Record<string, unknown>

export const NOT_ON_THIS_COMPUTER = 'Speech cannot be turned into text on this computer: the program for it is built only for a Mac with Apple silicon.'
const WORK_FOLDER = 'transcribe'
const PROGRESS_EVERY_MS = 500

function parseSegments(json: unknown): TranscriptSegment[] {
  try {
    const value: unknown = JSON.parse(typeof json === 'string' ? json : '[]')
    if (!Array.isArray(value)) return []
    return (value as Partial<TranscriptSegment>[]).flatMap((s) => (typeof s?.fromMs === 'number' && typeof s.toMs === 'number' && typeof s.text === 'string' ? [{ fromMs: s.fromMs, toMs: s.toMs, text: s.text }] : []))
  } catch {
    return []
  }
}

/** A recording in one of these states has its transcript, or will: it is not queued again unless the owner says so. */
const KEPT_STATES: readonly MediaTranscript['state'][] = ['done', 'no_speech', 'waiting', 'running']

/** The language a transcription is asked in: `auto` when none was chosen. */
function languageAsked(language: string | undefined): string {
  if (language === undefined || language === LANGUAGE_AUTO) return LANGUAGE_AUTO
  if (!isSpeechLanguage(language)) throw new ApiError('invalid_input', 'Choose a language from the list.')
  return language
}

/** One transcription on its way. */
interface Run {
  mediaId: Id
  /** The time of the request it answers: a row requested anew since is not this run's any more. */
  token: string
  languageRequested: string
  /** The folder of its work files, removed when it ends. */
  work: string
  signal: AbortSignal
  /** The length of the recording; null until its sound was read. */
  durationMs: number | null
}

export interface TranscriptionOptions {
  tools: TranscriptionTools | null
  fetcher: ModelFetcher
  /** The two files of the model, as the fetcher keeps them. */
  files?: { speech: ModelFile; vad: ModelFile }
}

export class TranscriptionService {
  private readonly tools: TranscriptionTools | null
  private readonly fetcher: ModelFetcher
  private readonly files: { speech: ModelFile; vad: ModelFile }
  /** The recording being transcribed now, and the way to stop it. */
  private current: { mediaId: Id; abort: AbortController } | null = null
  private pumping: Promise<void> | null = null
  private lastTick = 0
  private closed = false

  constructor(
    private readonly core: Core,
    options: TranscriptionOptions
  ) {
    this.tools = options.tools
    this.fetcher = options.fetcher
    this.files = options.files ?? { speech: SPEECH_MODEL, vad: VAD_MODEL }
  }

  static modelsDir(core: Core): string {
    return join(core.dataDir, MODELS_FOLDER)
  }

  // ───────────── the program and the model ─────────────

  private get available(): boolean {
    return this.tools !== null && this.tools.binary !== null
  }

  state(): TranscriptionState {
    return { available: this.available, reason: this.available ? null : NOT_ON_THIS_COMPUTER, model: this.fetcher.state(), downloadError: this.fetcher.error, modelBytes: this.fetcher.total }
  }

  /** Starts the download of the model and answers at once; the progress is in `state()`. What waits for the model starts when it is there. */
  fetchModel(): TranscriptionState {
    if (!this.available) throw new ApiError('unavailable', NOT_ON_THIS_COMPUTER)
    void this.fetcher
      .start()
      .then(() => {
        this.core.log.info('studio', 'The speech model was downloaded.')
        this.pump()
      })
      .catch((error: unknown) => this.core.log.warn('studio', error instanceof Error ? error.message : String(error)))
    return this.state()
  }

  async cancelFetch(): Promise<TranscriptionState> {
    await this.fetcher.cancel()
    return this.state()
  }

  /** Removes the model from the disk. Transcripts already made stay; what waits keeps waiting for a new download. */
  async removeModel(): Promise<TranscriptionState> {
    if (this.current) throw new ApiError('invalid_state', 'A recording is being transcribed now. Wait for it, or cancel it first.')
    await this.fetcher.remove()
    return this.state()
  }

  // ───────────── reading ─────────────

  private map(row: Row): MediaTranscript {
    return {
      mediaId: row.media_id as string,
      state: TRANSCRIPT_STATES.find((state) => state === row.state) ?? 'failed',
      progress: row.progress as number,
      languageRequested: row.language_requested as string,
      language: (row.language as string | null) ?? null,
      text: row.text as string,
      edited: row.edited === 1,
      segments: parseSegments(row.segments_json),
      error: (row.error as string | null) ?? null,
      durationMs: (row.duration_ms as number | null) ?? null,
      createdAt: row.created_at as string,
      finishedAt: (row.finished_at as string | null) ?? null
    }
  }

  get(mediaId: Id): MediaTranscript | null {
    const row = this.core.db.prepare('SELECT * FROM media_transcripts WHERE media_id = ?').get(mediaId) as Row | undefined
    return row ? this.map(row) : null
  }

  private recording(mediaId: unknown): { id: Id; path: string; mime: string; name: string } {
    const media = this.core.services.media
    if (!media) throw new ApiError('unavailable', 'The library is not available.')
    const item = media.item(mediaId, 'The recording')
    if (!isAudioMime(item.mime) && !isVideoMime(item.mime)) throw new ApiError('invalid_input', 'Only an audio file or a video has speech to transcribe.')
    return item
  }

  // ───────────── the owner's actions ─────────────

  /**
   * Puts a recording in the queue, in the language asked (`auto` lets the model detect it). A recording that has a transcript keeps it unless
   * `again` is set ("Transcribe again as…"): then the new one takes its place, the owner's corrections included.
   */
  request(args: { mediaId: Id; language?: string; again?: boolean }): MediaTranscript {
    if (!this.available) throw new ApiError('unavailable', NOT_ON_THIS_COMPUTER)
    const item = this.recording(args?.mediaId)
    const language = languageAsked(args.language)
    const existing = this.get(item.id)
    if (existing && !args.again && KEPT_STATES.includes(existing.state)) return existing
    if (existing?.state === 'running') this.stopCurrent(item.id)
    const now = this.core.clock.now().toISOString()
    this.core.db
      .prepare(
        `INSERT INTO media_transcripts (media_id, language_requested, state, progress, created_at) VALUES (?, ?, 'waiting', 0, ?)
         ON CONFLICT(media_id) DO UPDATE SET language_requested = excluded.language_requested, state = 'waiting', progress = 0, language = NULL, text = '', edited = 0, segments_json = '[]', error = NULL, model = NULL, finished_at = NULL, created_at = excluded.created_at`
      )
      .run(item.id, language, now)
    this.changed()
    this.pump()
    return this.get(item.id) as MediaTranscript
  }

  /** Stops a transcription that waits or runs. */
  cancel(args: { mediaId: Id }): MediaTranscript {
    const transcript = this.get(typeof args?.mediaId === 'string' ? args.mediaId : '')
    if (!transcript) throw new ApiError('not_found', 'This recording has no transcript.')
    if (transcript.state === 'running') this.stopCurrent(transcript.mediaId)
    if (transcript.state === 'waiting' || transcript.state === 'running') {
      this.core.db.prepare("UPDATE media_transcripts SET state = 'cancelled', progress = 0, finished_at = ? WHERE media_id = ? AND state IN ('waiting', 'running')").run(this.core.clock.now().toISOString(), transcript.mediaId)
      this.changed()
    }
    return this.get(transcript.mediaId) as MediaTranscript
  }

  /** The owner corrects the text (a name that was misheard): the corrected text is what the AI is given. The times stay as they were heard. */
  edit(args: { mediaId: Id; text: string }): MediaTranscript {
    const transcript = this.get(typeof args?.mediaId === 'string' ? args.mediaId : '')
    if (!transcript) throw new ApiError('not_found', 'This recording has no transcript.')
    if (transcript.state !== 'done') throw new ApiError('invalid_state', 'Only a finished transcript can be corrected.')
    if (typeof args.text !== 'string') throw new ApiError('invalid_input', 'The transcript must be text.')
    const text = args.text.replace(/\r\n?/g, '\n').trim()
    if (text === '') throw new ApiError('invalid_input', 'The transcript cannot be empty. To get the heard text back, transcribe it again.')
    if (text.length > MAX_TRANSCRIPT_TEXT) throw new ApiError('invalid_input', `The transcript is longer than ${MAX_TRANSCRIPT_TEXT} characters. Shorten it.`)
    this.core.db.prepare('UPDATE media_transcripts SET text = ?, edited = 1 WHERE media_id = ?').run(text, transcript.mediaId)
    this.changed()
    return this.get(transcript.mediaId) as MediaTranscript
  }

  // ───────────── the queue ─────────────

  private stopCurrent(mediaId: Id): void {
    if (this.current?.mediaId === mediaId) this.current.abort.abort()
  }

  private changed(final = true): void {
    this.core.events.changed('transcripts')
    // A screen that only follows the Studio learns of a finished transcript too.
    if (final) this.core.events.changed('studio')
  }

  /** What an earlier run of the application left unfinished waits again, and its work files go. Called once at start-up. */
  async recover(): Promise<void> {
    this.core.db.prepare("UPDATE media_transcripts SET state = 'waiting', progress = 0 WHERE state = 'running'").run()
    await rm(join(this.core.dataDir, 'tmp', WORK_FOLDER), { recursive: true, force: true })
    this.pump()
  }

  /** Resolves when nothing is being transcribed and nothing that can start waits (tests wait for it). */
  async idle(): Promise<void> {
    while (this.pumping) await this.pumping
  }

  async shutdown(): Promise<void> {
    this.closed = true
    this.current?.abort.abort()
    await this.fetcher.cancel()
    await this.idle()
  }

  /** Starts the next waiting recording when none runs and the program and the model are there. */
  private pump(): void {
    if (this.pumping || this.closed || !this.available || !this.fetcher.ready()) return
    this.pumping = this.drain()
  }

  /** Transcribes what waits, one recording after another, until nothing that can start is left. */
  private async drain(): Promise<void> {
    // The loop starts a turn later, so that `pumping` is set before it can end; between its last look at the queue and its end nothing else runs.
    await Promise.resolve()
    try {
      for (;;) {
        if (this.closed || !this.fetcher.ready()) return
        const next = this.core.db.prepare("SELECT media_id FROM media_transcripts WHERE state = 'waiting' ORDER BY created_at, rowid LIMIT 1").get() as { media_id: string } | undefined
        if (!next) return
        await this.transcribe(next.media_id)
      }
    } finally {
      this.pumping = null
    }
  }

  private finish(run: Run, fields: { state: 'done' | 'no_speech' | 'failed'; language?: string | null; text?: string; segments?: TranscriptSegment[]; error?: string | null }): void {
    // Only the run that started it writes its end: a cancel or a new request in between has already said what the row is.
    this.core.db
      .prepare("UPDATE media_transcripts SET state = ?, progress = ?, language = ?, text = ?, segments_json = ?, error = ?, model = ?, duration_ms = ?, finished_at = ? WHERE media_id = ? AND state = 'running' AND created_at = ?")
      .run(
        fields.state,
        fields.state === 'failed' ? 0 : 100,
        fields.language ?? null,
        fields.text ?? '',
        JSON.stringify(fields.segments ?? []),
        fields.error ?? null,
        this.files.speech.name,
        run.durationMs,
        this.core.clock.now().toISOString(),
        run.mediaId,
        run.token
      )
    this.changed()
  }

  private async transcribe(mediaId: Id): Promise<void> {
    const row = this.core.db.prepare('SELECT language_requested, created_at FROM media_transcripts WHERE media_id = ?').get(mediaId) as { language_requested: string; created_at: string }
    this.core.db.prepare("UPDATE media_transcripts SET state = 'running', progress = 0 WHERE media_id = ?").run(mediaId)
    const abort = new AbortController()
    this.current = { mediaId, abort }
    this.changed(false)
    const work = join(this.core.dataDir, 'tmp', WORK_FOLDER, mediaId)
    const run: Run = { mediaId, token: row.created_at, languageRequested: row.language_requested, work, signal: abort.signal, durationMs: null }
    try {
      await this.hear(run)
    } catch (error) {
      if (abort.signal.aborted) return
      // A recording with no sound to read is not a failure of the transcription: nobody speaks in it.
      if (error instanceof NoSoundError) this.finish(run, { state: 'no_speech', error: error.message })
      else this.finish(run, { state: 'failed', error: error instanceof ApiError || error instanceof Error ? error.message : String(error) })
    } finally {
      this.current = null
      // A run that was stopped by the application closing waits again at the next start; one the owner stopped is already marked.
      await rm(work, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  /** Reads the sound of the recording, has the program transcribe it and writes how that ended. A run that was stopped writes nothing. */
  private async hear(run: Run): Promise<void> {
    const tools = this.tools as TranscriptionTools
    const item = this.recording(run.mediaId)
    await mkdir(run.work, { recursive: true })
    const wav = join(run.work, 'sound.wav')
    const durationMs = await soundToWav({ run: tools.run, decoder: tools.decoder ?? null }, item.path, wav, isVideoMime(item.mime), run.signal)
    run.durationMs = durationMs
    if (run.signal.aborted) return
    const outBase = join(run.work, 'result')
    const result = await tools.run({
      command: tools.binary as string,
      args: whisperArgs({ model: this.fetcher.pathOf(this.files.speech), vadModel: this.fetcher.pathOf(this.files.vad), wav, language: run.languageRequested, outBase }),
      cwd: run.work,
      env: { PATH: '/usr/bin:/bin', HOME: process.env.HOME ?? '' },
      timeoutMs: timeoutFor(durationMs),
      signal: run.signal,
      onStderrLine: (line) => this.noteProgress(run, line)
    })
    if (result.outcome === 'aborted' || run.signal.aborted) return
    const failure = this.failureOf(result)
    if (failure !== null) return this.finish(run, { state: 'failed', error: failure })
    const heard = readWhisperJson(JSON.parse(await readFile(`${outBase}.json`, 'utf8')))
    if (heard.segments.length === 0) return this.finish(run, { state: 'no_speech' })
    // A chosen language is the language; a detected one is what the program says it worked in.
    this.finish(run, { state: 'done', language: run.languageRequested === LANGUAGE_AUTO ? heard.language : run.languageRequested, text: textOf(heard.segments), segments: heard.segments })
    this.core.log.info('studio', `A recording was transcribed: ${heard.segments.length} segment(s).`)
  }

  /** Writes the percent of a progress line of the program; the screens are told a few times a second at most. */
  private noteProgress(run: Run, line: string): void {
    const percent = progressOf(line)
    if (percent === null) return
    this.core.db.prepare("UPDATE media_transcripts SET progress = ? WHERE media_id = ? AND state = 'running' AND created_at = ?").run(percent, run.mediaId, run.token)
    const now = Date.now()
    if (now - this.lastTick < PROGRESS_EVERY_MS) return
    this.lastTick = now
    this.changed(false)
  }

  /** What the owner is told when the program did not end well (the log says more); null when it did. */
  private failureOf(result: Awaited<ReturnType<ProcessRunner>>): string | null {
    if (result.outcome === 'timeout') return 'The transcription took too long and was stopped. Try again.'
    if (result.outcome === 'exited' && result.exitCode === 0) return null
    this.core.log.warn('studio', `The transcription program failed (${result.outcome}, exit code ${result.exitCode ?? 'none'}): ${result.stderr.trim().split('\n').at(-1)?.slice(0, 300) ?? ''}`)
    return 'The transcription program stopped with an error. Try again; the log says more.'
  }
}

export { MODEL_FILES }
