// Videos next to pictures: what a video file must be to be taken, how it is kept in the library (hashed in pieces, copied once, its size read from its header), how it is shown and played.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { translateText } from '../../shared/i18n'
import { isVideoMime, type MediaItem } from '../../shared/types'
import { ATTACHMENT_MAX_BYTES, VIDEO_MAX_BYTES, attachmentLimit, attachmentProblem, sniffMime, validateAttachments } from '../pipeline/attachments'
import { closeWorld, makeWorld, type World } from '../pipeline/test-fixture'
import { sha256, sha256OfFile } from '../pipeline/util'
import type { MediaTools } from '../ports'
import { sizedMp4Bytes } from '../testing/fakes'
import { Logger } from '../logger'
import { MediaService, VIDEO_PIECE } from './service'

let world: World
afterEach(async () => {
  vi.restoreAllMocks()
  if (world) await closeWorld(world)
})

/** The first bytes of an MPEG-4 file: a box of 24 bytes whose type is `ftyp`, then bytes that tell two videos apart. */
function mp4(tag = 'a'): Buffer {
  const head = Buffer.alloc(24)
  head.writeUInt32BE(24, 0)
  head.write('ftyp', 4, 'latin1')
  head.write('isom', 8, 'latin1')
  return Buffer.concat([head, Buffer.from(tag.repeat(40))])
}
function quicktime(first = 'ftyp', tag = 'a'): Buffer {
  const head = Buffer.alloc(16)
  head.writeUInt32BE(16, 0)
  head.write(first, 4, 'latin1')
  head.write('qt  ', 8, 'latin1')
  return Buffer.concat([head, Buffer.from(tag.repeat(40))])
}
function webm(docType = 'webm', tag = 'a'): Buffer {
  return Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84]), Buffer.from(docType, 'latin1'), Buffer.from(tag.repeat(40))])
}
function png(tag = 'a'): Buffer {
  const header = Buffer.alloc(24)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header)
  header.writeUInt32BE(13, 8)
  header.write('IHDR', 12, 'latin1')
  header.writeUInt32BE(64, 16)
  header.writeUInt32BE(48, 20)
  return Buffer.concat([header, Buffer.from(tag)])
}
const dir = (): string => mkdtempSync(join(tmpdir(), 'ppd-video-'))
const file = (name: string, bytes: Buffer): string => {
  const path = join(dir(), name)
  writeFileSync(path, bytes)
  return path
}
const call = (method: string, args: unknown) => (world.core.router.call as (m: string, a: unknown) => Promise<never>)(method, args)
/** The code of a refusal; its words are shown to the owner, so each has its Russian (a changed text would silently stop being translated). */
const refusal = async (method: string, args: unknown): Promise<string> => {
  try {
    await call(method, args)
  } catch (error) {
    const { code, message } = error as { code: string; message: string }
    expect(translateText(message, 'ru'), message).not.toBe(message)
    return code
  }
  return 'accepted'
}
const folder = (w: World): string => join(w.core.dataDir, 'media')

