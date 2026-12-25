import { useEffect, useRef, useState, type RefObject } from 'react'
import type { VideoCover } from '../../../../shared/types'
import { clampCoverTime, coverFileName, coverTimeLabel } from '../../../../shared/video-cover'
import { call, useAction } from '../../hooks'
import { frameJpeg, seekTo } from '../../pictures/cover-frame'
import { usePlayback } from '../../pictures/use-playback'
import { frameBox } from '../../pictures/video-frame'
import { CANNOT_PLAY, LOADING_THE_VIDEO, loadedPercent, pictureProblem, type PlayState } from '../../pictures/video-source'
import { Button, ErrorNote } from '../../ui'
import { toAttachment } from './PostEditorParts'
import { useCoverWindow } from './use-cover-window'
import { useFrameStrip, type StripFrame } from './use-frame-strip'
import './video-cover.css'

/** The height of the video in the window where a frame is chosen; its width follows the video's shape. */
const STAGE_HEIGHT = 420

/** The player of the window, the length of its video, and the moment it stands on. */
interface CoverMoment {
  player: RefObject<HTMLVideoElement | null>
  /** Null until the video is known. */
  durationMs: number | null
  atMs: number
  standAtStart: (video: HTMLVideoElement) => void
  moveTo: (atMs: number) => void
}

/** `failed`: told why, when the video has no picture this window can show. */
function useCoverMoment(startAtMs: number, failed: (message: string) => void): CoverMoment {
  const player = useRef<HTMLVideoElement | null>(null)
  const [durationMs, setDurationMs] = useState<number | null>(null)
  const [atMs, setAtMs] = useState(startAtMs)

  /** The video is known: it stands on the moment the window was opened with. */
  const standAtStart = (video: HTMLVideoElement): void => {
    const problem = pictureProblem(video.videoWidth)
    if (problem) return failed(problem)
    const length = Number.isFinite(video.duration) ? Math.round(video.duration * 1000) : 0
    setDurationMs(length)
    const start = clampCoverTime(startAtMs, length)
    setAtMs(start)
    video.currentTime = start / 1000
  }

  const moveTo = (next: number): void => {
    const at = clampCoverTime(next, durationMs ?? 0)
    setAtMs(at)
    if (player.current) player.current.currentTime = at / 1000
  }
  return { player, durationMs, atMs, standAtStart, moveTo }
}

/**
 * The window where the cover is chosen: the video large, standing on the moment chosen; a row of its frames to jump to; a slider for the exact moment;
 * "Use this frame" keeps the frame shown as a picture of the library and gives it back with its moment. The video is the one loaded for playing
 * (`usePlayback`), so nothing is read that the window would not read to play it; a video the window cannot play says so here.
 */
export function VideoCoverChooser({ productId, mediaId, mime, name, ratio, startAtMs, onChoose, onClose }: { productId: string; mediaId: string; mime: string; name: string; ratio: number; startAtMs: number; onChoose: (cover: VideoCover) => void; onClose: () => void }) {
  const { state, play, failed } = usePlayback(mediaId, mime)
  const { player, durationMs, atMs, standAtStart, moveTo } = useCoverMoment(startAtMs, failed)
  const url = state.at === 'ready' ? state.url : null

  // The video is loaded as soon as the window opens: there is nothing to choose from without it.
  useEffect(() => play(), [mediaId, mime])
  const { root, openNow } = useCoverWindow(onClose)
  const strip = useFrameStrip(url, durationMs)

  const [use, using] = useAction(async () => {
    const video = player.current
    if (!video || durationMs === null) return
    await seekTo(video, atMs / 1000)
    // The moment kept is the one the video really stands on, which is the frame the owner sees.
    const moment = clampCoverTime(Math.round(video.currentTime * 1000), durationMs)
    const jpeg = await frameJpeg(video, coverFileName(name, moment))
    const item = await call('media.add', { productId, name: jpeg.name, base64: jpeg.base64, origin: 'frame', description: `The cover of the video ${name}` })
    // A frame that was being kept when the window was closed is not chosen after all.
    if (openNow.current) onChoose({ atMs: moment, picture: toAttachment(item) })
  })

  const ready = url !== null && durationMs !== null
  // A press on the scrim closes the window; a press inside it does not.
  const closeOnScrim = (event: { target: EventTarget; currentTarget: EventTarget }): void => {
    if (event.target === event.currentTarget) onClose()
  }
  return (
    <div className="modal-backdrop" onMouseDown={closeOnScrim} data-testid="video-cover-backdrop">
      <div className="modal video-cover-chooser" role="dialog" aria-modal="true" aria-label="Choose the cover" tabIndex={-1} ref={root} data-testid="video-cover-chooser">
        <h2>Choose the cover</h2>
        <div className="video-cover-stage" style={frameBox(ratio, STAGE_HEIGHT)} data-testid="video-cover-stage">
          {url ? <CoverVideo player={player} url={url} name={name} onLoaded={standAtStart} onFailed={() => failed(CANNOT_PLAY)} /> : <CoverLoading state={state} />}
        </div>
        {ready && <MomentChoice strip={strip} atMs={atMs} durationMs={durationMs} onMove={moveTo} />}
        <ErrorNote error={using.error} />
        <div className="row modal-actions">
          <Button onClick={onClose} data-testid="video-cover-cancel">
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void use()} disabled={!ready || using.busy} data-testid="video-cover-use">
            Use this frame
          </Button>
        </div>
      </div>
    </div>
  )
}

/** The video large, without sound and without controls: it stands where the row and the slider put it. */
function CoverVideo({ player, url, name, onLoaded, onFailed }: { player: RefObject<HTMLVideoElement | null>; url: string; name: string; onLoaded: (video: HTMLVideoElement) => void; onFailed: () => void }) {
  return <video ref={player} src={url} muted playsInline preload="auto" aria-label={`Video: ${name}`} onError={onFailed} onLoadedMetadata={(event) => onLoaded(event.currentTarget)} data-testid="video-cover-player" />
}

/** In place of the video until it is loaded: how far it is, or why it cannot be shown. */
function CoverLoading({ state }: { state: PlayState }) {
  const percent = state.at === 'loading' ? loadedPercent(state.share) : null
  return (
    <span className="muted small" role="status" data-testid="video-cover-loading">
      {state.at === 'failed' ? state.message : LOADING_THE_VIDEO}
      {percent !== null && <span aria-hidden="true">{` ${percent}%`}</span>}
    </span>
  )
}

/** The moment of the cover: a row of frames to jump to, and a slider for the exact one. */
function MomentChoice({ strip, atMs, durationMs, onMove }: { strip: readonly StripFrame[]; atMs: number; durationMs: number; onMove: (atMs: number) => void }) {
  return (
    <>
      <div className="video-cover-strip" data-testid="video-cover-strip">
        {strip.map((frame) => (
          <button type="button" key={frame.atMs} className="video-cover-frame" onClick={() => onMove(frame.atMs)} aria-label={`The frame at ${coverTimeLabel(frame.atMs)}`} title={coverTimeLabel(frame.atMs)}>
            <img src={frame.url} alt="" />
          </button>
        ))}
      </div>
      <label className="video-cover-slider">
        <span className="sr-only">The moment of the cover</span>
        <input type="range" min={0} max={Math.max(0, durationMs - 50)} step={10} value={atMs} onChange={(event) => onMove(Number(event.target.value))} data-testid="video-cover-slider" />
        <span className="small video-cover-time" data-testid="video-cover-time">
          {coverTimeLabel(atMs)} / {coverTimeLabel(durationMs)}
        </span>
      </label>
    </>
  )
}
