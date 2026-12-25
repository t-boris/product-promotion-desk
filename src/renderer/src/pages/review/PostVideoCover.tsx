import { noteProblem } from '../../../../shared/problems'
import { useEffect, useId, useRef, useState } from 'react'
import type { Attachment, VideoCover } from '../../../../shared/types'
import { videoShapeOf } from '../../../../shared/video-shape'
import { clampCoverTime, coverVideoOf, COVER_FIRST_FRAME, COVER_HINT, COVER_TOO_LARGE, coverFileName, coverTimeLabel, stripTimes } from '../../../../shared/video-cover'
import { call, useAction, useQuery } from '../../hooks'
import { frameDataUrl, frameJpeg, loadSilentVideo, seekTo } from '../../pictures/cover-frame'
import { nextFocus } from '../../pictures/picture-viewer'
import { frameBox } from '../../pictures/video-frame'
import { usePlayback } from '../../pictures/use-playback'
import { CANNOT_PLAY, LOADING_THE_VIDEO, MAX_PLAY_BYTES, loadedPercent, pictureProblem } from '../../pictures/video-source'
import { Button, ErrorNote, Hint } from '../../ui'
import { toAttachment } from './PostEditorParts'
import { useThumb } from './useMedia'
import './video-cover.css'

/** The height of the video in the window where a frame is chosen; its width follows the video's shape. */
const STAGE_HEIGHT = 420
/** The longer side of a small frame of the row. */
const STRIP_SIDE = 160

/**
 * The cover of the post's one video, under it: the frame chosen (small, with its moment) or that none is, "Choose the cover…" which opens the window
 * where a frame is picked, and "Back to the first frame" which takes the choice off. `bytes`: the video's size, when the library knows it (a video too
 * large to load into the window cannot have a frame taken here, and says so). `ratio`: the video's shape, for the frames shown.
 */
