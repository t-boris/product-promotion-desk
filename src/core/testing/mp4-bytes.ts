// The bytes of small MP4 files for tests: enough of the format for the application to take them as videos and to read the size of the picture.

/** The bytes of a small MP4 the application takes as a video (its first box is `ftyp`); a different `tag` gives a different file. */
export const mp4Bytes = (tag = ''): Buffer => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.from(tag), Buffer.alloc(40)])

/** The matrix of a track as it is stored (a, b, c, d of the 16.16 matrix), and the quarter-turn a phone writes for a video filmed upright. */
export const UPRIGHT: [number, number, number, number] = [0x10000, 0, 0, 0x10000]
export const QUARTER_TURN: [number, number, number, number] = [0, 0x10000, -0x10000, 0]

/**
 * A track header box (`tkhd`) of `width` × `height` pixels: its matrix lies 40 bytes into the body (52 in the version 1 header, whose times are
 * 64-bit), and the width and height (16.16) 36 and 40 bytes after the matrix begins.
 */
export function mp4Tkhd(width: number, height: number, matrix = UPRIGHT, version: 0 | 1 = 0): Buffer {
  const at = version === 1 ? 52 : 40
  const body = Buffer.alloc(at + 44)
  body[0] = version
  const [a, b, c, d] = matrix
  body.writeInt32BE(a, at)
  body.writeInt32BE(b, at + 4)
  body.writeInt32BE(c, at + 12)
  body.writeInt32BE(d, at + 16)
  body.writeInt32BE(0x40000000, at + 32)
  body.writeUInt32BE(width * 65536, at + 36)
  body.writeUInt32BE(height * 65536, at + 40)
  return mp4Box('tkhd', body)
}

/** An MP4 box: its size, its type and its body. */
export const mp4Box = (type: string, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts)
  const head = Buffer.alloc(8)
  head.writeUInt32BE(body.length + 8, 0)
  head.write(type, 4, 'latin1')
  return Buffer.concat([head, body])
}

/**
 * The bytes of a small MP4 whose header says the size of its picture: `ftyp`, then a `moov` box with one video track (`tkhd` and a `vide` handler).
 * `turned`: stored on its side with a quarter-turn matrix, as a phone films upright. A different `tag` gives a different file.
 */
export function sizedMp4Bytes(width: number, height: number, options: { turned?: boolean; tag?: string } = {}): Buffer {
  const hdlr = mp4Box('hdlr', Buffer.alloc(8), Buffer.from('vide', 'latin1'), Buffer.alloc(12))
  const moov = mp4Box('moov', mp4Box('mvhd', Buffer.alloc(100)), mp4Box('trak', mp4Tkhd(width, height, options.turned ? QUARTER_TURN : UPRIGHT), mp4Box('mdia', hdlr)))
  return Buffer.concat([mp4Box('ftyp', Buffer.from('isom\0\0\0\0isom', 'latin1')), mp4Box('free', Buffer.from(options.tag ?? '', 'utf8')), moov])
}
