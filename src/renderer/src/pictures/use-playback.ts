import { useEffect, useRef, useState } from 'react'
import { bindPlayback, shownState, type Playback, type PlayState } from './video-source'

const IDLE: PlayState = { at: 'idle' }

/** The playing of a video in one place of a screen (`bindPlayback`), stopped when the place shows another video or is left (`shownState`). */
export function usePlayback(mediaId: string, mime: string): { state: PlayState; play: () => void; failed: (message: string) => void } {
  const [shown, setShown] = useState<{ id: string; state: PlayState }>({ id: mediaId, state: IDLE })
  const playback = useRef<Playback | null>(null)
  useEffect(() => bindPlayback(mediaId, mime, (state) => setShown({ id: mediaId, state }), playback), [mediaId, mime])
  return {
    state: shownState(shown, mediaId),
    play: () => playback.current?.play(),
    failed: (message) => playback.current?.failed(message)
  }
}
