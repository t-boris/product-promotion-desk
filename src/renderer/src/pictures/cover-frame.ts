// A frame of a video as a picture, taken in the window from the video it already plays: the video is moved to a moment, drawn on a canvas, and the
// canvas becomes a JPEG. No library reads the file: what the window can play, it can take a frame of.

import { fileToBase64 } from '../pages/review/useMedia'

/** The longest side of a cover kept in the library: the size platforms show a cover at (a 1080 × 1920 video keeps its own size). */
export const COVER_MAX_SIDE = 1920
/** How long a move to a moment may take before it is called failed. */
const SEEK_TIMEOUT_MS = 8000

export const CANNOT_TAKE_FRAME = 'This frame could not be taken from the video. Try another moment.'

/** Moves the video to `seconds` and waits until that frame is the one shown. */
export function seekTo(video: HTMLVideoElement, seconds: number): Promise<void> {
  return new Promise((resolve, reject) => {
    // Already there, with a frame to show: nothing will be announced.
    if (Math.abs(video.currentTime - seconds) < 0.001 && video.readyState >= 2 && !video.seeking) return resolve()
    const done = (error?: Error): void => {
      clearTimeout(timer)
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('error', onError)
      if (error) reject(error)
      else resolve()
    }
    const onSeeked = (): void => done()
    const onError = (): void => done(new Error(CANNOT_TAKE_FRAME))
    const timer = setTimeout(() => done(new Error(CANNOT_TAKE_FRAME)), SEEK_TIMEOUT_MS)
    video.addEventListener('seeked', onSeeked)
    video.addEventListener('error', onError)
    video.currentTime = seconds
  })
}

/** The frame the video shows now, drawn no larger than `maxSide` on its longer side, in the video's own shape. */
export function drawFrame(video: HTMLVideoElement, maxSide: number): HTMLCanvasElement {
  const { videoWidth: width, videoHeight: height } = video
  if (width <= 0 || height <= 0) throw new Error(CANNOT_TAKE_FRAME)
  const scale = Math.min(1, maxSide / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error(CANNOT_TAKE_FRAME)
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
  return canvas
}

/** The frame the video shows now as a small picture the page may show (a data address). */
export const frameDataUrl = (video: HTMLVideoElement, side: number): string => drawFrame(video, side).toDataURL('image/jpeg', 0.7)

/** The frame the video shows now as a JPEG, ready to be kept in the library: at its full size for a cover, smaller when it is taken for the AI to look at. */
export async function frameJpeg(video: HTMLVideoElement, name: string, maxSide = COVER_MAX_SIDE, quality = 0.92): Promise<{ base64: string; name: string }> {
  const canvas = drawFrame(video, maxSide)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  if (!blob) throw new Error(CANNOT_TAKE_FRAME)
  return { base64: await fileToBase64(new File([blob], name, { type: 'image/jpeg' })), name }
}

/** A second, unseen player of the same loaded video, for the row of small frames: the one on the screen is never moved by it. */
export function loadSilentVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    video.muted = true
    video.preload = 'auto'
    video.playsInline = true
    video.addEventListener('loadeddata', () => resolve(video), { once: true })
    video.addEventListener('error', () => reject(new Error(CANNOT_TAKE_FRAME)), { once: true })
    video.src = url
  })
}
