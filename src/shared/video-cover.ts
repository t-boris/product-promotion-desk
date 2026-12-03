// The cover of a post's video: one answer to "which video is it of", "is it a sound cover" and "how is its moment said", for the core and the screens.

import { isVideoMime, type Attachment, type VideoCover } from './types'

/** A frame later than this is no moment of a video a platform takes (a day). */
export const COVER_MAX_AT_MS = 24 * 60 * 60 * 1000

/** The kinds of picture a cover frame is kept as: what every platform that takes a cover picture takes. */
export const COVER_PICTURE_MIMES: readonly string[] = ['image/jpeg', 'image/png']

/**
 * The video a cover can be of, or null: the post is that one video and nothing beside it. With pictures beside it, or a second video, a platform makes
 * an album or a carousel, which has no cover of a video; so what is approved with a cover is always what the preview shows and what is sent.
 */
export function coverVideoOf<T extends { mime: string }>(attachments: readonly T[]): T | null {
  const only = attachments.length === 1 ? (attachments[0] as T) : null
  return only && isVideoMime(only.mime) ? only : null
}

/** Why these attachments cannot have a cover; null when they can. */
export const videoCoverProblem = (attachments: readonly { mime: string }[]): string | null =>
  coverVideoOf(attachments) ? null : 'A cover is chosen for a post that is one video and nothing else.'

const isAttachment = (value: unknown): value is Attachment => {
  if (typeof value !== 'object' || value === null) return false
  const a = value as Record<string, unknown>
  return typeof a.name === 'string' && typeof a.path === 'string' && typeof a.mime === 'string' && typeof a.sha256 === 'string' && (a.mediaId === undefined || typeof a.mediaId === 'string')
}

/** A stored cover read back; anything that is not one is no cover. */
export function parseVideoCover(value: unknown): VideoCover | null {
  if (typeof value !== 'object' || value === null) return null
  const { atMs, picture } = value as { atMs?: unknown; picture?: unknown }
  if (typeof atMs !== 'number' || !Number.isInteger(atMs) || atMs < 0 || atMs > COVER_MAX_AT_MS) return null
  if (!isAttachment(picture) || !COVER_PICTURE_MIMES.includes(picture.mime)) return null
  return { atMs, picture }
}

/** The moment of a frame as a person reads it: `0:03`, `1:05`, `1:02:07`. */
export function coverTimeLabel(atMs: number): string {
  const total = Math.max(0, Math.floor(atMs / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`
}

/** What the preview says where a channel cannot be given the cover: the site chooses its own. Null when there is no cover, or the channel takes it. */
export const videoCoverNote = (cover: VideoCover | null | undefined, taken: boolean, label: string): string | null =>
  cover && !taken ? `${label} chooses the cover of the video itself: the application cannot set your frame there.` : null

/** The platforms whose API takes a cover for a post's video, the way this application's connector gives it. */
const COVER_BY_API: readonly string[] = ['instagram', 'facebook', 'pinterest', 'telegram']

/**
 * Whether the post's cover reaches `platform`. Its API must take one; an Instagram Story has none; and the channel the post is written for (`own`:
 * what its send ways say, when they are known) must work through that API, not through the browser, where the site's own editor chooses.
 */
export function coverTakenOn(platform: string, options: { story?: boolean; own?: { videoCover?: boolean } | null } = {}): boolean {
  if (!COVER_BY_API.includes(platform.toLowerCase())) return false
  if (platform.toLowerCase() === 'instagram' && options.story) return false
  return options.own ? options.own.videoCover === true : true
}

/** The moments of the frames offered in a row under the video: `count` of them, evenly from its start, none at its very end (the last frame is often black). */
export function stripTimes(durationMs: number, count = 8): number[] {
  if (!Number.isFinite(durationMs) || durationMs <= 0 || count < 1) return [0]
  return Array.from({ length: count }, (_, index) => Math.round((durationMs * index) / count))
}

/** A moment kept inside the video: never before its start, never at or past its end (a frame at the very end may not be drawn). */
export function clampCoverTime(atMs: number, durationMs: number): number {
  if (!Number.isFinite(atMs) || atMs <= 0) return 0
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 0
  return Math.min(Math.round(atMs), Math.max(0, Math.round(durationMs) - 50))
}

/** The name the frame is kept under in the library: the video's own, and the moment. */
export function coverFileName(videoName: string, atMs: number): string {
  const base = videoName.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'video'
  return `cover-${base}-${coverTimeLabel(atMs).replace(/:/g, '-')}.jpg`
}

/** What stands beside the choice: what a cover is, and that it is part of what is approved. */
export const COVER_HINT = 'The cover is the frame shown as a picture before the video plays. It is part of what you approve.'
export const COVER_FIRST_FRAME = 'No cover chosen: each site shows the frame it picks itself, usually the first.'
export const COVER_TOO_LARGE = 'This video is too large to choose a cover here (over 300 MB).'
