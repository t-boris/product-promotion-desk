// The recording of a visit to a website as a file (REQ-012, REQ-013): the kept pictures of the page become a video without sound, a retry goes on where
// the last visit stopped, and the owner cuts out what must not be in it. All of it is exact to a frame, on thirty frames a second.

import { rm, writeFile } from 'node:fs/promises'
import type { ReelTools, VisitFrame } from '../ports'
import { AssemblyError, FPS, runFfmpeg } from './assembly'

export interface Recorded {
  seconds: number
  width: number
  height: number
}

type Tools = Pick<ReelTools, 'ffmpeg' | 'run'>

/**
 * Constant quality instead of a number of bits: a page stands still most of the time and costs next to nothing then, and small text stays readable while
 * it scrolls. Measured on a page full of 11 to 13 px text, scrolled: the worst frame keeps 0.998 of its likeness (SSIM), and 0.97 at 16 Mbit/s.
 */
const ENCODE = ['-an', '-c:v', 'h264_videotoolbox', '-allow_sw', '1', '-profile:v', 'high', '-q:v', '65', '-bf', '0', '-g', String(FPS * 2), '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart']
const TO_VIDEO = 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1'

const place = (ms: number): number => Math.round((ms * FPS) / 1000)
const quoted = (path: string): string => `'${path.replace(/'/g, "'\\''")}'`

/** The size of a video and its length, counted in frames. */
async function measure(tools: Tools, path: string): Promise<Recorded & { frames: number }> {
  const log = await runFfmpeg(tools, ['-i', path, '-map', '0:v:0', '-c', 'copy', '-f', 'null', '-'])
  const frames = Number([...log.matchAll(/frame=\s*(\d+)/g)].at(-1)?.[1] ?? 0)
  const size = /Video:.*?\b(\d{2,5})x(\d{2,5})\b/.exec(log)
  if (!size || frames === 0) throw new AssemblyError('The recording is empty.')
  return { frames, seconds: frames / FPS, width: Number(size[1]), height: Number(size[2]) }
}

async function made(tools: Tools, path: string): Promise<Recorded> {
  const { seconds, width, height } = await measure(tools, path)
  return { seconds, width, height }
}

/** How many frames the pictures make: from the first to the last, which is shown for one. */
const framesOf = (frames: readonly VisitFrame[]): number => {
  const places = frames.map((frame) => place(frame.atMs))
  return places.reduce((a, b) => Math.max(a, b)) - places.reduce((a, b) => Math.min(a, b)) + 1
}

/** The pictures in their places at thirty frames a second, and not one frame more: ffmpeg would show the last one as long as the one before it. */
const steady = (frames: readonly VisitFrame[]): string => `fps=${FPS},trim=end_frame=${framesOf(frames)}`

/** The list of pictures ffmpeg reads, each shown until the next one. */
export function frameList(frames: readonly VisitFrame[]): string {
  const sorted = [...frames].sort((a, b) => a.atMs - b.atMs)
  const start = place(sorted[0]?.atMs ?? 0)
  const lines = ['ffconcat version 1.0']
  sorted.forEach((frame, i) => {
    // A recording begins with its first picture, wherever the clock stood when it came.
    const from = i === 0 ? start : place(frame.atMs)
    const next = sorted[i + 1]
    const length = next ? place(next.atMs) - from : 1
    if (length <= 0) return
    lines.push(`file ${quoted(frame.path)}`, `option framerate ${FPS}`)
    if (next) lines.push(`duration ${(length / FPS).toFixed(6)}`)
  })
  return `${lines.join('\n')}\n`
}

async function withList<T>(frames: readonly VisitFrame[], outPath: string, work: (list: string[]) => Promise<T>): Promise<T> {
  if (frames.length === 0) throw new AssemblyError('Nothing was recorded.')
  const list = `${outPath}.frames.txt`
  await writeFile(list, frameList(frames))
  try {
    return await work(['-f', 'concat', '-safe', '0', '-i', list])
  } finally {
    await rm(list, { force: true })
  }
}

/** What was recorded, as an H.264 video: thirty frames a second, no sound. */
export async function encodeRecording(tools: Tools, frames: readonly VisitFrame[], outPath: string): Promise<Recorded> {
  await withList(frames, outPath, (input) => runFfmpeg(tools, [...input, '-vf', `${steady(frames)},${TO_VIDEO}`, ...ENCODE, outPath]))
  return made(tools, outPath)
}

/** The recording so far and what was recorded after it, as one file. The one so far is left as it is. */
export async function appendRecording(tools: Tools, oldPath: string, frames: readonly VisitFrame[], outPath: string): Promise<Recorded> {
  const old = await measure(tools, oldPath)
  const same = `scale=${old.width}:${old.height}:out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1`
  await withList(frames, outPath, (input) =>
    runFfmpeg(tools, ['-i', oldPath, ...input, '-filter_complex', `[0:v]fps=${FPS},format=yuv420p,setsar=1[a];[1:v]${steady(frames)},${same}[b];[a][b]concat=n=2:v=1:a=0[v]`, '-map', '[v]', ...ENCODE, outPath])
  )
  return made(tools, outPath)
}

/** The recording without what is between two moments (in seconds): the frames of the fragment are not in the new file at all. The old file is left as it is. */
export async function cutRecording(tools: Tools, path: string, from: number, to: number, outPath: string): Promise<Recorded> {
  const old = await measure(tools, path)
  // Outwards to whole frames: a frame that shows any of the fragment goes.
  const first = Math.max(0, Math.floor(from * FPS + 1e-6))
  const after = Math.min(old.frames, Math.ceil(to * FPS - 1e-6))
  if (!(after > first)) throw new AssemblyError('Choose where the fragment begins and ends inside the recording.')
  if (first === 0 && after === old.frames) throw new AssemblyError('Nothing of the recording would be left.')
  await runFfmpeg(tools, ['-i', path, '-vf', `select='lt(n,${first})+gte(n,${after})',setpts=N/${FPS}/TB,format=yuv420p`, '-r', String(FPS), ...ENCODE, outPath])
  return made(tools, outPath)
}
