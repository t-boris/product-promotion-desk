import { mkdtemp, open as openFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { mp4Box as box, mp4Tkhd } from '../testing/fakes'
import { moovVideoSize, videoSize, webmVideoSize } from './video-size'

/** A box whose size is written in the 64-bit form (size 1, then eight bytes), as a file over 4 GB writes its `mdat`. */
const box64 = (type: string, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts)
  const head = Buffer.alloc(16)
  head.writeUInt32BE(1, 0)
  head.write(type, 4, 'latin1')
  head.writeBigUInt64BE(BigInt(body.length + 16), 8)
  return Buffer.concat([head, body])
}
/** A box that runs to the end of what holds it (size 0), as a last box may. */
const boxToEnd = (type: string, ...parts: Buffer[]): Buffer => {
  const head = Buffer.alloc(8)
  head.write(type, 4, 'latin1')
  return Buffer.concat([head, ...parts])
}

const ONE = 0x00010000
const MINUS_ONE = -0x00010000
/** A track header (version 0 or 1) with a matrix (a, b, c, d) and a width and height in pixels. */
const tkhd = mp4Tkhd
const hdlr = (handler: string): Buffer => box('hdlr', Buffer.alloc(8), Buffer.from(handler, 'latin1'), Buffer.alloc(12))
const trak = (header: Buffer, handler?: string): Buffer => box('trak', header, ...(handler ? [box('mdia', hdlr(handler))] : []))
const moov = (...traks: Buffer[]): Buffer => box('moov', box('mvhd', Buffer.alloc(100)), ...traks)

describe('the size of an MP4 or MOV video from its moov box', () => {
  it('reads the video track and leaves the sound track (which has no picture) aside', () => {
    expect(moovVideoSize(moov(trak(tkhd(0, 0), 'soun'), trak(tkhd(1080, 1920), 'vide')))).toEqual({ width: 1080, height: 1920 })
  })

  it('turns a phone video filmed upright: stored 1920 × 1080 with a quarter turn is shown 1080 × 1920', () => {
    expect(moovVideoSize(moov(trak(tkhd(1920, 1080, [0, ONE, MINUS_ONE, 0]), 'vide')))).toEqual({ width: 1080, height: 1920 })
    // Turned half way round, it keeps its shape.
    expect(moovVideoSize(moov(trak(tkhd(1920, 1080, [MINUS_ONE, 0, 0, MINUS_ONE]), 'vide')))).toEqual({ width: 1920, height: 1080 })
  })

  it('reads a version 1 track header (64-bit times)', () => {
    expect(moovVideoSize(moov(trak(tkhd(1280, 720, undefined, 1), 'vide')))).toEqual({ width: 1280, height: 720 })
  })

  it('takes a track with a picture size when no track names its handler, and none that names another one', () => {
    expect(moovVideoSize(moov(trak(tkhd(720, 720))))).toEqual({ width: 720, height: 720 })
    expect(moovVideoSize(moov(trak(tkhd(640, 480), 'text')))).toBeNull()
  })

  it('reads boxes whose size is written in the 64-bit form, and a last box that runs to the end', () => {
    expect(moovVideoSize(box('moov', box64('trak', tkhd(1080, 1920), box('mdia', hdlr('vide')))))).toEqual({ width: 1080, height: 1920 })
    expect(moovVideoSize(box('moov', boxToEnd('trak', tkhd(720, 1280), box('mdia', hdlr('vide')))))).toEqual({ width: 720, height: 1280 })
  })

  it('takes the track that names itself a video before an earlier one that names nothing', () => {
    expect(moovVideoSize(moov(trak(tkhd(320, 240)), trak(tkhd(1080, 1920), 'vide')))).toEqual({ width: 1080, height: 1920 })
  })

  it('looks at a bounded number of boxes, so a box made of millions of tiny boxes is not read through', () => {
    const tiny = Buffer.alloc(8 * 200_000)
    for (let at = 0; at < tiny.length; at += 8) {
      tiny.writeUInt32BE(8, at)
      tiny.write('free', at + 4, 'latin1')
    }
    expect(moovVideoSize(box('moov', tiny, trak(tkhd(1080, 1920), 'vide')))).toBeNull()
  })

  it('says nothing for a cut box or a track with no size', () => {
    const whole = moov(trak(tkhd(1080, 1920), 'vide'))
    expect(moovVideoSize(whole.subarray(0, whole.length - 30))).toBeNull()
    expect(moovVideoSize(moov(trak(tkhd(0, 0), 'vide')))).toBeNull()
    expect(moovVideoSize(Buffer.alloc(0))).toBeNull()
  })
})

