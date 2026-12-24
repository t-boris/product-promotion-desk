// Putting an AI video together on the owner's computer (REQ-015, DEC-103): every scene becomes a clip of the video's own size without sound, then the
// clips, the spoken words and the subtitles become one file. All of it is ffmpeg (resources/bin, our own LGPL build: the system's H.264 encoder, no
// text drawing, so a subtitle comes as a transparent picture). Nothing here is sent anywhere, and the pictures' content is never changed.

import { copyFile, mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { cropTo, type FrameMove } from '../../shared/reel'
import type { ReelTools } from '../ports'

export interface Size {
  width: number
  height: number
}

export const FPS = 30
const MAX_LOG = 2 * 1024 * 1024
/** How far a moving frame goes into a screenshot: a slow, calm movement. */
const ZOOM = 1.25
/** After the last word of a scene, before the next one begins. */
export const SPEECH_TAIL = 0.3
/** Speech may be hastened by this much to fit; more than that is heard. */
export const MAX_TEMPO = 1.15

export class AssemblyError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AssemblyError'
  }
}

const even = (value: number): number => Math.max(2, Math.round(value / 2) * 2)
const n = (value: number): string => String(Math.round(value * 10_000) / 10_000)

/** The bits per second a picture of this size needs to stay readable (a page of text with a moving frame). */
export const bitrateOf = (size: Size): string => `${Math.round((size.width * size.height * FPS * 0.16) / 1000)}k`

const encode = (size: Size): string[] => ['-c:v', 'h264_videotoolbox', '-allow_sw', '1', '-profile:v', 'high', '-b:v', bitrateOf(size), '-pix_fmt', 'yuv420p', '-r', String(FPS)]

export async function runFfmpeg(tools: Pick<ReelTools, 'ffmpeg' | 'run'>, args: string[], signal?: AbortSignal, timeoutMs = 10 * 60_000): Promise<string> {
  if (!tools.ffmpeg) throw new AssemblyError('A video can be put together only on a Mac with Apple silicon.')
  const result = await tools.run({ command: tools.ffmpeg, args: ['-hide_banner', '-nostdin', '-y', ...args], env: process.env, timeoutMs, signal, maxStdoutBytes: MAX_LOG })
  if (result.outcome === 'aborted') throw new AssemblyError('Putting the video together was stopped.')
  if (result.outcome === 'timeout') throw new AssemblyError('Putting the video together took too long.')
  if (result.outcome !== 'exited' || result.exitCode !== 0) {
    if (/No space left on device/i.test(result.stderr)) throw new AssemblyError('There is not enough space on the disk.')
    const line = result.stderr.trim().split('\n').at(-1) ?? ''
    throw new AssemblyError(line === '' ? 'The program that puts the video together failed.' : `The program that puts the video together failed: ${line.replace(/\/[^\s:]+\//g, '').slice(0, 200)}.`)
  }
  return result.stderr
}

/** The length of a file in seconds and, for a moving picture, its size, as ffmpeg reads them. */
export async function probe(tools: Pick<ReelTools, 'ffmpeg' | 'run'>, path: string): Promise<{ seconds: number; width: number; height: number }> {
  const log = await runFfmpeg(tools, ['-i', path, '-f', 'null', '-'])
  // The time of the last progress line is what was really read; the header of a streamed file may not say its length.
  const time = [...log.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)].at(-1) ?? /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(log)
  const size = /Video:.*?\b(\d{2,5})x(\d{2,5})\b/.exec(log)
  return { seconds: time ? Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]) : 0, width: size ? Number(size[1]) : 0, height: size ? Number(size[2]) : 0 }
}

/** Fills the frame and cuts what stands out: never a bar, never a stretched picture. */
const fill = (size: Size): string => `scale=${size.width}:${size.height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${size.width}:${size.height},setsar=1`

/** A clip of a moving picture (a scene of the video service, a fragment of the recording): cropped to the frame, exactly `seconds` long, without sound. */
export async function movingClip(tools: ReelTools, source: { path: string; from?: number }, seconds: number, size: Size, out: string, signal?: AbortSignal): Promise<void> {
  const filter = `fps=${FPS},${fill(size)},tpad=stop_mode=clone:stop_duration=${n(seconds)},trim=duration=${n(seconds)},setpts=PTS-STARTPTS`
  await runFfmpeg(tools, [...(source.from ? ['-ss', n(source.from)] : []), '-i', source.path, '-an', '-vf', filter, ...encode(size), '-t', n(seconds), out], signal)
}