export function PostVideoCover({ productId, video, bytes, ratio, cover, onChange, disabled }: { productId: string; video: Attachment; bytes?: number; ratio: number; cover: VideoCover | null; onChange: (cover: VideoCover | null) => void; disabled: boolean }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const shown = useThumb(cover?.picture.mediaId, 160)
  const tooLarge = bytes !== undefined && bytes > MAX_PLAY_BYTES
  return (
    <section className="video-cover" aria-labelledby={`${id}-title`} data-testid="video-cover">
      <span className="field-label" id={`${id}-title`}>
        Cover
      </span>
      <div className="video-cover-row">
        {cover && (
          <div className="video-cover-thumb" style={frameBox(ratio, 72)} data-testid="video-cover-thumb">
            {shown && <img src={shown} alt={`The cover: the frame at ${coverTimeLabel(cover.atMs)}`} />}
          </div>
        )}
        <span className="small" data-testid="video-cover-state">
          {cover ? `The frame at ${coverTimeLabel(cover.atMs)}` : COVER_FIRST_FRAME}
        </span>
      </div>
      {!disabled && video.mediaId && !tooLarge && (
        <div className="quick-own-actions">
          <Button onClick={() => setOpen(true)} data-testid="video-cover-choose">
            Choose the cover…
          </Button>
          {cover && (
            <Button onClick={() => onChange(null)} data-testid="video-cover-clear">
              Back to the first frame
            </Button>
          )}
        </div>
      )}
      {!disabled && tooLarge && <Hint data-testid="video-cover-too-large">{COVER_TOO_LARGE}</Hint>}
      <Hint>{COVER_HINT}</Hint>
      {open && video.mediaId && (
        <VideoCoverChooser
          productId={productId}
          mediaId={video.mediaId}
          mime={video.mime}
          name={video.name}
          ratio={ratio}
          startAtMs={cover?.atMs ?? 0}
          onChoose={(chosen) => {
            onChange(chosen)
            setOpen(false)
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </section>
  )
}

/**
 * The cover of a post written in the editor: offered while the post carries one video (which video a cover is of is then plain), with the video's size
 * and shape read from its row of the library.
 */
export function PostVideoCoverOf({ productId, attachments, cover, onChange, disabled }: { productId: string; attachments: readonly Attachment[]; cover: VideoCover | null; onChange: (cover: VideoCover | null) => void; disabled: boolean }) {
  const video = coverVideoOf(attachments)
  const found = useQuery('media.item', { id: video?.mediaId ?? '' }, ['media'], { skip: !video?.mediaId })
  if (!video?.mediaId) return null
  const row = found.data?.id === video.mediaId ? found.data : undefined
  const shape = row ? videoShapeOf(row.width, row.height) : null
  return <PostVideoCover productId={productId} video={video} bytes={row?.bytes} ratio={shape?.ratio ?? 9 / 16} cover={cover} onChange={onChange} disabled={disabled} />
}

/**
 * The window where the cover is chosen: the video large, standing on the moment chosen; a row of its frames to jump to; a slider for the exact moment;
 * "Use this frame" keeps the frame shown as a picture of the library and gives it back with its moment. The video is the one loaded for playing
 * (`usePlayback`), so nothing is read that the window would not read to play it; a video the window cannot play says so here.
 */
export function VideoCoverChooser({ productId, mediaId, mime, name, ratio, startAtMs, onChoose, onClose }: { productId: string; mediaId: string; mime: string; name: string; ratio: number; startAtMs: number; onChoose: (cover: VideoCover) => void; onClose: () => void }) {
  const { state, play, failed } = usePlayback(mediaId, mime)
  const player = useRef<HTMLVideoElement | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  const [durationMs, setDurationMs] = useState<number | null>(null)
  const [atMs, setAtMs] = useState(startAtMs)
  const [strip, setStrip] = useState<{ atMs: number; url: string }[]>([])
  const url = state.at === 'ready' ? state.url : null

  // The video is loaded as soon as the window opens: there is nothing to choose from without it.
  useEffect(() => play(), [mediaId, mime])

  // Escape closes the window, whatever `onClose` is at that moment; the window takes the focus once, when it opens.
  const close = useRef(onClose)
  close.current = onClose
  // Whether the window is still open: a frame that was being kept when it was closed is not chosen after all.
  const openNow = useRef(true)
  useEffect(() => {
    openNow.current = true
    root.current?.focus()
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close.current()
      } else if (event.key === 'Tab') {
        // Tab stays inside the window while it is open, as in the picture viewer.
        const places = [...(root.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])') ?? [])]
        const next = nextFocus(places.length, places.indexOf(document.activeElement as HTMLElement), event.shiftKey)
        event.preventDefault()
        event.stopPropagation()
        if (next >= 0) places[next].focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      openNow.current = false
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])

  // The row of frames, drawn one after another from a second, unseen player, so the video on the screen stays where the owner put it.
  useEffect(() => {
    if (!url || durationMs === null) return
    let current = true
    setStrip([])
    void (async () => {
      let silent: HTMLVideoElement | null = null
      try {
        silent = await loadSilentVideo(url)
        for (const time of stripTimes(durationMs)) {
          if (!current) break
          await seekTo(silent, time / 1000)
          const frame = { atMs: time, url: frameDataUrl(silent, STRIP_SIDE) }
          if (current) setStrip((before) => [...before, frame])
        }
      } catch (error) {
        // The row is a help: without it the slider still chooses any moment.
        noteProblem('window', 'The row of frames could not be made', error)
      } finally {
        // The unseen player gives the video back, however the row ended.
        silent?.removeAttribute('src')
        silent?.load()
      }
    })()
    return () => {
      current = false
    }
  }, [url, durationMs])

  const moveTo = (next: number): void => {
    const at = clampCoverTime(next, durationMs ?? 0)
    setAtMs(at)
    if (player.current) player.current.currentTime = at / 1000
  }

  const [use, using] = useAction(async () => {
    const video = player.current
    if (!video || durationMs === null) return
    await seekTo(video, atMs / 1000)
    // The moment kept is the one the video really stands on, which is the frame the owner sees.
    const moment = clampCoverTime(Math.round(video.currentTime * 1000), durationMs)
    const jpeg = await frameJpeg(video, coverFileName(name, moment))
    const item = await call('media.add', { productId, name: jpeg.name, base64: jpeg.base64, origin: 'frame', description: `The cover of the video ${name}` })
    if (openNow.current) onChoose({ atMs: moment, picture: toAttachment(item) })
  })

  const percent = state.at === 'loading' ? loadedPercent(state.share) : null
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
          {url ? (
            <video
              ref={player}
              src={url}
              muted
              playsInline
              preload="auto"
              aria-label={`Video: ${name}`}
              onError={() => failed(CANNOT_PLAY)}
              onLoadedMetadata={(event) => {
                const video = event.currentTarget
                const problem = pictureProblem(video.videoWidth)
                if (problem) return failed(problem)
                const length = Number.isFinite(video.duration) ? Math.round(video.duration * 1000) : 0
                setDurationMs(length)
                const start = clampCoverTime(startAtMs, length)
                setAtMs(start)
                video.currentTime = start / 1000
              }}
              data-testid="video-cover-player"
            />
          ) : (
            <span className="muted small" role="status" data-testid="video-cover-loading">
              {state.at === 'failed' ? state.message : LOADING_THE_VIDEO}
              {percent !== null && <span aria-hidden="true">{` ${percent}%`}</span>}
            </span>
          )}
        </div>
        {ready && (
          <>
            <div className="video-cover-strip" data-testid="video-cover-strip">
              {strip.map((frame) => (
                <button type="button" key={frame.atMs} className="video-cover-frame" onClick={() => moveTo(frame.atMs)} aria-label={`The frame at ${coverTimeLabel(frame.atMs)}`} title={coverTimeLabel(frame.atMs)}>
                  <img src={frame.url} alt="" />
                </button>
              ))}
            </div>
            <label className="video-cover-slider">
              <span className="sr-only">The moment of the cover</span>
              <input type="range" min={0} max={Math.max(0, (durationMs ?? 0) - 50)} step={10} value={atMs} onChange={(event) => moveTo(Number(event.target.value))} data-testid="video-cover-slider" />
              <span className="small video-cover-time" data-testid="video-cover-time">
                {coverTimeLabel(atMs)} / {coverTimeLabel(durationMs ?? 0)}
              </span>
            </label>
          </>
        )}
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
