import { useEffect, useRef, useState } from 'react'
import { bindPlayback, holdVideo, shownState, type PieceReader, type Playback, type PlayState } from './video-source'

const IDLE: PlayState = { at: 'idle' }

/**
 * The playing of a video in one place of a screen (`bindPlayback`), stopped when the place shows another video or is left (`shownState`). `read` gives the
 * pieces of a video that is not in the library (the scenes of an AI video); `mediaId` is then any name that is only this file's.
 */
export function usePlayback(mediaId: string, mime: string, read?: PieceReader): { state: PlayState; play: () => void; failed: (message: string) => void } {
  const [shown, setShown] = useState<{ id: string; state: PlayState }>({ id: mediaId, state: IDLE })
  const playback = useRef<Playback | null>(null)
  const reader = useRef(read)
  reader.current = read
  useEffect(() => bindPlayback(mediaId, mime, (state) => setShown({ id: mediaId, state }), playback, (id, type) => holdVideo(id, type, reader.current)), [mediaId, mime])
  return {
    state: shownState(shown, mediaId),
    play: () => playback.current?.play(),
    failed: (message) => playback.current?.failed(message)
  }
}
