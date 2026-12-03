// The rules of a video's cover: what a stored cover is, which video it is of, how its moment is said, which moments are offered, the name its frame
// is kept under, and which platforms are given it.

import { describe, expect, it } from 'vitest'
import type { Attachment, VideoCover } from './types'
import {
  COVER_MAX_AT_MS,
  clampCoverTime,
  coverFileName,
  coverTakenOn,
  coverTimeLabel,
  coverVideoOf,
  parseVideoCover,
  stripTimes,
  videoCoverNote,
  videoCoverProblem
} from './video-cover'

const frame: Attachment = { name: 'cover-clip-0-03.jpg', path: '/data/media/f1.jpg', mime: 'image/jpeg', sha256: 'ff', mediaId: 'f1' }
const clip: Attachment = { name: 'clip.mp4', path: '/data/media/v1.mp4', mime: 'video/mp4', sha256: 'cc', mediaId: 'v1' }
const tour: Attachment = { name: 'tour.mov', path: '/data/media/v2.mov', mime: 'video/quicktime', sha256: 'dd', mediaId: 'v2' }
const shot: Attachment = { name: 'shot.png', path: '/data/media/p1.png', mime: 'image/png', sha256: 'ee', mediaId: 'p1' }

describe('parseVideoCover', () => {
  it('reads a stored cover back: its moment and its frame, and nothing else', () => {
    expect(parseVideoCover({ atMs: 3000, picture: frame, extra: 'x' })).toEqual({ atMs: 3000, picture: frame })
    expect(parseVideoCover({ atMs: 0, picture: { ...frame, mime: 'image/png' } })).toEqual({ atMs: 0, picture: { ...frame, mime: 'image/png' } })
    // A frame with no library id is still a picture.
    const { mediaId: _mediaId, ...loose } = frame
    expect(parseVideoCover({ atMs: 1, picture: loose })).toEqual({ atMs: 1, picture: loose })
    expect(parseVideoCover({ atMs: COVER_MAX_AT_MS, picture: frame })).not.toBeNull()
  })

  it('refuses a moment that is negative, fractional, too late or not a number', () => {
    expect(parseVideoCover({ atMs: -1, picture: frame })).toBeNull()
    expect(parseVideoCover({ atMs: 1.5, picture: frame })).toBeNull()
    expect(parseVideoCover({ atMs: COVER_MAX_AT_MS + 1, picture: frame })).toBeNull()
    expect(parseVideoCover({ atMs: '3000', picture: frame })).toBeNull()
    expect(parseVideoCover({ atMs: Number.NaN, picture: frame })).toBeNull()
  })

  it('refuses a frame that is a video or a GIF', () => {
    expect(parseVideoCover({ atMs: 3000, picture: clip })).toBeNull()
    expect(parseVideoCover({ atMs: 3000, picture: { ...frame, mime: 'image/gif' } })).toBeNull()
    expect(parseVideoCover({ atMs: 3000, picture: { ...frame, mime: 'image/webp' } })).toBeNull()
  })

  it('refuses a value with a field missing or of the wrong kind', () => {
    expect(parseVideoCover(null)).toBeNull()
    expect(parseVideoCover('cover')).toBeNull()
    expect(parseVideoCover({ picture: frame })).toBeNull()
    expect(parseVideoCover({ atMs: 3000 })).toBeNull()
    expect(parseVideoCover({ atMs: 3000, picture: null })).toBeNull()
    for (const field of ['name', 'path', 'mime', 'sha256'] as const) {
      const { [field]: _gone, ...rest } = frame
      expect(parseVideoCover({ atMs: 3000, picture: rest }), field).toBeNull()
    }
    expect(parseVideoCover({ atMs: 3000, picture: { ...frame, mediaId: 7 } })).toBeNull()
  })
})

describe('coverVideoOf', () => {
  it('is the video of a post that is one video and nothing else', () => {
    expect(coverVideoOf([clip])).toBe(clip)
    expect(coverVideoOf([shot, tour, shot])).toBeNull()
    expect(coverVideoOf([tour, shot])).toBeNull()
  })

  it('is nothing for a post with no video, or with several', () => {
    expect(coverVideoOf([])).toBeNull()
    expect(coverVideoOf([shot])).toBeNull()
    expect(coverVideoOf([clip, tour])).toBeNull()
  })

  it('says why such attachments cannot have a cover', () => {
    expect(videoCoverProblem([clip])).toBeNull()
    expect(videoCoverProblem([shot])).toBe('A cover is chosen for a post that is one video and nothing else.')
    expect(videoCoverProblem([clip, tour])).toBe('A cover is chosen for a post that is one video and nothing else.')
  })
})

describe('coverTimeLabel', () => {
  it('says the moment as minutes and seconds, with hours only when there are any', () => {
    expect(coverTimeLabel(0)).toBe('0:00')
    expect(coverTimeLabel(3000)).toBe('0:03')
    expect(coverTimeLabel(65_000)).toBe('1:05')
    expect(coverTimeLabel(3_727_000)).toBe('1:02:07')
  })

  it('drops the part of a second and never goes below zero', () => {
    expect(coverTimeLabel(3999)).toBe('0:03')
    expect(coverTimeLabel(-500)).toBe('0:00')
  })
})