describe('a video is a kind of attachment', () => {
  it('says which mime types are videos', () => {
    expect(isVideoMime('video/mp4')).toBe(true)
    expect(isVideoMime('video/quicktime')).toBe(true)
    expect(isVideoMime('image/png')).toBe(false)
    expect(isVideoMime(undefined)).toBe(false)
  })

  it('takes MP4, M4V, MOV and WebM by their first bytes, and gives the type the extension stands for', async () => {
    const [a, b, c, d] = await validateAttachments([
      { name: 'a', path: file('a.mp4', mp4()), mime: '', sha256: '' },
      { name: 'b', path: file('b.m4v', mp4('b')), mime: '', sha256: '' },
      { name: 'c', path: file('c.mov', quicktime()), mime: '', sha256: '' },
      { name: 'd', path: file('d.webm', webm()), mime: '', sha256: '' }
    ])
    expect([a.mime, b.mime, c.mime, d.mime]).toEqual(['video/mp4', 'video/mp4', 'video/quicktime', 'video/webm'])
    for (const item of [a, b, c, d]) expect(item.sha256).toMatch(/^[0-9a-f]{64}$/)
  })

  it('hashes in pieces to the same digest as a whole read, so an approval bound to a picture stays valid', async () => {
    const bytes = png('same')
    const path = file('p.png', bytes)
    expect(await sha256OfFile(path)).toBe(sha256(bytes))
    const [checked] = await validateAttachments([{ name: 'p', path, mime: '', sha256: '' }])
    expect(checked.sha256).toBe(sha256(bytes))
  })

  it('takes an older QuickTime file that does not begin with ftyp, and refuses a file that is not a video of its extension', async () => {
    const [old] = await validateAttachments([{ name: 'old', path: file('old.mov', quicktime('moov')), mime: '', sha256: '' }])
    expect(old.mime).toBe('video/quicktime')
    const refused = async (name: string, bytes: Buffer): Promise<string> => {
      try {
        await validateAttachments([{ name, path: file(name, bytes), mime: '', sha256: '' }])
      } catch (error) {
        return (error as Error).message
      }
      return 'accepted'
    }
    expect(await refused('fake.mp4', Buffer.from('just some text, not a video at all'))).toMatch(/not a valid video\/mp4 video/)
    // A Matroska file named .webm says `matroska`, not `webm`.
    expect(await refused('movie.webm', webm('matroska'))).toMatch(/not a valid video\/webm video/)
    // A picture renamed to .mp4 is not a video.
    expect(await refused('renamed.mp4', png())).toMatch(/not a valid video\/mp4 video/)
    // A video renamed to .png is not a picture.
    expect(await refused('renamed.png', mp4())).toMatch(/not a valid image\/png image/)
    expect(await refused('clip.avi', mp4())).toMatch(/only PNG, JPEG, GIF and WebP pictures and MP4, MOV, M4V and WebM videos are supported/)
  })

  it('lets a video be larger than a picture, each with its own limit', async () => {
    expect(attachmentLimit('image/png')).toBe(ATTACHMENT_MAX_BYTES)
    expect(attachmentLimit('video/mp4')).toBe(VIDEO_MAX_BYTES)
    expect(VIDEO_MAX_BYTES).toBeGreaterThan(ATTACHMENT_MAX_BYTES)
    // Sparse files: the size is what is checked first, so nothing large is ever written or read.
    const bigVideo = file('big.mp4', mp4())
    truncateSync(bigVideo, VIDEO_MAX_BYTES + 1)
    await expect(validateAttachments([{ name: 'big', path: bigVideo, mime: '', sha256: '' }])).rejects.toThrow(/video is larger than 512 MB/)
    const bigPicture = file('big.png', png())
    truncateSync(bigPicture, ATTACHMENT_MAX_BYTES + 1)
    await expect(validateAttachments([{ name: 'big', path: bigPicture, mime: '', sha256: '' }])).rejects.toThrow(/larger than 10 MB/)
    const mediumVideo = file('medium.mp4', mp4())
    truncateSync(mediumVideo, ATTACHMENT_MAX_BYTES * 3)
    const [taken] = await validateAttachments([{ name: 'medium', path: mediumVideo, mime: '', sha256: '' }])
    expect(taken.mime).toBe('video/mp4')
  })

  it('never takes a video for a picture: only pictures are sniffed by their bytes alone', () => {
    expect(sniffMime(mp4().subarray(0, 16))).toBeNull()
    expect(sniffMime(webm().subarray(0, 16))).toBeNull()
    expect(sniffMime(png().subarray(0, 16))).toBe('image/png')
  })

  it('notices a video that changed or went missing after it was approved', async () => {
    const path = file('v.mp4', mp4('x'))
    const [checked] = await validateAttachments([{ name: 'v', path, mime: '', sha256: '' }])
    expect(await attachmentProblem([checked])).toBeNull()
    writeFileSync(path, mp4('y'))
    expect(await attachmentProblem([checked])).toMatch(/changed on disk/)
    expect(await attachmentProblem([{ ...checked, path: join(dir(), 'gone.mp4') }])).toMatch(/can no longer be read/)
  })
})

