// The script of the unseen page that decodes the sound of a recording the system's converter refuses (WebM, Opus): Chromium's own decoder turns
// the file into samples at 16 kHz, they are mixed to one channel of 16 bits, and go back to the main process in pieces. The page is sandboxed and
// loads nothing: the bytes of the one file it works on come over its own channels, and what it sends back is only sound.

import { ipcRenderer } from 'electron'

// The preload scripts are compiled without the browser's types; this is the one browser API the page uses.
declare const OfflineAudioContext: new (channels: number, length: number, rate: number) => {
  decodeAudioData(data: ArrayBuffer): Promise<{ numberOfChannels: number; length: number; getChannelData(index: number): Float32Array }>
}

const RATE = 16_000
/** Samples sent back in one piece (two bytes each). */
const PIECE = 1024 * 1024

async function decode(): Promise<void> {
  const size = (await ipcRenderer.invoke('ppd-sound:size')) as number
  const file = new Uint8Array(size)
  let offset = 0
  while (offset < size) {
    const piece = (await ipcRenderer.invoke('ppd-sound:read', offset)) as Uint8Array
    if (piece.length === 0) break
    file.set(piece, offset)
    offset += piece.length
  }
  // The context's rate is the rate of what it decodes: the samples come out at 16 kHz whatever the file's own rate is.
  const decoded = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(file.buffer)
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, index) => decoded.getChannelData(index))
  for (let start = 0; start < decoded.length; start += PIECE) {
    const count = Math.min(PIECE, decoded.length - start)
    const pcm = new Int16Array(count)
    for (let i = 0; i < count; i += 1) {
      let sum = 0
      for (const channel of channels) sum += channel[start + i]
      const sample = Math.max(-1, Math.min(1, sum / channels.length))
      pcm[i] = Math.round(sample < 0 ? sample * 32768 : sample * 32767)
    }
    await ipcRenderer.invoke('ppd-sound:write', new Uint8Array(pcm.buffer))
  }
  await ipcRenderer.invoke('ppd-sound:done', decoded.length)
}

decode().catch((error: unknown) => ipcRenderer.invoke('ppd-sound:failed', error instanceof Error ? `${error.name}: ${error.message}` : String(error)))
