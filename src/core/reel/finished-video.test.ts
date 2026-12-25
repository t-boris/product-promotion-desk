// The finished video as its viewer gets it, made with the program the application ships: what every scene shows and which part of it, what is heard, when a
// subtitle stands on it, and what never gets into it. The pictures, films and sounds are made here (real-media.ts); nothing is sent anywhere.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { VisitRecorder } from '../../browser/visit-recorder'
import { shownPart, type Reel, type ReelShape } from '../../shared/reel'
import type { SubtitleDrawer } from '../ports'
import { stillClip } from './assembly'
import { PICTURE, animated, approved, finished, make, prepared, recording, reelWorld, screenshot, scripted, settled, type Captured, type ReelWorld } from './criteria-fixture'
import { CAN_RENDER, FFMPEG, chart, film, frameAt, loudness, png, realTools, seen, spoken, streams, toneIn, type Rgb, type Size } from './real-media'
import { encodeRecording } from './recording'

const TALL: Size = { width: 1080, height: 1920 }
const WIDE: Size = { width: 1920, height: 1080 }
/** The blue of a second of the recording, and of the screenshots. */
const second = (k: number): number => 20 + k * 15
const SHOT = [215, 235]

let folder = ''
const recordings = new Map<string, { bytes: Buffer; seconds: number; width: number; height: number }>()
/** Twelve seconds of a page whose colour changes every second. */
async function filmed(size: Size): Promise<NonNullable<Captured['recording']>> {
  const name = `${size.width}x${size.height}`
  const known = recordings.get(name)
  if (known) return known
  const frames = Array.from({ length: 12 }, (_, k) => {
    const path = join(folder, `${name}-${k}.png`)
    writeFileSync(path, chart(size, second(k)))
    return { path, atMs: k * 1000 }
  })
  const out = join(folder, `${name}.mp4`)
  const made = await encodeRecording(realTools, [...frames, { path: (frames[11] as { path: string }).path, atMs: 11_967 }], out)
  const one = { ...made, bytes: readFileSync(out) }
  recordings.set(name, one)
  return one
}
const material = async (size: Size, extra: Partial<Captured> = {}): Promise<Captured> => ({ shots: SHOT.map((blue) => ({ bytes: chart(size, blue), ...size })), recording: await filmed(size), ...extra })

/** A subtitle stands in for its words: a line from edge to edge at the very bottom, red and blue in turn, so that anything cut off would be missed. */
const LINES: Rgb[] = [[255, 0, 0], [0, 0, 255]]
function lines(): SubtitleDrawer {
  const drawn = new Map<string, Buffer>()
  let n = 0
  return async (_text, size) => {
    const [r, g, b] = LINES[n++ % 2] as Rgb
    const key = `${size.width}x${size.height}:${r}`
    const picture = drawn.get(key) ?? png(size, (_x, y) => [r, g, b, y >= size.height - 40 ? 255 : 0])
    drawn.set(key, picture)
    return picture
  }
}
/** The strength of a tone where the speech was hastened: `atempo` keeps the pitch. */
const toneAround = (path: string, tone: number, at: number): number => toneIn(path, tone, at, at + 0.2)
const near = (value: number, wanted: number, by: number): void => {
  expect(Math.abs(value - wanted), `${value} instead of ${wanted}`).toBeLessThanOrEqual(by)
}
const blueAt = (path: string, at: number): number => seen(frameAt(path, at)).blue
/** Whether a frame shows its picture as wide as it is high, and nothing but the picture: no bars, not pressed together. */
function whole(path: string, at: number, of: Size): ReturnType<typeof seen> {
  const frame = frameAt(path, at)
  const part = seen(frame)
  near(part.width, (part.height * of.height * frame.width) / frame.height / of.width, 0.03)
  for (const [x, y] of [[0, 0], [1, 0], [0, 0.9], [1, 0.9], [0.5, 0.5]] as const) {
    const [r, g, b] = frame.at(x, y)
    near(r / 255, part.x + x * part.width, 0.03)
    near(g / 255, part.y + y * part.height, 0.03)
    near(b, part.blue, 8)
  }
  return part
}

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'ppd-finished-'))
})
afterAll(() => rmSync(folder, { recursive: true, force: true }))