/** Where the moving frame is on the picture at the start and at the end, as fractions of the picture. */
export function frameWay(picture: Size, size: Size, move: FrameMove, focus: { x: number; y: number }): { from: { x: number; y: number; width: number }; to: { x: number; y: number; width: number } } {
  const whole = cropTo(picture, size, focus)
  const near = (x: number, y: number): { x: number; y: number; width: number } => {
    const width = whole.width / ZOOM
    const height = whole.height / ZOOM
    const place = (at: number, part: number): number => Math.min(1 - part, Math.max(0, at - part / 2))
    return { x: place(x, width), y: place(y, height), width }
  }
  const far = { x: whole.x, y: whole.y, width: whole.width }
  // A pan crosses the picture through the point: as far as the picture goes on each side, at most half a frame.
  const across = { x: whole.width / ZOOM / 2, y: whole.height / ZOOM / 2 }
  if (move === 'in') return { from: far, to: near(focus.x, focus.y) }
  if (move === 'out') return { from: near(focus.x, focus.y), to: far }
  if (move === 'left') return { from: near(focus.x + across.x, focus.y), to: near(focus.x - across.x, focus.y) }
  if (move === 'right') return { from: near(focus.x - across.x, focus.y), to: near(focus.x + across.x, focus.y) }
  if (move === 'up') return { from: near(focus.x, focus.y + across.y), to: near(focus.x, focus.y - across.y) }
  return { from: near(focus.x, focus.y - across.y), to: near(focus.x, focus.y + across.y) }
}

/** A clip of a screenshot: the picture as it is, with the frame moving slowly over it. */
export async function stillClip(tools: ReelTools, picture: { path: string } & Size, way: { move: FrameMove; focus: { x: number; y: number } }, seconds: number, size: Size, out: string, signal?: AbortSignal): Promise<void> {
  const frames = Math.round(seconds * FPS)
  const { from, to } = frameWay(picture, size, way.move, way.focus)
  // The picture is first cut to the part the frame ever shows, in the frame's shape, and enlarged: zoompan moves by whole pixels of its input, so
  // a larger input makes the movement smooth.
  const box = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: 0, height: 0 }
  const heightOf = (width: number): number => (width * picture.width * size.height) / size.width / picture.height
  box.width = Math.max(from.x + from.width, to.x + to.width) - box.x
  box.height = Math.max(from.y + heightOf(from.width), to.y + heightOf(to.width)) - box.y
  const cut = { width: even(box.width * picture.width), height: even(box.height * picture.height) }
  const scale = Math.min(4, 8000 / Math.max(cut.width, cut.height))
  const big = { width: even(cut.width * scale), height: even(cut.height * scale) }
  // Smooth at both ends (cosine), from the first frame to the last.
  const t = `(1-cos(PI*on/${Math.max(1, frames - 1)}))/2`
  const between = (a: number, b: number): string => `(${n(a)}+(${n(b - a)})*${t})`
  const w = between((from.width / box.width) * big.width, (to.width / box.width) * big.width)
  const x = between(((from.x - box.x) / box.width) * big.width, ((to.x - box.x) / box.width) * big.width)
  const y = between(((from.y - box.y) / box.height) * big.height, ((to.y - box.y) / box.height) * big.height)
  const filter = [
    `crop=${Math.min(cut.width, picture.width)}:${Math.min(cut.height, picture.height)}:${Math.round(box.x * picture.width)}:${Math.round(box.y * picture.height)}`,
    `scale=${big.width}:${big.height}:flags=lanczos`,
    // zoompan's window is input/zoom in both directions, so the input is given the frame's shape by padding what is never shown.
    `pad=w='max(iw,ih*${size.width}/${size.height})':h='max(ih,iw*${size.height}/${size.width})'`,
    `zoompan=z='iw/${w}':x='${x}':y='${y}':d=${frames}:s=${size.width}x${size.height}:fps=${FPS}`,
    'setsar=1'
  ].join(',')
  await runFfmpeg(tools, ['-i', picture.path, '-an', '-vf', filter, '-frames:v', String(frames), ...encode(size), out], signal)
}

export interface AssemblyScene {
  clip: string
  seconds: number
  words: string
  /** The spoken words and how long they last. */
  voice: string
  voiceSeconds: number
}

/** The words of a scene cut into subtitles of a few words, each with its share of the time the words are spoken. */
export function subtitlesOf(words: string, seconds: number, maxChars: number): { text: string; from: number; to: number }[] {
  const parts: string[] = []
  let line = ''
  for (const word of words.trim().split(/\s+/)) {
    const longer = line ? `${line} ${word}` : word
    if (line && longer.length > maxChars) {
      parts.push(line)
      line = word
    } else line = longer
    // A sentence that ended is a good place to change the subtitle, once there is something in it.
    if (/[.!?…]$/.test(line) && line.length >= maxChars / 3) {
      parts.push(line)
      line = ''
    }
  }
  if (line) parts.push(line)
  // Time goes by the letters, with a little for the pause after a sentence.
  const weight = parts.map((part) => part.length + (/[.!?…]$/.test(part) ? 6 : /[,;:]$/.test(part) ? 3 : 1))
  const total = weight.reduce((sum, value) => sum + value, 0)
  let at = 0
  return parts.map((text, index) => {
    const from = at
    at += ((weight[index] ?? 0) / total) * seconds
    return { text, from, to: index === parts.length - 1 ? seconds : at }
  })
}

