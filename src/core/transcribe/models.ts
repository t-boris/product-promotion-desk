// The speech model, downloaded at first use (Studio, DEC-103): never shipped with the application. Two files of ggml's own publications go into
// `<data folder>/models`: the model that turns speech into text, and the small one that finds where somebody speaks (without it the first one
// invents words for a clip with no speech). The download resumes where it stopped, is checked by its size and its hash, and only then takes
// its real name. Nothing of the owner's is sent: the only requests are for these addresses.

import { createHash } from 'node:crypto'
import { createReadStream, statSync } from 'node:fs'
import { mkdir, open, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { SpeechModelState } from '../../shared/transcripts'

export interface ModelFile {
  name: string
  url: string
  bytes: number
  sha256: string
}

/** whisper large-v3-turbo, quantized (q5_0): measured on the owner's Mac at about thirty times real time, word-perfect in English, Russian and Spanish. */
export const SPEECH_MODEL: ModelFile = {
  name: 'ggml-large-v3-turbo-q5_0.bin',
  url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin',
  bytes: 574_041_195,
  sha256: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2'
}

/** Silero VAD 6.2.0 in ggml's form: where in a recording somebody speaks. */
export const VAD_MODEL: ModelFile = {
  name: 'ggml-silero-v6.2.0.bin',
  url: 'https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v6.2.0.bin',
  bytes: 885_098,
  sha256: '2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987'
}

export const MODEL_FILES: readonly ModelFile[] = [VAD_MODEL, SPEECH_MODEL]
export const MODELS_FOLDER = 'models'

export const DOWNLOAD_CANCELLED = 'The download was stopped. What came is kept: it continues from there.'
const WRONG_FILE = 'The downloaded file is not the one expected, so it was removed. Start the download again.'

const sizeOf = (path: string): number => {
  try {
    return statSync(path).size
  } catch {
    return 0
  }
}

function sha256Of(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')))
  })
}

export class ModelFetcher {
  private running: { abort: AbortController; done: Promise<void> } | null = null
  private failure: string | null = null
  private lastTick = 0

  constructor(
    private readonly dir: string,
    private readonly files: readonly ModelFile[],
    /** Called as bytes come (a few times a second at most) and when the download ends. */
    private readonly onTick: () => void,
    private readonly request: typeof fetch = fetch
  ) {}

  pathOf(file: ModelFile): string {
    return join(this.dir, file.name)
  }

  private partOf(file: ModelFile): string {
    return `${this.pathOf(file)}.part`
  }

  /** Every file is in place with its full size (its hash was checked when it was downloaded). */
  ready(): boolean {
    return this.files.every((file) => sizeOf(this.pathOf(file)) === file.bytes)
  }

  get total(): number {
    return this.files.reduce((sum, file) => sum + file.bytes, 0)
  }

  /** The bytes on the disk so far: the finished files whole, the unfinished one as far as it came. */
  private received(): number {
    return this.files.reduce((sum, file) => sum + (sizeOf(this.pathOf(file)) === file.bytes ? file.bytes : Math.min(file.bytes, sizeOf(this.partOf(file)))), 0)
  }

  state(): SpeechModelState {
    if (this.running) return { at: 'downloading', received: this.received(), total: this.total }
    return this.ready() ? { at: 'ready' } : { at: 'missing' }
  }

  /** Why the last download stopped; null after one that succeeded, and before any. */
  get error(): string | null {
    return this.failure
  }

  /** Starts the download, or joins the one that runs. Resolves when every file is in place; rejects with the reason in words otherwise. */
  start(): Promise<void> {
    if (this.running) return this.running.done
    if (this.ready()) return Promise.resolve()
    const abort = new AbortController()
    this.failure = null
    const done = (async () => {
      try {
        await mkdir(this.dir, { recursive: true })
        for (const file of this.files) {
          if (sizeOf(this.pathOf(file)) === file.bytes) continue
          await this.download(file, abort.signal)
        }
      } catch (error) {
        this.failure = abort.signal.aborted ? DOWNLOAD_CANCELLED : error instanceof Error && error.message.startsWith('The ') ? error.message : `The speech model could not be downloaded: ${error instanceof Error ? error.message : String(error)}. What came is kept; try again.`
        throw new Error(this.failure, { cause: error })
      } finally {
        this.running = null
        this.onTick()
      }
    })()
    this.running = { abort, done }
    // The caller may not wait for it: a failure is kept in `error` and shown from there.
    done.catch(() => undefined)
    this.onTick()
    return done
  }

  /** Stops the download; what came stays on the disk and the next start continues from it. */
  async cancel(): Promise<void> {
    const running = this.running
    if (!running) return
    running.abort.abort()
    await running.done.catch(() => undefined)
  }

  /** Removes the model and anything half-downloaded. */
  async remove(): Promise<void> {
    await this.cancel()
    for (const file of this.files) {
      await rm(this.pathOf(file), { force: true })
      await rm(this.partOf(file), { force: true })
    }
    this.failure = null
    this.onTick()
  }

  private tick(): void {
    const now = Date.now()
    if (now - this.lastTick < 400) return
    this.lastTick = now
    this.onTick()
  }

  private async download(file: ModelFile, signal: AbortSignal): Promise<void> {
    const part = this.partOf(file)
    let have = sizeOf(part)
    // More than the whole file can only be something else: it is started over.
    if (have > file.bytes) {
      await rm(part, { force: true })
      have = 0
    }
    if (have < file.bytes) await this.fetchRest(file, have, signal)
    if (sizeOf(part) !== file.bytes || (await sha256Of(part)) !== file.sha256) {
      await rm(part, { force: true })
      throw new Error(WRONG_FILE)
    }
    await rename(part, this.pathOf(file))
  }

  /** Brings what is missing of the file after its first `have` bytes, and writes it behind them. */
  private async fetchRest(file: ModelFile, have: number, signal: AbortSignal): Promise<void> {
    const { body, from } = await this.requestFrom(file, have, signal)
    const out = await open(this.partOf(file), from > 0 ? 'a' : 'w')
    try {
      for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
        await out.write(chunk)
        this.tick()
      }
    } finally {
      await out.close()
    }
  }

  /** Asks the server for the file from byte `have` on; `from` is the byte its answer really begins at (0: the whole file comes again). */
  private async requestFrom(file: ModelFile, have: number, signal: AbortSignal): Promise<{ body: ReadableStream<Uint8Array>; from: number }> {
    let from = have
    let response = await this.request(file.url, { headers: from > 0 ? { Range: `bytes=${from}-` } : {}, signal, redirect: 'follow' })
    // The server has nothing from that byte on (the file there is another one): the piece on the disk is of no use.
    if (from > 0 && response.status === 416) {
      await rm(this.partOf(file), { force: true })
      from = 0
      response = await this.request(file.url, { signal, redirect: 'follow' })
    }
    // A server that ignores the range sends the whole file again: it is written from the start.
    if (from > 0 && response.status === 200) from = 0
    else if (response.status !== 200 && response.status !== 206) throw new Error(`The server answered ${response.status} for the speech model. Try again later.`)
    if (!response.body) throw new Error('The server sent nothing for the speech model. Try again later.')
    return { body: response.body, from }
  }
}