describe('stripTimes', () => {
  it('offers 8 moments evenly from the start, none at the very end', () => {
    const times = stripTimes(16_000)
    expect(times).toEqual([0, 2000, 4000, 6000, 8000, 10_000, 12_000, 14_000])
    expect(times.every((time) => time < 16_000)).toBe(true)
  })

  it('offers as many as asked, as whole milliseconds', () => {
    expect(stripTimes(1000, 3)).toEqual([0, 333, 667])
  })

  it('offers the start alone for a video whose length is not known', () => {
    expect(stripTimes(0)).toEqual([0])
    expect(stripTimes(Number.NaN)).toEqual([0])
    expect(stripTimes(-5)).toEqual([0])
    expect(stripTimes(Number.POSITIVE_INFINITY)).toEqual([0])
    expect(stripTimes(10_000, 0)).toEqual([0])
  })
})

describe('clampCoverTime', () => {
  it('keeps a moment inside the video as it is, rounded', () => {
    expect(clampCoverTime(3000, 10_000)).toBe(3000)
    expect(clampCoverTime(3000.4, 10_000)).toBe(3000)
  })

  it('is never at or past the end', () => {
    expect(clampCoverTime(10_000, 10_000)).toBe(9950)
    expect(clampCoverTime(99_999, 10_000)).toBe(9950)
    expect(clampCoverTime(9951, 10_000)).toBeLessThan(10_000)
    // A video shorter than the margin kept from its end.
    expect(clampCoverTime(30, 40)).toBe(0)
  })

  it('is never negative, and the start for a moment or a length that is no number', () => {
    expect(clampCoverTime(-1, 10_000)).toBe(0)
    expect(clampCoverTime(0, 10_000)).toBe(0)
    expect(clampCoverTime(Number.NaN, 10_000)).toBe(0)
    expect(clampCoverTime(3000, 0)).toBe(0)
    expect(clampCoverTime(3000, Number.NaN)).toBe(0)
  })
})

describe('coverFileName', () => {
  it('is the video\'s own name without its extension, and the moment', () => {
    expect(coverFileName('clip.mp4', 3000)).toBe('cover-clip-0-03.jpg')
    expect(coverFileName('clip.mp4', 3_727_000)).toBe('cover-clip-1-02-07.jpg')
  })

  it('keeps letters of any alphabet and joins what stands between them', () => {
    expect(coverFileName('My launch Привет 01.final.MOV', 65_000)).toBe('cover-My-launch-Привет-01-final-1-05.jpg')
    expect(coverFileName('  (draft)  ролик!.mp4', 0)).toBe('cover-draft-ролик-0-00.jpg')
  })

  it('names a video with no usable name "video", and cuts a long name', () => {
    expect(coverFileName('', 0)).toBe('cover-video-0-00.jpg')
    expect(coverFileName('???.mp4', 0)).toBe('cover-video-0-00.jpg')
    expect(coverFileName(`${'a'.repeat(200)}.mp4`, 0)).toBe(`cover-${'a'.repeat(60)}-0-00.jpg`)
  })
})

describe('coverTakenOn', () => {
  it('is given to the platforms whose API takes a cover, whatever the case of the name', () => {
    for (const platform of ['instagram', 'facebook', 'pinterest', 'telegram', 'Instagram', 'FACEBOOK']) expect(coverTakenOn(platform), platform).toBe(true)
  })

  it('is not given to a platform that chooses the cover itself', () => {
    for (const platform of ['threads', 'x', 'linkedin', 'reddit', 'tiktok', '']) expect(coverTakenOn(platform), platform).toBe(false)
    // Whatever the channel's ways say.
    expect(coverTakenOn('threads', { own: { videoCover: true } })).toBe(false)
  })

  it('is not given to an Instagram Story; a story on another platform changes nothing', () => {
    expect(coverTakenOn('instagram', { story: true })).toBe(false)
    expect(coverTakenOn('instagram', { story: true, own: { videoCover: true } })).toBe(false)
    expect(coverTakenOn('instagram', { story: false })).toBe(true)
    expect(coverTakenOn('facebook', { story: true })).toBe(true)
  })

  it('follows the channel the post is written for, when its ways are known', () => {
    expect(coverTakenOn('instagram', { own: { videoCover: true } })).toBe(true)
    // A channel that works through the browser: the site's own editor chooses.
    expect(coverTakenOn('instagram', { own: {} })).toBe(false)
    expect(coverTakenOn('instagram', { own: { videoCover: false } })).toBe(false)
    expect(coverTakenOn('instagram', { own: null })).toBe(true)
  })
})

describe('videoCoverNote', () => {
  const cover: VideoCover = { atMs: 3000, picture: frame }

  it('says the site chooses the cover itself only where a chosen cover is not taken', () => {
    expect(videoCoverNote(cover, false, 'Threads')).toBe('Threads chooses the cover of the video itself: the application cannot set your frame there.')
    expect(videoCoverNote(cover, true, 'Instagram')).toBeNull()
    expect(videoCoverNote(null, false, 'Threads')).toBeNull()
    expect(videoCoverNote(undefined, false, 'Threads')).toBeNull()
  })
})
