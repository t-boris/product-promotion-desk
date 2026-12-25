import { useEffect, useRef, useState } from 'react'
import type { StudioMaterial } from '../../../../shared/studio'
import { call } from '../../hooks'
import { takeFrames } from './take-frames'

/**
 * Takes frames of each video of the material once, so the AI can look at it. Returns why the frames of a video could not be taken, by the id
 * of its item.
 */
export function useVideoFrames(items: readonly StudioMaterial[], reload: () => void): Record<string, string> {
  const [frameProblems, setFrameProblems] = useState<Record<string, string>>({})
  // Each video is looked at once: its frames are taken in the window and kept by the core. One video at a time; a video the window cannot
  // play is said so on its item and not tried again while the panel is open.
  const taking = useRef(false)
  const tried = useRef(new Set<string>())
  useEffect(() => {
    if (taking.current) return
    const next = items.find((item) => item.kind === 'video' && item.media && item.frames.length === 0 && !tried.current.has(item.id))
    if (!next?.media) return
    taking.current = true
    tried.current.add(next.id)
    void takeFrames(next.media)
      .then((frames) => call('studio.materials.setFrames', { id: next.id, frames }))
      .catch((error: unknown) => setFrameProblems((known) => ({ ...known, [next.id]: error instanceof Error ? error.message : String(error) })))
      .finally(() => {
        taking.current = false
        reload()
      })
  }, [items])

  return frameProblems
}
