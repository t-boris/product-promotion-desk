// The recording as a file, with the program itself: what must hold is counted in frames of the finished video, not in the arguments it was given.

import { existsSync } from 'node:fs'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runProcess } from '../../ai/process'
import type { VisitFrame } from '../ports'
import { appendRecording, cutRecording, encodeRecording, frameList } from './recording'

const ffmpeg = resolve('resources/bin/darwin-arm64/ffmpeg')
const here = process.platform === 'darwin' && process.arch === 'arm64' && existsSync(ffmpeg)
const tools = { ffmpeg, run: runProcess }
const WIDTH = 320
const HEIGHT = 240

let dir = ''
/** A picture whose grey says which one it is. */
const grey = (i: number): string => join(dir, `it's ${i}.jpg`)
const at = (place: number, i: number): VisitFrame => ({ path: grey(i), atMs: (place * 1000) / 30 })

/** Which picture every frame of the video shows. */
function shown(path: string): number[] {
  const { stdout } = spawnSync(ffmpeg, ['-v', 'error', '-i', path, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 28 })
  return Array.from({ length: stdout.length / (WIDTH * HEIGHT) }, (_, i) => Math.round(((stdout[i * WIDTH * HEIGHT + (WIDTH * HEIGHT) / 2] as number) - 20) / 20))
}

const times = (counts: [number, number][]): number[] => counts.flatMap(([i, count]) => Array<number>(count).fill(i))

describe('the list of pictures', () => {
  it('gives each picture the time until the next one and leaves out what has none', () => {
    const list = frameList([{ path: '/a.jpg', atMs: 0 }, { path: '/b.jpg', atMs: 100 }, { path: '/c.jpg', atMs: 100 }, { path: '/c.jpg', atMs: 1100 }])
    expect(list.match(/file .*/g)).toEqual(["file '/a.jpg'", "file '/c.jpg'", "file '/c.jpg'"])
    expect(list.match(/duration .*/g)).toEqual(['duration 0.100000', 'duration 1.000000'])
  })
})

describe.runIf(here)('the recording as a file', () => {
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ppd-recording-'))
    for (let i = 0; i < 10; i += 1) spawnSync(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${WIDTH}x${HEIGHT},format=gray,geq=lum=${20 + i * 20}`, '-frames:v', '1', '-q:v', '2', grey(i)])
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  it('shows every picture for exactly its time, still stretches included', async () => {
    const out = join(dir, 'a.mp4')
    expect(await encodeRecording(tools, [at(0, 0), at(1, 1), at(4, 2), at(154, 3), at(156, 3)], out)).toEqual({ seconds: 157 / 30, width: WIDTH, height: HEIGHT })
    expect(shown(out)).toEqual(times([[0, 1], [1, 3], [2, 150], [3, 3]]))
    expect((await readdir(dir)).filter((name) => name.endsWith('.txt'))).toEqual([])
  })

  it('begins with the first picture when that came a moment late', async () => {
    const out = join(dir, 'late.mp4')
    await encodeRecording(tools, [at(3, 5), at(10, 6)], out)
    expect(shown(out)).toEqual(times([[5, 7], [6, 1]]))
  })

  it('goes on with a retry without a gap', async () => {
    const first = join(dir, 'b1.mp4')
    const out = join(dir, 'b2.mp4')
    await encodeRecording(tools, [at(0, 1), at(9, 1)], first)
    expect((await appendRecording(tools, first, [at(0, 7), at(5, 8), at(9, 8)], out)).seconds).toBeCloseTo(20 / 30, 6)
    expect(shown(out)).toEqual(times([[1, 10], [7, 5], [8, 5]]))
  })

  it('leaves no frame of a fragment that was cut out', async () => {
    const whole = join(dir, 'c1.mp4')
    const out = join(dir, 'c2.mp4')
    await encodeRecording(tools, [at(0, 1), at(30, 9), at(60, 2), at(89, 2)], whole)
    expect((await cutRecording(tools, whole, 1, 2, out)).seconds).toBe(2)
    expect(shown(out)).toEqual(times([[1, 30], [2, 30]]))
    // Between two frames: the whole of both goes.
    await cutRecording(tools, whole, 0.99, 2.01, out)
    expect(shown(out)).toEqual(times([[1, 29], [2, 29]]))
    await cutRecording(tools, whole, 0, 2, out)
    expect(shown(out)).toEqual(times([[2, 30]]))
    await expect(cutRecording(tools, whole, 0, 3, out)).rejects.toThrow('Nothing of the recording')
    await expect(cutRecording(tools, whole, 2, 2, out)).rejects.toThrow('begins and ends')
  })

  it('says what is wrong instead of making an empty file', async () => {
    await expect(encodeRecording(tools, [], join(dir, 'd.mp4'))).rejects.toThrow('Nothing was recorded')
    await writeFile(join(dir, 'broken.jpg'), 'no picture')
    await expect(encodeRecording(tools, [{ path: join(dir, 'broken.jpg'), atMs: 0 }], join(dir, 'e.mp4'))).rejects.toThrow()
  })
})