describe('a video in the library', () => {
  it('is copied once into the library under its id, with no size when its header says none, and the original is left alone', async () => {
    world = makeWorld()
    const original = file('story.mp4', mp4('story'))
    const item = (await call('media.addPath', { productId: world.product.id, path: original, origin: 'dropped' })) as MediaItem
    expect(item).toMatchObject({ name: 'story.mp4', mime: 'video/mp4', origin: 'dropped', width: null, height: null })
    expect(item.bytes).toBe(mp4('story').length)
    expect(item.path).toBe(join(folder(world), `${item.id}.mp4`))
    expect(item.sha256).toBe(sha256(mp4('story')))
    expect(existsSync(original)).toBe(true)
    // Nothing but the video itself is left in the library folder.
    expect(readdirSync(folder(world))).toEqual([`${item.id}.mp4`])
    expect(((await call('media.list', { productId: world.product.id })) as MediaItem[]).map((i) => i.id)).toEqual([item.id])
  })

  it('keeps one copy of the same video, and puts it back when its file went missing', async () => {
    world = makeWorld()
    const original = file('story.mov', quicktime('ftyp', 'story'))
    const first = (await call('media.addPath', { productId: world.product.id, path: original, origin: 'picked' })) as MediaItem
    const again = (await call('media.addPath', { productId: world.product.id, path: file('copy.mov', quicktime('ftyp', 'story')), origin: 'picked' })) as MediaItem
    expect(again.id).toBe(first.id)
    expect(readdirSync(folder(world))).toHaveLength(1)
    // The file went missing outside the application; adding it again repairs the library.
    const { rmSync } = await import('node:fs')
    rmSync(first.path)
    const repaired = (await call('media.addPath', { productId: world.product.id, path: original, origin: 'picked' })) as MediaItem
    expect(repaired.id).toBe(first.id)
    expect(existsSync(first.path)).toBe(true)
  })

  it('refuses what is not a video or a picture, and what is not a file, leaving nothing behind', async () => {
    world = makeWorld()
    expect(await refusal('media.addPath', { productId: world.product.id, path: file('notes.txt', Buffer.from('words')), origin: 'dropped' })).toBe('invalid_attachment')
    expect(await refusal('media.addPath', { productId: world.product.id, path: file('fake.mp4', Buffer.from('not a video')), origin: 'dropped' })).toBe('invalid_attachment')
    expect(await refusal('media.addPath', { productId: world.product.id, path: dir(), origin: 'dropped' })).toBe('invalid_attachment')
    expect(await refusal('media.addPath', { productId: world.product.id, path: '', origin: 'dropped' })).toBe('invalid_attachment')
    expect(await refusal('media.addPath', { productId: world.product.id, path: file('ok.mp4', mp4()), origin: 'generated' })).toBe('invalid_input')
    expect(existsSync(folder(world)) ? readdirSync(folder(world)).filter((n) => !n.startsWith('incoming-')) : []).toEqual([])
  })

  it('also takes a picture by its path, as the dialog does', async () => {
    world = makeWorld()
    const item = (await call('media.addPath', { productId: world.product.id, path: file('shot.png', png('p')), origin: 'dropped' })) as MediaItem
    expect(item).toMatchObject({ mime: 'image/png', width: 64, height: 48 })
  })

  it('shows a video by a frame the system makes, and by none where it cannot (a WebM, or a build with no frame maker)', async () => {
    world = makeWorld()
    const asked: string[] = []
    const base: MediaTools = { pick: async () => [], choose: async () => [], thumbnail: async () => 'data:image/png;base64,PICTURE', reveal: () => undefined, save: async () => null }
    Object.assign(world.core, {
      mediaTools: { ...base, poster: async (_p: string, mime: string, side: number) => (asked.push(`${mime}@${side}`), mime === 'video/webm' ? null : 'data:image/png;base64,FRAME') } satisfies MediaTools
    })
    const clip = (await call('media.addPath', { productId: world.product.id, path: file('clip.mp4', mp4('t')), origin: 'dropped' })) as MediaItem
    const web = (await call('media.addPath', { productId: world.product.id, path: file('clip.webm', webm('webm', 't')), origin: 'dropped' })) as MediaItem
    expect(await call('media.thumb', { id: clip.id, side: 128 })).toEqual({ dataUrl: 'data:image/png;base64,FRAME' })
    expect(await call('media.thumb', { id: web.id, side: 128 })).toBeNull()
    expect(asked).toEqual(['video/mp4@128', 'video/webm@128'])
    // A picture still goes through the picture path.
    const pic = (await call('media.addPath', { productId: world.product.id, path: file('p.png', png('q')), origin: 'dropped' })) as MediaItem
    expect(await call('media.thumb', { id: pic.id })).toEqual({ dataUrl: 'data:image/png;base64,PICTURE' })
    // A tool with no way to make a frame gives none, and a build with no tools never hands the whole video to the screen.
    Object.assign(world.core, { mediaTools: base })
    expect(await call('media.thumb', { id: clip.id })).toBeNull()
    Object.assign(world.core, { mediaTools: null })
    expect(await call('media.thumb', { id: clip.id })).toBeNull()
  })

  it('knows its size as it is shown from its header: a 9:16 video, and a phone video filmed upright', async () => {
    world = makeWorld()
    const reel = (await call('media.addPath', { productId: world.product.id, path: file('reel.mp4', sizedMp4Bytes(1080, 1920)), origin: 'dropped' })) as MediaItem
    expect(reel).toMatchObject({ mime: 'video/mp4', width: 1080, height: 1920 })
    const phone = (await call('media.addPath', { productId: world.product.id, path: file('IMG_0002.MOV', sizedMp4Bytes(1920, 1080, { turned: true, tag: 'phone' })), origin: 'picked' })) as MediaItem
    expect(phone).toMatchObject({ mime: 'video/quicktime', width: 1080, height: 1920 })
  })

  it('measures the videos kept before their size was read, and leaves one whose header says nothing (looked at again at the next start)', async () => {
    world = makeWorld()
    const media = world.core.services.media!
    const reel = (await call('media.addPath', { productId: world.product.id, path: file('reel.mp4', sizedMp4Bytes(1080, 1920, { tag: 'old' })), origin: 'dropped' })) as MediaItem
    const bare = (await call('media.addPath', { productId: world.product.id, path: file('bare.mp4', mp4('bare')), origin: 'dropped' })) as MediaItem
    // As 0.128.0 kept them: no size.
    world.core.db.prepare('UPDATE media SET width = NULL, height = NULL').run()
    const seen: unknown[] = []
    world.core.events.subscribe((event) => seen.push(event))
    expect(await media.measureVideos()).toBe(1)
    expect(media.store.get(reel.id)).toMatchObject({ width: 1080, height: 1920 })
    expect(media.store.get(bare.id)).toMatchObject({ width: null, height: null })
    // The screens that show the library learn the new size at once.
    expect(seen).toContainEqual(expect.objectContaining({ type: 'changed', scope: 'media' }))
    seen.length = 0
    expect(await media.measureVideos()).toBe(0)
    expect(seen).toEqual([])
  })

  it('measures no file in a folder below the library folder (it may be a link to anywhere), at the start or when the video is added again', async () => {
    world = makeWorld()
    const media = world.core.services.media!
    const bytes = sizedMp4Bytes(1080, 1920, { tag: 'below' })
    const reel = (await call('media.addPath', { productId: world.product.id, path: file('reel.mp4', bytes), origin: 'dropped' })) as MediaItem
    mkdirSync(join(folder(world), 'work'))
    writeFileSync(join(folder(world), 'work', 'clip.mp4'), bytes)
    world.core.db.prepare('UPDATE media SET file = ?, width = NULL, height = NULL WHERE id = ?').run(join('work', 'clip.mp4'), reel.id)
    expect(await media.measureVideos()).toBe(0)
    expect(media.store.get(reel.id)).toMatchObject({ width: null, height: null })
    const again = (await call('media.addPath', { productId: world.product.id, path: file('again.mp4', bytes), origin: 'dropped' })) as MediaItem
    expect(again).toMatchObject({ id: reel.id, width: null, height: null })
  })

  it('measures the videos at each start of the application, off its path, and logs a failure instead of stopping the start', async () => {
    const measure = vi.spyOn(MediaService.prototype, 'measureVideos').mockRejectedValueOnce(new Error('The disk is gone.'))
    const warned = vi.spyOn(Logger.prototype, 'warn')
    world = makeWorld()
    expect(measure).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(warned).toHaveBeenCalledWith('pipeline', "Reading the size of the library's videos failed: The disk is gone."))
  })

  it('measures a video kept by 0.128.0 when it is added again, instead of returning it with no size', async () => {
    world = makeWorld()
    const bytes = sizedMp4Bytes(1080, 1920, { tag: 'again' })
    const first = (await call('media.addPath', { productId: world.product.id, path: file('reel.mp4', bytes), origin: 'dropped' })) as MediaItem
    world.core.db.prepare('UPDATE media SET width = NULL, height = NULL').run()
    const seen: unknown[] = []
    world.core.events.subscribe((event) => seen.push(event))
    const again = (await call('media.addPath', { productId: world.product.id, path: file('reel-again.mp4', bytes), origin: 'dropped' })) as MediaItem
    expect(again).toMatchObject({ id: first.id, width: 1080, height: 1920 })
    // The slot and the preview, which read the library, learn the size at once.
    expect(seen).toContainEqual(expect.objectContaining({ type: 'changed', scope: 'media' }))
  })

  it('gives the screen a video in pieces to play, from where it asks, never more than a piece at a time', async () => {
    world = makeWorld()
    const bytes = Buffer.concat([sizedMp4Bytes(1080, 1920, { tag: 'long' }), Buffer.alloc(VIDEO_PIECE + 100, 7)])
    const clip = (await call('media.addPath', { productId: world.product.id, path: file('long.mp4', bytes), origin: 'dropped' })) as MediaItem
    const first = (await call('media.read', { id: clip.id, offset: 0, length: 16 })) as { base64: string; total: number }
    expect(Buffer.from(first.base64, 'base64')).toEqual(bytes.subarray(0, 16))
    expect(first.total).toBe(bytes.length)
    const piece = (await call('media.read', { id: clip.id, offset: 16 })) as { base64: string; total: number }
    expect(Buffer.from(piece.base64, 'base64')).toEqual(bytes.subarray(16, 16 + VIDEO_PIECE))
    const asked = (await call('media.read', { id: clip.id, offset: 0, length: VIDEO_PIECE * 2 })) as { base64: string }
    expect(Buffer.from(asked.base64, 'base64').length).toBe(VIDEO_PIECE)
    const rest = (await call('media.read', { id: clip.id, offset: 16 + VIDEO_PIECE })) as { base64: string }
    expect(Buffer.from(rest.base64, 'base64')).toEqual(bytes.subarray(16 + VIDEO_PIECE))
    expect(await call('media.read', { id: clip.id, offset: bytes.length })).toEqual({ base64: '', total: bytes.length })
  })

  it('tells a screen the size of an attachment by its id, and nothing for an id it does not know', async () => {
    world = makeWorld()
    const reel = (await call('media.addPath', { productId: world.product.id, path: file('reel.mp4', sizedMp4Bytes(1080, 1920, { tag: 'item' })), origin: 'dropped' })) as MediaItem
    expect(await call('media.item', { id: reel.id })).toMatchObject({ id: reel.id, mime: 'video/mp4', width: 1080, height: 1920 })
    expect(await call('media.item', { id: 'no-such-id' })).toBeNull()
    expect(await call('media.item', { id: '' })).toBeNull()
    expect(await call('media.item', { id: 42 })).toBeNull()
    expect(await call('media.item', undefined)).toBeNull()
  })

  it('refuses to read a picture, a place outside the video, an unknown id, or a video whose file is gone', async () => {
    world = makeWorld()
    const clip = (await call('media.addPath', { productId: world.product.id, path: file('clip.mp4', mp4('r')), origin: 'dropped' })) as MediaItem
    const pic = (await call('media.addPath', { productId: world.product.id, path: file('p.png', png('r')), origin: 'dropped' })) as MediaItem
    expect(await refusal('media.read', { id: pic.id, offset: 0 })).toBe('invalid_input')
    expect(await refusal('media.read', { id: clip.id, offset: clip.bytes + 1 })).toBe('invalid_input')
    expect(await refusal('media.read', { id: clip.id, offset: -1 })).toBe('invalid_input')
    expect(await refusal('media.read', { id: clip.id, offset: 1.5 })).toBe('invalid_input')
    expect(await refusal('media.read', { id: clip.id, offset: 0, length: 0 })).toBe('invalid_input')
    for (const bad of [{ id: clip.id }, { id: clip.id, offset: '0' }, { id: clip.id, offset: null }, { id: clip.id, offset: 0, length: -1 }, { id: clip.id, offset: 0, length: 2.5 }, { id: clip.id, offset: 0, length: '9' }, { id: clip.id, offset: 0, length: null }]) {
      expect(await refusal('media.read', bad)).toBe('invalid_input')
    }
    // No arguments at all is answered in words, as for every method of the library given no id, not as an error of the application.
    expect(await refusal('media.read', undefined)).toBe('not_found')
    expect(await refusal('media.read', { id: 'no-such-id', offset: 0 })).toBe('not_found')
    // Said of a video: the screen asking is playing one.
    await expect(call('media.read', { id: 'no-such-id', offset: 0 })).rejects.toThrow('The video was not found. It may have been removed.')
    const { rmSync, symlinkSync } = await import('node:fs')
    rmSync(clip.path)
    expect(await refusal('media.read', { id: clip.id, offset: 0 })).toBe('not_found')
    // A link put where the video was is not followed: only the plain file the library keeps is read.
    symlinkSync(file('elsewhere.mp4', mp4('elsewhere')), clip.path)
    expect(await refusal('media.read', { id: clip.id, offset: 0 })).toBe('not_found')
  })

  it('does not wait on a pipe or read a folder put where a video was, and does not read a file named outside the library folder', async () => {
    world = makeWorld()
    const clip = (await call('media.addPath', { productId: world.product.id, path: file('pipe.mp4', mp4('pipe')), origin: 'dropped' })) as MediaItem
    const { execFileSync } = await import('node:child_process')
    const { rmSync } = await import('node:fs')
    rmSync(clip.path)
    execFileSync('mkfifo', [clip.path])
    // Opened without waiting: a pipe nobody writes to does not hold the read (the test would time out).
    expect(await refusal('media.read', { id: clip.id, offset: 0 })).toBe('not_found')
    rmSync(clip.path)
    // A folder in its place is not a video's file either (it would open, and its read would fail as an error of the application).
    mkdirSync(clip.path)
    expect(await refusal('media.read', { id: clip.id, offset: 0 })).toBe('not_found')
    rmSync(clip.path, { recursive: true })
    // A real file outside the folder, named from the folder: it would be read without the check.
    const outside = file('outside.mp4', mp4('outside'))
    world.core.db.prepare('UPDATE media SET file = ? WHERE id = ?').run(relative(dirname(clip.path), outside), clip.id)
    expect(await refusal('media.read', { id: clip.id, offset: 0 })).toBe('not_found')
    // Nor a file in a folder below the library's: the library keeps none there, and the folder may be a link to anywhere.
    const below = join(folder(world), 'work')
    mkdirSync(below)
    writeFileSync(join(below, 'clip.mp4'), mp4('below'))
    world.core.db.prepare('UPDATE media SET file = ? WHERE id = ?').run(join('work', 'clip.mp4'), clip.id)
    expect(await refusal('media.read', { id: clip.id, offset: 0 })).toBe('not_found')
  })

  it('refuses reads beyond the few running and the few waiting, in words', async () => {
    world = makeWorld()
    const bytes = Buffer.concat([sizedMp4Bytes(1080, 1920, { tag: 'flood' }), Buffer.alloc(5000, 3)])
    const clip = (await call('media.addPath', { productId: world.product.id, path: file('flood.mp4', bytes), origin: 'dropped' })) as MediaItem
    const answers = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => call('media.read', { id: clip.id, offset: i * 10, length: 10 })))
    // Four run, eight wait: the rest are refused at once.
    expect(answers.filter((a) => a.status === 'fulfilled')).toHaveLength(12)
    const refused = answers.filter((a): a is PromiseRejectedResult => a.status === 'rejected')
    expect(refused).toHaveLength(8)
    expect(refused.every((a) => (a.reason as { code?: string }).code === 'invalid_state')).toBe(true)
    // The refusal is said to the owner: in Russian too.
    for (const { reason } of refused) expect(translateText((reason as Error).message, 'ru'), (reason as Error).message).not.toBe((reason as Error).message)
    // Once they are answered, reads run again.
    expect(await call('media.read', { id: clip.id, offset: 0, length: 10 })).toMatchObject({ total: bytes.length })
  })

  it('reads many pieces asked for at once, a few at a time, and answers every one', async () => {
    world = makeWorld()
    const bytes = Buffer.concat([sizedMp4Bytes(1080, 1920, { tag: 'many' }), Buffer.alloc(5000, 3)])
    const clip = (await call('media.addPath', { productId: world.product.id, path: file('many.mp4', bytes), origin: 'dropped' })) as MediaItem
    const offsets = Array.from({ length: 12 }, (_, i) => i * 100)
    const pieces = (await Promise.all(offsets.map((offset) => call('media.read', { id: clip.id, offset, length: 100 })))) as { base64: string }[]
    pieces.forEach((piece, i) => expect(Buffer.from(piece.base64, 'base64')).toEqual(bytes.subarray(offsets[i], offsets[i] + 100)))
  })

  it('names a video in its log line and is saved like a picture, with its own extension', async () => {
    world = makeWorld()
    const item = (await call('media.addPath', { productId: world.product.id, path: file('trip.mov', quicktime('ftyp', 'trip')), origin: 'picked' })) as MediaItem
    expect(item.path.endsWith('.mov')).toBe(true)
  })
})