const TONES: Record<string, number> = { 'Words of scene 1.': 500, 'Words of scene 2.': 700, 'Words of scene 3.': 900 }
const MUSIC = 3000
const spoke = (words: string): Buffer => spoken(TONES[words] ?? 400, 1.5)

describe.runIf(CAN_RENDER)('a video of an animated scene, a screenshot and a part of the recording', { timeout: 240_000 }, () => {
  let reels: ReelWorld
  let reel: Reel
  let path = ''
  let site: Captured
  const scenes = (): string[] => (reel.script?.scenes ?? []).map((scene) => scene.id)
  beforeAll(async () => {
    reels = reelWorld({ real: realTools, subtitle: lines() })
    reels.play.say = spoke
    const service = film([210, 230, 250].map((blue) => chart({ width: 720, height: 1280 }, blue)), 1, MUSIC)
    const other = film([90, 110, 130].map((blue) => chart({ width: 720, height: 1280 }, blue)), 1, MUSIC)
    // The words the owner asks a scene to be changed with reach the service in the direction.
    let asked = 0
    reels.play.film = () => (asked++ === 0 ? service : other)
    await reels.keys()
    site = await material(TALL)
    const { id } = await scripted(reels, [animated(1), screenshot(2, 1), recording(3, 4, 7)], { material: site })
    const accepted = await reels.call('reels.script.accept', { id })
    // The person of the animated scene is the owner's own picture.
    const source = join(reels.dataDir, 'anna.png')
    writeFileSync(source, readFileSync(PICTURE))
    const media = await reels.call('media.addPath', { productId: reels.world.product.id, path: source, origin: 'picked' })
    await reels.call('reels.visuals.update', { id, visualId: accepted.visuals[0]?.id as string, source: 'own', mediaId: media.id, person: 'no' })
    await prepared(reels, id)
    await approved(reels, id)
    reel = await make(reels, id)
    path = await finished(reels, reel)
  }, 240_000)
  afterAll(() => reels.close())

  it('is one film of the chosen size with one sound, as long as its scenes', () => {
    const made = streams(path)
    expect([made.video.length, made.audio.length, made.size]).toEqual([1, 1, TALL])
    near(made.seconds, 9, 0.1)
    expect(made.video[0]).toContain('h264')
    expect(reel.video).toMatchObject({ ...TALL, siteOnly: false })
  })

  it('shows the scenes in the order of the script, each from its own material', () => {
    // The film of the service moves; the page of the screenshot and the seconds of the recording are the approved ones.
    for (const [at, blue] of [[0.5, 210], [1.5, 230], [2.5, 250], [3.2, SHOT[0]], [5.8, SHOT[0]], [6.5, second(4)], [7.5, second(5)], [8.5, second(6)]] as const) near(blueAt(path, at), blue, 8)
    for (const at of [0.5, 4.5, 6.5]) whole(path, at, TALL)
    // The recording is the film itself: all of its picture, standing where it stood.
    for (const at of [6.2, 8.8]) expect(whole(path, at, TALL)).toMatchObject({ width: expect.closeTo(1, 1), height: expect.closeTo(1, 1) })
  })

  it('changes nothing in the screenshot but the frame that moves over it', () => {
    const parts = [3.03, 3.8, 4.5, 5.2, 5.95].map((at) => whole(path, at, TALL))
    near((parts[0] as { width: number }).width, 1, 0.03)
    near((parts[4] as { width: number }).width, 0.8, 0.03)
    for (let i = 1; i < parts.length; i++) expect((parts[i] as { width: number }).width).toBeLessThan((parts[i - 1] as { width: number }).width)
    // The point it comes closer to stays in the middle.
    for (const part of parts) near(part.x + part.width / 2, 0.5, 0.02)
  })

  it('sends the service only the pictures of the animated scene, the owner\'s own among them, and never replaces that scene by a still', () => {
    expect(reels.orders()).toHaveLength(1)
    const pictures = reels.orders()[0]?.pictures ?? []
    expect(pictures).toHaveLength(2)
    expect(pictures[0]).toBe(readFileSync(PICTURE).toString('base64'))
    const everything = reels.sent.map((request) => JSON.stringify(request.json ?? '')).join()
    for (const shot of site.shots) expect(everything).not.toContain(shot.bytes.toString('base64').slice(0, 400))
    expect(everything).not.toContain((site.recording as { bytes: Buffer }).bytes.toString('base64').slice(0, 400))
  })

  it('speaks the words of each scene in full during that scene, and lets nothing else be heard', () => {
    for (const [i, tone] of [500, 700, 900].entries()) {
      for (const at of [0.1, 0.7, 1.25]) expect(toneIn(path, tone, i * 3 + at, i * 3 + at + 0.2), `scene ${i + 1} at ${at}`).toBeGreaterThan(0.05)
      for (const [from, to] of [[0, i * 3], [i * 3 + 1.8, 9]] as const) if (to > from) expect(toneIn(path, tone, from, to)).toBeLessThan(0.002)
      // After the words there is silence: no music, and none of the sound the service gave its film.
      expect(loudness(path, i * 3 + 1.9, i * 3 + 2.9)).toBeLessThan(0.001)
    }
    expect(toneIn(path, MUSIC, 0, 3)).toBeLessThan(0.001)
  })

  it('shows the spoken words as subtitles while they are heard, whole from edge to edge', () => {
    expect(reels.subtitles.map((line) => line.text)).toEqual(reels.spokenWords())
    expect(reels.subtitles.every((line) => line.size.width === 1080 && line.size.height === 1920)).toBe(true)
    for (let i = 0; i < 3; i++) {
      for (const x of [0, 0.5, 1]) for (const at of [0.1, 1.3]) {
        const colour = frameAt(path, i * 3 + at).at(x, 0.99)
        ;(LINES[i % 2] as Rgb).forEach((value, c) => near(colour[c] as number, value, 12))
      }
      // The line is gone once the words were said (it has no green in it, the bottom of every picture is full of it).
      expect(frameAt(path, i * 3 + 2.5).at(0.5, 0.99)[1]).toBeGreaterThan(200)
    }
  })

  it('is put together by the program of the application alone', () => {
    expect(new Set(reels.commands)).toEqual(new Set([FFMPEG]))
    expect(readFileSync('electron-builder.yml', 'utf8')).toMatch(/from: resources\/bin\/darwin-arm64[\s\S]*- ffmpeg/)
  })

  it('shows another part of the recording when that scene is made again; the version before stays, and the rest does not change', async () => {
    const id = scenes()[2] as string
    const sent = reels.sent.length
    await reels.call('reels.redoLocal', { id: reel.id, sceneId: id, from: 8, to: 11 })
    const compare = await settled(reels, reel.id)
    expect(compare.redo?.state).toBe('compare')
    const [before, after] = [compare.redo?.previousTakeId as string, compare.redo?.newTakeId as string]
    const played = async (takeId: string): Promise<string> => {
      const file = join(folder, `${takeId}.mp4`)
      writeFileSync(file, Buffer.from((await reels.call('reels.read', { id: reel.id, file: { kind: 'take', takeId }, offset: 0 })).base64, 'base64'))
      return file
    }
    near(blueAt(await played(before), 0.5), second(4), 8)
    near(blueAt(await played(after), 0.5), second(8), 8)

    // Not liked: the version before stays in the video as it is.
    const kept = await reels.call('reels.chooseTake', { id: reel.id, sceneId: id, takeId: before })
    expect(kept.current[id]).toBe(before)
    expect(kept.video?.mediaId).toBe(reel.video?.mediaId)

    await reels.call('reels.chooseTake', { id: reel.id, sceneId: id, takeId: after })
    const done = await settled(reels, reel.id)
    const next = await finished(reels, done)
    near(streams(next).seconds, 9, 0.1)
    for (const [at, blue] of [[0.5, 210], [2.5, 250], [4.5, SHOT[0]], [6.5, second(8)], [8.5, second(10)]] as const) near(blueAt(next, at), blue, 8)
    for (const [i, tone] of [500, 700, 900].entries()) expect(toneIn(next, tone, i * 3 + 0.1, i * 3 + 1.4)).toBeGreaterThan(0.05)
    expect(frameAt(next, 6.7).at(0.5, 0.99)[1]).toBeLessThan(12)
    expect(reels.sent).toHaveLength(sent)

    // The version before can still be taken back.
    await reels.call('reels.chooseTake', { id: reel.id, sceneId: id, takeId: before })
    near(blueAt(await finished(reels, await settled(reels, reel.id)), 6.5), second(4), 8)
    expect(reels.sent).toHaveLength(sent)
  })

  it('shows the same screenshot with another movement when that scene is made again', async () => {
    const id = scenes()[1] as string
    const sent = reels.sent.length
    await reels.call('reels.redoLocal', { id: reel.id, sceneId: id, move: 'left' })
    const compare = await settled(reels, reel.id)
    await reels.call('reels.chooseTake', { id: reel.id, sceneId: id, takeId: compare.redo?.newTakeId as string })
    const next = await finished(reels, await settled(reels, reel.id))
    const [start, stop] = [whole(next, 3.03, TALL), whole(next, 5.95, TALL)]
    near(start.blue, SHOT[0] as number, 8)
    near(stop.blue, SHOT[0] as number, 8)
    expect(start.x).toBeGreaterThan(stop.x + 0.1)
    near(start.y, stop.y, 0.02)
    for (const [at, blue] of [[0.5, 210], [2.5, 250], [6.5, second(4)], [8.5, second(6)]] as const) near(blueAt(next, at), blue, 8)
    expect(reels.sent).toHaveLength(sent)
  })

  it('takes the new film of one animated scene and keeps the others', async () => {
    const id = scenes()[0] as string
    const compare = await make(reels, reel.id, { kind: 'scene', sceneId: id, remark: 'She smiles' })
    expect(reels.orders()).toHaveLength(2)
    await reels.call('reels.chooseTake', { id: reel.id, sceneId: id, takeId: compare.redo?.newTakeId as string })
    const next = await finished(reels, await settled(reels, reel.id))
    for (const [at, blue] of [[0.5, 90], [2.5, 130], [4.5, SHOT[0]], [6.5, second(4)], [8.5, second(6)]] as const) near(blueAt(next, at), blue, 8)
    for (const [i, tone] of [500, 700, 900].entries()) expect(toneIn(next, tone, i * 3 + 0.1, i * 3 + 1.4)).toBeGreaterThan(0.05)
    expect(reels.spokenWords()).toHaveLength(3)
  })

  it('is cut to another shape from what is there, with nothing stretched, no bars and nothing paid', async () => {
    const orders = reels.orders().length
    await reels.call('reels.shape', { id: reel.id, shape: '4:5' })
    await approved(reels, reel.id)
    const done = await make(reels, reel.id)
    const next = await finished(reels, done)
    expect(streams(next).size).toEqual({ width: 1080, height: 1350 })
    for (const at of [0.5, 4.5, 7.5]) whole(next, at, TALL)
    // The middle of the film and of the recording: 1350 of 1920 lines.
    for (const at of [0.5, 7.5]) {
      const part = seen(frameAt(next, at))
      near(part.height, 0.703, 0.02)
      near(part.y, 0.148, 0.02)
    }
    expect(reels.orders()).toHaveLength(orders)
  })
})

