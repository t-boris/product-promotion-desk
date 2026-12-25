import { useEffect, useState } from 'react'
import { noteProblem } from '../../../../shared/problems'
import { stripTimes } from '../../../../shared/video-cover'
import { frameDataUrl, loadSilentVideo, seekTo } from '../../pictures/cover-frame'

/** The longer side of a small frame of the row. */
const STRIP_SIDE = 160

/** A small frame of the video, and its moment. */
export interface StripFrame {
  atMs: number
  url: string
}

/** Draws the frames one after another and gives each to `onFrame`, for as long as they are `wanted`. */
async function drawStrip(url: string, durationMs: number, wanted: () => boolean, onFrame: (frame: StripFrame) => void): Promise<void> {
  let silent: HTMLVideoElement | null = null
  try {
    silent = await loadSilentVideo(url)
    for (const time of stripTimes(durationMs)) {
      if (!wanted()) break
      await seekTo(silent, time / 1000)
      const frame = { atMs: time, url: frameDataUrl(silent, STRIP_SIDE) }
      if (wanted()) onFrame(frame)
    }
  } catch (error) {
    // The row is a help: without it the slider still chooses any moment.
    noteProblem('window', 'The row of frames could not be made', error)
  } finally {
    // The unseen player gives the video back, however the row ended.
    silent?.removeAttribute('src')
    silent?.load()
  }
}

/** The row of frames, drawn one after another from a second, unseen player, so the video on the screen stays where the owner put it. */
export function useFrameStrip(url: string | null, durationMs: number | null): StripFrame[] {
  const [strip, setStrip] = useState<StripFrame[]>([])
  useEffect(() => {
    if (!url || durationMs === null) return
    let current = true
    setStrip([])
    void drawStrip(url, durationMs, () => current, (frame) => setStrip((before) => [...before, frame]))
    return () => {
      current = false
    }
  }, [url, durationMs])
  return strip
}