/** An EBML element: its id as written (marker included) and a body, with the body's size in one byte (enough for a test) or as "unknown". */
const el = (id: number, body: Buffer, unknownSize = false): Buffer => {
  const idBytes: number[] = []
  for (let v = id; v > 0; v = Math.floor(v / 256)) idBytes.unshift(v % 256)
  const size = unknownSize ? Buffer.from([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]) : Buffer.from([0x80 | body.length])
  return Buffer.concat([Buffer.from(idBytes), size, body])
}
const num = (id: number, value: number): Buffer => el(id, Buffer.from([value >> 8, value & 0xff]))
const webm = (video: Buffer, segmentSizeUnknown = false): Buffer =>
  Buffer.concat([
    el(0x1a45dfa3, Buffer.from([0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d])),
    el(0x18538067, Buffer.concat([el(0x1549a966, num(0x2ad7b1, 1000)), el(0x1654ae6b, el(0xae, Buffer.concat([num(0x83, 1), el(0xe0, video)])))]), segmentSizeUnknown)
  ])

describe('the size of a WebM video from its first bytes', () => {
  it('reads the pixel width and height of the video track', () => {
    expect(webmVideoSize(webm(Buffer.concat([num(0xb0, 720), num(0xba, 1280)])))).toEqual({ width: 720, height: 1280 })
  })

  it('prefers the display size in pixels, and reads a segment whose size is not known', () => {
    const video = Buffer.concat([num(0xb0, 1440), num(0xba, 1080), num(0x54b0, 1920), num(0x54ba, 1080)])
    expect(webmVideoSize(webm(video, true))).toEqual({ width: 1920, height: 1080 })
  })

  it('keeps the coded size when the display size is given in other units (a shape, not pixels)', () => {
    const video = Buffer.concat([num(0xb0, 640), num(0xba, 480), num(0x54b0, 16), num(0x54ba, 9), num(0x54b2, 3)])
    expect(webmVideoSize(webm(video))).toEqual({ width: 640, height: 480 })
  })

  it('reads on through a Segment whose size is written as unknown in one byte, past an element it does not need', () => {
    const tracks = el(0x1654ae6b, el(0xae, el(0xe0, Buffer.concat([num(0xb0, 720), num(0xba, 1280)]))))
    const voidOf200 = Buffer.concat([Buffer.from([0xec, 0x40, 200]), Buffer.alloc(200)])
    const segment = Buffer.concat([Buffer.from([0x18, 0x53, 0x80, 0x67, 0xff]), voidOf200, tracks])
    expect(webmVideoSize(segment)).toEqual({ width: 720, height: 1280 })
  })

  it('stops at an element of unknown size that is not one it walks into (it cannot tell where the next one begins)', () => {
    const tracks = el(0x1654ae6b, el(0xae, el(0xe0, Buffer.concat([num(0xb0, 720), num(0xba, 1280)]))))
    // An Info element whose size says "unknown" (0xFF, a 127 when read as a number), then exactly 127 bytes before the tracks.
    const info = Buffer.concat([Buffer.from([0x15, 0x49, 0xa9, 0x66, 0xff]), Buffer.alloc(127)])
    expect(webmVideoSize(el(0x18538067, Buffer.concat([info, tracks]), true))).toBeNull()
  })

  it('looks at a bounded number of elements on one level', () => {
    const tracks = el(0x1654ae6b, el(0xae, el(0xe0, Buffer.concat([num(0xb0, 720), num(0xba, 1280)]))))
    const voids = Buffer.concat(Array.from({ length: 2000 }, () => Buffer.from([0xec, 0x80])))
    expect(webmVideoSize(el(0x18538067, Buffer.concat([voids, tracks]), true))).toBeNull()
  })

  it('stops at the first cluster of frames: the tracks are described before it', () => {
    const cluster = el(0x1f43b675, Buffer.alloc(4))
    const tracks = el(0x1654ae6b, el(0xae, el(0xe0, Buffer.concat([num(0xb0, 720), num(0xba, 1280)]))))
    expect(webmVideoSize(el(0x18538067, Buffer.concat([cluster, tracks])))).toBeNull()
  })

  it('does not follow elements nested deeper than a header goes', () => {
    let nested = el(0xe0, Buffer.concat([num(0xb0, 720), num(0xba, 1280)]))
    for (let i = 0; i < 20; i += 1) nested = el(0xae, nested)
    expect(webmVideoSize(el(0x18538067, el(0x1654ae6b, nested)))).toBeNull()
  })

  it('says nothing for bytes that are not a WebM header', () => {
    expect(webmVideoSize(Buffer.from('not a video at all'))).toBeNull()
    expect(webmVideoSize(Buffer.alloc(0))).toBeNull()
  })
})

