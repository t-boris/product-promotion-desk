// Reads the sound of a recording the system's converter refuses (WebM, Opus in a container it does not open) with Chromium's own decoder, in a
// page nobody sees, and writes it as a WAV file: 16 kHz, one channel, 16 bits (Studio, DEC-103). The page is a web contents with no window (so
// it is never taken for a window of the application), sandboxed, in a session of its own that keeps nothing, and it loads nothing from anywhere:
// the bytes of the one file reach it over channels that exist only for it, and are answered only for this file.
//
// The whole file is held in the page's memory while it is decoded (measured: 5.8 GB for a 912 MB video), so the caller gives it only a file
// under its size limit.

import { open, type FileHandle } from 'node:fs/promises'
import { WebContentsView } from 'electron'
import type { SoundDecoder } from '../core/ports'

/** The bytes of the file handed to the page in one piece. */
const READ_PIECE = 8 * 1024 * 1024
const RATE = 16_000
const DECODE_TIMEOUT_MS = 10 * 60 * 1000

/** The 44 bytes that open a WAV file of `samples` samples: 16 kHz, one channel, 16 bits. */
export function wavHeader(samples: number): Buffer {
  const header = Buffer.alloc(44)
  const dataBytes = samples * 2
  header.write('RIFF', 0, 'latin1')
  header.writeUInt32LE(36 + dataBytes, 4)
  header.write('WAVEfmt ', 8, 'latin1')
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(RATE, 24)
  header.writeUInt32LE(RATE * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36, 'latin1')
  header.writeUInt32LE(dataBytes, 40)
  return header
}

export class WindowSoundDecoder implements SoundDecoder {
  /** `preload` is the built script of the page (src/preload/sound.ts). */
  constructor(private readonly preload: string) {}

  async decode(source: string, wavPath: string, signal?: AbortSignal): Promise<void> {
    let input: FileHandle | null = null
    let output: FileHandle | null = null
    const view = new WebContentsView({ webPreferences: { preload: this.preload, partition: 'ppd-sound', sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false } })
    const contents = view.webContents
    let timer: NodeJS.Timeout | undefined
    const onAbort: { run: (() => void) | null } = { run: null }
    try {
      input = await open(source, 'r')
      output = await open(wavPath, 'w')
      const { size } = await input.stat()
      // The header is written once the number of samples is known; the samples follow it meanwhile.
      await output.write(Buffer.alloc(44), 0, 44, 0)
      let written = 44
      const reader = input
      const writer = output
      await new Promise<void>((resolve, reject) => {
        contents.ipc.handle('ppd-sound:size', () => size)
        contents.ipc.handle('ppd-sound:read', async (_event, offset: unknown) => {
          const from = typeof offset === 'number' && Number.isSafeInteger(offset) && offset >= 0 ? offset : size
          const piece = Buffer.alloc(Math.max(0, Math.min(READ_PIECE, size - from)))
          const { bytesRead } = await reader.read(piece, 0, piece.length, from)
          return new Uint8Array(piece.buffer, piece.byteOffset, bytesRead)
        })
        contents.ipc.handle('ppd-sound:write', async (_event, piece: unknown) => {
          if (!(piece instanceof Uint8Array)) throw new Error('not sound')
          await writer.write(piece, 0, piece.length, written)
          written += piece.length
        })
        contents.ipc.handle('ppd-sound:done', async (_event, samples: unknown) => {
          const count = typeof samples === 'number' && Number.isSafeInteger(samples) && samples >= 0 ? samples : 0
          if (44 + count * 2 !== written) return reject(new Error('The decoded sound is not whole.'))
          await writer.write(wavHeader(count), 0, 44, 0)
          resolve()
        })
        contents.ipc.handle('ppd-sound:failed', (_event, message: unknown) => reject(new Error(typeof message === 'string' ? message : 'The sound could not be decoded.')))
        contents.once('render-process-gone', () => reject(new Error('The page that decodes sound stopped (the file may be too large for the memory).')))
        // The page goes nowhere and opens nothing.
        contents.on('will-navigate', (event) => event.preventDefault())
        contents.setWindowOpenHandler(() => ({ action: 'deny' }))
        timer = setTimeout(() => reject(new Error('Decoding the sound took too long.')), DECODE_TIMEOUT_MS)
        onAbort.run = () => reject(new Error('cancelled'))
        signal?.addEventListener('abort', onAbort.run, { once: true })
        if (signal?.aborted) return reject(new Error('cancelled'))
        contents.loadURL('data:text/html;charset=utf-8,%3C!doctype%20html%3E%3Ctitle%3Esound%3C%2Ftitle%3E').catch(reject)
      })
    } finally {
      clearTimeout(timer)
      if (onAbort.run) signal?.removeEventListener('abort', onAbort.run)
      if (!contents.isDestroyed()) contents.close()
      await input?.close().catch(() => undefined)
      await output?.close().catch(() => undefined)
    }
  }
}
