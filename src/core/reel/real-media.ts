// Real pictures, films and sounds for the tests of an AI video, made and read back with the program the application ships. Not imported by production
// code. Every point of a picture made here says where it stands (red: from left to right, green: from top to bottom) and blue says which picture it is, so
// a frame of a finished video tells what it shows, which part of it, and whether it was stretched or cut.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { deflateSync } from 'node:zlib'
import { runProcess } from '../../ai/process'

export const FFMPEG = resolve('resources/bin/darwin-arm64/ffmpeg')
/** The shipped program runs only on a Mac with Apple silicon. */
export const CAN_RENDER = process.platform === 'darwin' && process.arch === 'arm64' && existsSync(FFMPEG)
export const realTools = { ffmpeg: FFMPEG, run: runProcess }

export interface Size {
  width: number
  height: number
}
export type Rgb = [number, number, number]

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  let crc = 0xffffffff
  for (const byte of body) crc = (CRC[(crc ^ byte) & 255] as number) ^ (crc >>> 8)
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4)
  return out
}

/** A PNG with the colour (and how solid it is) that `at` gives for each point. */
export function png({ width, height }: Size, at: (x: number, y: number) => readonly [number, number, number, number?]): Buffer {
  const row = width * 4 + 1
  const raw = Buffer.alloc(row * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = at(x, y)
      raw.set([r, g, b, a], y * row + 1 + x * 4)
    }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))])
}

/** The picture whose points say where they stand; `blue` says which picture it is. */
export const chart = (size: Size, blue: number): Buffer => png(size, (x, y) => [Math.round((x * 255) / (size.width - 1)), Math.round((y * 255) / (size.height - 1)), blue])

export function ffmpeg(args: string[], input?: Buffer): { out: Buffer; log: string } {
  const done = spawnSync(FFMPEG, ['-hide_banner', '-nostdin', '-y', ...args], { maxBuffer: 1 << 30, ...(input ? { input } : {}) })
  if (done.status !== 0) throw new Error(done.stderr.toString().slice(-600))
  return { out: done.stdout, log: done.stderr.toString() }
}

/** A film of pictures, each shown for a time, with the sound of a tone when asked: what a video service returns. */
export function film(pictures: readonly Buffer[], secondsEach: number, tone: number | null): Buffer {
  const dir = mkdtempSync(join(tmpdir(), 'ppd-film-'))
  try {
    pictures.forEach((picture, i) => writeFileSync(join(dir, `${i}.png`), picture))
    const out = join(dir, 'film.mp4')
    const total = pictures.length * secondsEach
    ffmpeg([
      '-framerate', String(1 / secondsEach), '-i', join(dir, '%d.png'), ...(tone === null ? [] : ['-f', 'lavfi', '-i', `sine=frequency=${tone}:sample_rate=48000:duration=${total}`, '-c:a', 'aac', '-shortest']),
      '-vf', 'fps=30,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'h264_videotoolbox', '-allow_sw', '1', '-b:v', '12M', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', out
    ])
    return readFileSync(out)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Spoken words, stood in for by a tone of a length; a WAV file with silence around it, as a voice service returns it. */
export function spoken(tone: number, seconds: number): Buffer {
  const rate = 24_000
  const quiet = Math.round(rate * 0.4)
  const samples = Math.round(rate * seconds)
  const data = Buffer.alloc((samples + quiet * 2) * 2)
  for (let i = 0; i < samples; i++) data.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * tone * i) / rate)), (i + quiet) * 2)
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + data.length, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(data.length, 40)
  return Buffer.concat([head, data])
}

/** What a file is made of, as the program lists it. */
export function streams(path: string): { video: string[]; audio: string[]; seconds: number; size: Size } {
  const log = spawnSync(FFMPEG, ['-hide_banner', '-i', path]).stderr.toString()
  const time = /Duration: (\d+):(\d+):(\d+\.\d+)/.exec(log)
  const size = /Video:.*?\b(\d{2,5})x(\d{2,5})\b/.exec(log)
  return {
    video: log.match(/Stream #.*Video:.*/g) ?? [],
    audio: log.match(/Stream #.*Audio:.*/g) ?? [],
    seconds: time ? Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]) : 0,
    size: { width: Number(size?.[1] ?? 0), height: Number(size?.[2] ?? 0) }
  }
}

export interface Frame extends Size {
  /** The colour around a point given in fractions of the frame, the mean of a few pixels. */
  at: (x: number, y: number) => Rgb
}

/** The frame shown at a moment, in the colours a player shows (BT.709, as every video of this size is read). */
export function frameAt(path: string, seconds: number): Frame {
  const { width, height } = streams(path).size
  const { out } = ffmpeg(['-v', 'error', '-ss', seconds.toFixed(3), '-i', path, '-frames:v', '1', '-vf', 'scale=in_color_matrix=bt709:in_range=tv:out_range=pc,format=rgb24', '-f', 'rawvideo', '-'])
  if (out.length !== width * height * 3) throw new Error(`There is no frame at ${seconds} s.`)
  return {
    width,
    height,
    at: (fx, fy) => {
      const cx = Math.min(width - 4, Math.max(3, Math.round(fx * (width - 1))))
      const cy = Math.min(height - 4, Math.max(3, Math.round(fy * (height - 1))))
      const sum: Rgb = [0, 0, 0]
      for (let y = cy - 3; y <= cy + 3; y++) for (let x = cx - 3; x <= cx + 3; x++) for (let c = 0; c < 3; c++) sum[c] = (sum[c] as number) + (out[(y * width + x) * 3 + c] as number)
      return sum.map((value) => value / 49) as Rgb
    }
  }
}

/** How strong a tone is in a part of the sound, from 0 to 1 of a full sine. */
export function toneIn(path: string, tone: number, from: number, to: number): number {
  const rate = 48_000
  const { out } = ffmpeg(['-v', 'error', '-i', path, '-vn', '-af', `atrim=${from}:${to}`, '-ac', '1', '-ar', String(rate), '-f', 's16le', '-'])
  const n = out.length / 2
  let re = 0
  let im = 0
  for (let i = 0; i < n; i++) {
    const value = out.readInt16LE(i * 2) / 32768
    re += value * Math.cos((2 * Math.PI * tone * i) / rate)
    im += value * Math.sin((2 * Math.PI * tone * i) / rate)
  }
  return n === 0 ? 0 : (2 * Math.hypot(re, im)) / n
}

/** How loud a part of the sound is, whatever is heard in it: 0 is silence. */
export function loudness(path: string, from: number, to: number): number {
  const { out } = ffmpeg(['-v', 'error', '-i', path, '-vn', '-af', `atrim=${from}:${to}`, '-ac', '1', '-ar', '48000', '-f', 's16le', '-'])
  let sum = 0
  for (let i = 0; i + 1 < out.length; i += 2) sum += (out.readInt16LE(i) / 32768) ** 2
  return out.length === 0 ? 0 : Math.sqrt(sum / (out.length / 2))
}

/** Which part of a `chart` a frame shows, in fractions of that picture, and the blue that says which picture it is. */
export function seen(frame: Frame): { x: number; y: number; width: number; height: number; blue: number } {
  const [left, right, low] = [frame.at(0.05, 0.05), frame.at(0.95, 0.05), frame.at(0.05, 0.85)]
  const width = (right[0] - left[0]) / 255 / 0.9
  const height = (low[1] - left[1]) / 255 / 0.8
  return { x: left[0] / 255 - 0.05 * width, y: left[1] / 255 - 0.05 * height, width, height, blue: left[2] }
}