describe('the size of a video file', () => {
  let folder = ''
  afterEach(async () => {
    if (folder) await rm(folder, { recursive: true, force: true })
    folder = ''
  })
  const file = async (name: string, bytes: Buffer): Promise<string> => {
    folder ||= await mkdtemp(join(tmpdir(), 'ppd-video-size-'))
    const path = join(folder, name)
    await writeFile(path, bytes)
    return path
  }
  const ftyp = box('ftyp', Buffer.from('isom\0\0\0\0isom', 'latin1'))

  it('finds the moov box after the frames, as a file not prepared for streaming has it', async () => {
    const path = await file('end.mp4', Buffer.concat([ftyp, box('mdat', Buffer.alloc(5000)), moov(trak(tkhd(1080, 1920), 'vide'))]))
    expect(await videoSize(path, 'video/mp4')).toEqual({ width: 1080, height: 1920 })
  })

  it('reads a QuickTime file the same way, and a WebM file by its first bytes', async () => {
    expect(await videoSize(await file('a.mov', Buffer.concat([ftyp, moov(trak(tkhd(1920, 1080), 'vide'))])), 'video/quicktime')).toEqual({ width: 1920, height: 1080 })
    expect(await videoSize(await file('a.webm', webm(Buffer.concat([num(0xb0, 1080), num(0xba, 1080)]))), 'video/webm')).toEqual({ width: 1080, height: 1080 })
  })

  it('reads a moov box after a 64-bit mdat, and a moov box whose own size is 64-bit', async () => {
    const after = await file('big.mp4', Buffer.concat([ftyp, box64('mdat', Buffer.alloc(100)), moov(trak(tkhd(1080, 1920), 'vide'))]))
    expect(await videoSize(after, 'video/mp4')).toEqual({ width: 1080, height: 1920 })
    const own = await file('own.mp4', Buffer.concat([ftyp, box64('moov', box('mvhd', Buffer.alloc(100)), trak(tkhd(1920, 1080), 'vide'))]))
    expect(await videoSize(own, 'video/mp4')).toEqual({ width: 1920, height: 1080 })
  })

  it('reads a last moov box that runs to the end of the file, and looks at a bounded number of boxes before it', async () => {
    const last = await file('last.mp4', Buffer.concat([ftyp, boxToEnd('moov', box('mvhd', Buffer.alloc(100)), trak(tkhd(1080, 1920), 'vide'))]))
    expect(await videoSize(last, 'video/mp4')).toEqual({ width: 1080, height: 1920 })
    const free = Buffer.concat(Array.from({ length: 2000 }, () => box('free')))
    const far = await file('far.mp4', Buffer.concat([ftyp, free, moov(trak(tkhd(1080, 1920), 'vide'))]))
    expect(await videoSize(far, 'video/mp4')).toBeNull()
  })

  it('does not read a moov box larger than a header is (64 MiB)', async () => {
    // A moov box that says it is 64 MiB and 16 bytes long and begins with a real video track: read whole, it would give a size.
    const path = await file('huge.mp4', Buffer.concat([ftyp, Buffer.from([0x04, 0x00, 0x00, 0x10]), Buffer.from('moov', 'latin1'), trak(tkhd(1080, 1920), 'vide')]))
    // The file is made as long as its moov box says (sparse: the rest is not written).
    const handle = await openFile(path, 'r+')
    await handle.truncate(ftyp.length + 0x04000010)
    await handle.close()
    expect(await videoSize(path, 'video/mp4')).toBeNull()
  })

  it('does not wait on a pipe, and does not follow a link, put where a video was', async () => {
    const { execFileSync } = await import('node:child_process')
    const { symlink } = await import('node:fs/promises')
    const real = await file('real.mp4', Buffer.concat([ftyp, moov(trak(tkhd(1080, 1920), 'vide'))]))
    const pipe = join(folder, 'pipe.mp4')
    execFileSync('mkfifo', [pipe])
    // Opened without waiting: a pipe nobody writes to does not hold the reader (the test would time out).
    expect(await videoSize(pipe, 'video/mp4')).toBeNull()
    const link = join(folder, 'link.mp4')
    await symlink(real, link)
    expect(await videoSize(link, 'video/mp4')).toBeNull()
    expect(await videoSize(real, 'video/mp4')).toEqual({ width: 1080, height: 1920 })
  })

  it('says nothing for a file with no moov box, a box that claims more than the file holds, or a file that is gone', async () => {
    expect(await videoSize(await file('none.mp4', Buffer.concat([ftyp, box('mdat', Buffer.alloc(100))])), 'video/mp4')).toBeNull()
    const lying = Buffer.concat([ftyp, Buffer.from([0, 0x10, 0, 0]), Buffer.from('moov', 'latin1'), Buffer.alloc(20)])
    expect(await videoSize(await file('lying.mp4', lying), 'video/mp4')).toBeNull()
    expect(await videoSize(join(tmpdir(), 'ppd-no-such-video.mp4'), 'video/mp4')).toBeNull()
  })
})

describe('the size of real video files, as ffmpeg writes them', () => {
  // Tiny files made with ffmpeg 8 (one frame each): the parser is checked against bytes it did not build itself.
  const fixture = (name: string): string => join(__dirname, 'video-fixtures', name)

  it('reads an upright MP4 prepared for streaming, and a wide one with its moov box at the end', async () => {
    expect(await videoSize(fixture('portrait-90x160.mp4'), 'video/mp4')).toEqual({ width: 90, height: 160 })
    expect(await videoSize(fixture('wide-160x90-moov-at-end.mp4'), 'video/mp4')).toEqual({ width: 160, height: 90 })
  })

  it('turns a QuickTime file stored on its side with a quarter-turn, as a phone writes one filmed upright', async () => {
    expect(await videoSize(fixture('turned-on-its-side.mov'), 'video/quicktime')).toEqual({ width: 90, height: 160 })
  })

  it('reads a WebM file, its width and height each in its place', async () => {
    expect(await videoSize(fixture('upright-64x112.webm'), 'video/webm')).toEqual({ width: 64, height: 112 })
  })
})