describe.runIf(CAN_RENDER)('a video of the site alone', { timeout: 240_000 }, () => {
  let reels: ReelWorld
  beforeAll(async () => {
    reels = reelWorld({ real: realTools, subtitle: lines() })
    reels.play.say = () => spoken(500, 1.2)
    // Only the voice has a key: the video service is not even chosen.
    await reels.keys('voice')
  })
  afterAll(() => reels.close())

  it('is made of a recording kept from a stopped visit, without the fragment that was cut out', async () => {
    const { id } = await scripted(reels, [recording(1, 4, 8, { seconds: 4 })], { material: await material(TALL, { stopped: true }) })
    await reels.call('reels.script.accept', { id })
    await approved(reels, id)
    const old = reels.store().path(id, reels.store().get(id).doc.own.recording as string)
    // Two seconds of personal data in the middle of what the scene shows.
    const cut = await reels.call('reels.recording.cut', { id, from: 5, to: 7 })
    expect(cut.approval.state).toBe('stale')
    expect(cut.visuals[0]?.approvedAt).toBeNull()
    expect(existsSync(old)).toBe(false)
    await expect(make(reels, id)).rejects.toThrow('Approve the script and the visuals first')
    await approved(reels, id)
    const done = await make(reels, id)
    expect(done.script?.basis).toBe('site_partial')
    expect(done.video).toMatchObject({ siteOnly: true, seconds: 4 })
    const path = await finished(reels, done)
    near(streams(path).seconds, 4, 0.1)
    const shown = Array.from({ length: 19 }, (_, i) => Math.round((blueAt(path, 0.1 + i * 0.2) - 20) / 15))
    expect([...new Set(shown)]).toEqual([4, 7, 8, 9])
    expect(reels.orders()).toHaveLength(0)
  })

  it.each<[ReelShape, ReelShape, Size, { x: number; y: number; width: number; height: number }]>([
    ['9:16', '16:9', TALL, { x: 0, y: 0.342, width: 1, height: 0.316 }],
    ['16:9', '1:1', WIDE, { x: 0.219, y: 0, width: 0.5625, height: 1 }],
    ['16:9', '9:16', WIDE, { x: 0.342, y: 0, width: 0.316, height: 1 }]
  ])('captured in %s and kept for %s shows the middle of it, or the part around the point that matters', async (from, to, size, middle) => {
    const visits = reels.browserVisits()
    const { id, script } = await scripted(reels, [screenshot(1, 1, { seconds: 2 }), recording(2, 3, 5, { seconds: 2 }), screenshot(3, 2, { seconds: 2, focus: { x: 1, y: 1 }, move: 'out' })], { material: await material(size, { shape: from }) })
    await reels.call('reels.script.accept', { id })
    await approved(reels, id)
    const other = await reels.call('reels.shape', { id, shape: to })
    // The material and the script stay; the site is not visited again, and every picture is approved anew.
    expect(other.script?.scenes).toEqual(script?.scenes)
    expect(other.visit?.recording?.removed).toBe(false)
    expect(other.visuals.every((visual) => visual.approvedAt === null)).toBe(true)
    await approved(reels, id)
    const path = await finished(reels, await make(reels, id))
    const frame = { '16:9': WIDE, '9:16': TALL, '1:1': { width: 1080, height: 1080 }, '4:5': { width: 1080, height: 1350 } }[to]
    expect(streams(path).size).toEqual(frame)
    near(streams(path).seconds, 6, 0.1)
    for (const at of [0.03, 1, 1.9, 2.5, 3.5, 4.1, 5, 5.95]) whole(path, at, size)
    const [first, filmed, last] = [seen(frameAt(path, 0.03)), seen(frameAt(path, 2.5)), seen(frameAt(path, 5.95))]
    ;[SHOT[0] as number, second(3), SHOT[1] as number].forEach((blue, i) => near(([first, filmed, last][i] as { blue: number }).blue, blue, 8))
    for (const part of [first, filmed]) for (const side of ['x', 'y', 'width', 'height'] as const) near(part[side], middle[side], 0.025)
    near(last.x + last.width, 1, 0.025)
    near(last.y + last.height, 1, 0.025)
    expect(reels.orders()).toHaveLength(0)
    expect(reels.browserVisits()).toBe(visits)
  })

  it('never lasts longer than 30 seconds, and still says every word in full', async () => {
    reels.play.say = (words) => spoken(TONES[words] ?? 400, 10.2)
    const { id } = await scripted(reels, [recording(1, 0, 10, { seconds: 10 }), screenshot(2, 1, { seconds: 10 }), recording(3, 1, 11, { seconds: 10 })], { material: await material(TALL) })
    await reels.call('reels.script.accept', { id })
    await approved(reels, id)
    const path = await finished(reels, await make(reels, id))
    const { seconds } = streams(path)
    expect(seconds).toBeLessThanOrEqual(30.05)
    near(seconds, 30, 0.1)
    // Spoken a little faster, each word stays inside its own scene.
    for (const [i, tone] of [500, 700, 900].entries()) {
      for (const at of [0.2, 5, 9.2]) expect(toneAround(path, tone, i * 10 + at), `scene ${i + 1} at ${at}`).toBeGreaterThan(0.05)
      for (const other of [0, 1, 2]) if (other !== i) expect(toneAround(path, tone, other * 10 + 5)).toBeLessThan(0.005)
    }
  })

  it.each(['up', 'down', 'in'] as const)('shows of a cropped screenshot exactly the part the owner was told stays, when the frame goes %s', async (move) => {
    const picture = join(folder, `crossed-${move}.png`)
    writeFileSync(picture, chart(TALL, 200))
    const out = join(folder, `crossed-${move}.mp4`)
    const focus = { x: 0.5, y: 0.4 }
    await stillClip({ ...realTools, subtitle: lines() }, { path: picture, ...TALL }, { move, focus }, { seconds: 2, size: WIDE, out })
    const ends = [0.02, 1.95].map((at) => seen(frameAt(out, at)))
    const told = shownPart(TALL, WIDE, move, focus)
    near(Math.min(...ends.map((part) => part.y)), told.y, 0.02)
    near(Math.max(...ends.map((part) => part.y + part.height)), told.y + told.height, 0.02)
    near(Math.min(...ends.map((part) => part.x)), told.x, 0.02)
    near(Math.max(...ends.map((part) => part.x + part.width)), told.x + told.width, 0.02)
  })

  it('has no frame of a password being typed: such a page is in no recording, so no scene can show it', async () => {
    // The page as the camera of a visit gets it: a picture four times a second, looked at in between; from the third to the fifth second a password is typed.
    const dir = join(folder, 'signin')
    mkdirSync(dir)
    let now = 0
    const secret = png(TALL, () => [255, 0, 0])
    const pages = Array.from({ length: 6 }, (_, k) => chart(TALL, second(k)))
    const camera = new VisitRecorder(dir, () => camera.picture(pictureAt(), now), undefined, () => now)
    const typed = (): boolean => now >= 2000 && now < 4000
    const pictureAt = (): string => (typed() ? secret : (pages[Math.floor(now / 1000)] as Buffer)).toString('base64')
    camera.start()
    for (now = 0; now < 6000; now += 125) {
      if (now % 250 === 0) camera.picture(pictureAt(), now)
      else camera.checked({ state: typed() ? 'password' : 'clear', painted: true, startedAt: now, endedAt: now })
    }
    camera.pause()
    await camera.written()
    const out = join(folder, 'signin.mp4')
    const made = await encodeRecording(realTools, camera.frames(), out)
    expect(made.seconds).toBeGreaterThan(2)
    const { id } = await scripted(reels, [recording(1, 0, 2, { seconds: 2 })], { material: { shots: [], recording: { ...made, bytes: readFileSync(out) } } })
    await reels.call('reels.script.accept', { id })
    await approved(reels, id)
    const path = await finished(reels, await make(reels, id))
    const shown = Array.from({ length: 20 }, (_, i) => frameAt(path, 0.02 + i * 0.1))
    // What was seen before and after the typing is there, and not one frame between.
    expect([...new Set(shown.map((frame) => Math.round((seen(frame).blue - 20) / 15)))]).toEqual([0, 1, 4, 5])
    for (const frame of shown) expect(frame.at(0.95, 0.85)[1]).toBeGreaterThan(200)
  })
})