/** The most characters of one subtitle: two lines that are read at a glance, fewer in a narrow frame. */
export const subtitleChars = (size: Size): number => (size.width > size.height ? 80 : 52)

/** The finished file: the clips one after another, the words of each scene spoken from its beginning, the same words as subtitles, no music. */
export async function assemble(tools: ReelTools, scenes: readonly AssemblyScene[], size: Size, work: string, out: string, signal?: AbortSignal): Promise<{ seconds: number }> {
  await rm(work, { recursive: true, force: true })
  await mkdir(work, { recursive: true })
  try {
    const inputs: string[] = []
    const filters: string[] = []
    let index = 0
    const add = (...args: string[]): number => {
      inputs.push(...args)
      return index++
    }
    const clips = scenes.map((scene) => add('-i', scene.clip))
    const voices = scenes.map((scene) => add('-i', scene.voice))
    filters.push(`${clips.map((clip) => `[${clip}:v]`).join('')}concat=n=${clips.length}:v=1:a=0[v0]`)
    let shown = 'v0'
    let start = 0
    const spoken: string[] = []
    for (const [s, scene] of scenes.entries()) {
      for (const [k, line] of subtitlesOf(scene.words, scene.voiceSeconds, subtitleChars(size)).entries()) {
        const picture = join(work, `s${s}-${k}.png`)
        await writeFile(picture, await tools.subtitle(line.text, size))
        const input = add('-i', picture)
        const next = `v${input}`
        filters.push(`[${shown}][${input}:v]overlay=0:0:enable='between(t,${n(start + line.from)},${n(start + line.to - 0.001)})'[${next}]`)
        shown = next
      }
      // Every scene's sound is exactly as long as the scene, so a sound can never run into the next one or out of time.
      filters.push(`[${voices[s]}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration=${n(scene.seconds)},asetpts=PTS-STARTPTS[a${s}]`)
      spoken.push(`[a${s}]`)
      start += scene.seconds
    }
    filters.push(`${spoken.join('')}concat=n=${spoken.length}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[sound]`)
    const script = join(work, 'filter.txt')
    await writeFile(script, filters.join(';\n'))
    const made = join(work, 'video.mp4')
    await runFfmpeg(tools, [...inputs, '-/filter_complex', script, '-map', `[${shown}]`, '-map', '[sound]', ...encode(size), '-c:a', 'aac', '-b:a', '160k', '-t', n(start), '-movflags', '+faststart', made], signal)
    if ((await stat(made)).size === 0) throw new AssemblyError('The program that puts the video together made an empty file.')
    await copyFile(made, out)
    return { seconds: start }
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

/** The silence around spoken words taken off, and the words hastened a little when asked; a WAV file. Returns how long it is. */
export async function trimSpeech(tools: ReelTools, from: string, out: string, tempo = 1, signal?: AbortSignal): Promise<number> {
  const silence = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05'
  await runFfmpeg(tools, ['-i', from, '-af', `${silence},areverse,${silence},areverse${tempo > 1 ? `,atempo=${n(tempo)}` : ''}`, '-ac', '1', '-c:a', 'pcm_s16le', out], signal)
  return (await probe(tools, out)).seconds
}

/** How long each scene is once its words are spoken: never shorter than its words, and the whole never longer than `max`. Null when it cannot fit. */
export function timing(planned: readonly number[], spoken: readonly number[], max: number): { seconds: number[]; tempo: number } | null {
  const lengths = (tempo: number): number[] => planned.map((plan, i) => Math.max(plan, Math.ceil(((spoken[i] ?? 0) / tempo + SPEECH_TAIL) * 10) / 10))
  const sum = (list: readonly number[]): number => Math.round(list.reduce((all, value) => all + value, 0) * 10) / 10
  for (let tempo = 1; tempo <= MAX_TEMPO + 0.001; tempo += 0.05) {
    const seconds = lengths(tempo)
    let over = sum(seconds) - max
    if (over <= 0.001) return { seconds, tempo }
    // A scene that has more time than its words need gives it to the others.
    const least = planned.map((_, i) => Math.ceil(((spoken[i] ?? 0) / tempo + SPEECH_TAIL) * 10) / 10)
    if (sum(least) <= max) {
      for (let i = 0; i < seconds.length && over > 0.001; i++) {
        const give = Math.min(over, (seconds[i] ?? 0) - (least[i] ?? 0))
        seconds[i] = Math.round(((seconds[i] ?? 0) - give) * 10) / 10
        over -= give
      }
      return { seconds, tempo }
    }
  }
  return null
}
