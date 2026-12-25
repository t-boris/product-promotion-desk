import { useEffect, useRef, useState, type ComponentPropsWithRef } from 'react'
import type { ReelFile } from '../../../../../shared/reel'
import { usePlayback } from '../../../pictures/use-playback'
import { CANNOT_PLAY, LOADING_THE_VIDEO, loadedPercent, pictureProblem, type PieceReader } from '../../../pictures/video-source'
import { call } from '../../../hooks'
import { IconButton } from '../../../ui'
import { useDesk } from './desk'
import { KeptPart, ReelFrame } from './ReelFrame'
import { clock, keptPart, recordingOf, type Size } from './reel-view'
import { useReelPicture } from './use-reel-picture'

/** How far before its end a fragment counts as played to the end, in seconds: the window tells the time some four times a second. */
const END = 0.08

/** What the player is asked to show from outside: a scene to watch (`n` grows with every press, so the same scene can be watched again). */
export interface Seek {
  at: number
  n: number
}

interface ReelPlayerProps {
  id: string
  mime?: string
  read?: PieceReader
  poster: string | null | undefined
  name: string
  size: Size
  height: number
  from?: number
  to: number
  /** The seconds of each part, in order, from `from` to `to`. */
  parts: readonly number[]
  says?: 'time' | 'scene'
  kept?: ReturnType<typeof keptPart>
  seek?: Seek
}

/** The playing of a fragment: where it is now, the button's press, and what the window's own player is told and tells (`screen`). */
function useFragment({ id, mime, read, from, to, seek }: Pick<ReelPlayerProps, 'id' | 'read' | 'to' | 'seek'> & { mime: string; from: number }) {
  const { state, play, failed } = usePlayback(id, mime, read)
  const video = useRef<HTMLVideoElement | null>(null)
  const start = useRef(from)
  const [playing, setPlaying] = useState(false)
  const [at, setAt] = useState(from)

  const playFrom = (moment: number): void => {
    start.current = moment
    setAt(moment)
    if (video.current) {
      video.current.currentTime = moment
      void video.current.play().catch(() => undefined)
    } else play()
  }
  // Another fragment starts from its own beginning.
  useEffect(() => {
    start.current = from
    setAt(from)
    video.current?.pause()
    if (video.current) video.current.currentTime = from
  }, [from, to])
  useEffect(() => {
    if (seek && seek.n > 0) playFrom(seek.at)
  }, [seek?.n])

  const toggle = (): void => {
    if (playing) return video.current?.pause()
    playFrom(at >= to - END ? from : at)
  }
  const screen: ComponentPropsWithRef<'video'> = {
    ref: video,
    onError: () => failed(CANNOT_PLAY),
    onLoadedMetadata: (event) => {
      const problem = pictureProblem(event.currentTarget.videoWidth)
      if (problem) return failed(problem)
      event.currentTarget.currentTime = start.current
    },
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onTimeUpdate: (event) => {
      const now = event.currentTarget.currentTime
      setAt(Math.min(now, to))
      if (now >= to - END) event.currentTarget.pause()
    }
  }
  return { state, playing, at, toggle, screen }
}

function LoadingNote({ share }: { share: number }) {
  const percent = loadedPercent(share)
  return (
    <span className="reel-player-note" role="status">
      {LOADING_THE_VIDEO}
      {percent !== null && <span aria-hidden="true">{` ${percent}%`}</span>}
    </span>
  )
}

/** The parts of a fragment as a line, lit up to the moment that is shown, and beside them the times or the scene that is on. */
function PlayedParts({ parts, says = 'time', from, to, at, playing }: Pick<ReelPlayerProps, 'parts' | 'says' | 'to'> & { from: number; at: number; playing: boolean }) {
  // The part that is on: the last one that has begun.
  let begun = from
  const on = Math.max(0, parts.findIndex((seconds) => (begun += seconds) > at + 0.001))
  return (
    <>
      <span className="reel-length" aria-hidden="true">
        {parts.map((seconds, i) => (
          <i key={i} className={(playing || at > from) && i <= on ? 'on' : ''} style={{ flex: seconds }} />
        ))}
      </span>
      <span className="muted">{says === 'scene' ? `Scene ${on + 1} of ${parts.length}` : `${clock(from)}–${clock(to)}`}</span>
    </>
  )
}

/**
 * A moving picture of a video's work, played where it is shown: the finished video, one version of a scene, the recording of the site or a fragment
 * of it (`from` to `to`). It is loaded in pieces when it is first played. The bar under it holds the play button, the parts it is made of (scenes or
 * steps), and either the times of the fragment or the scene that is on.
 */
export function ReelPlayer({ id, mime = 'video/mp4', read, poster, name, size, height, from = 0, to, parts, says, kept = null, seek }: ReelPlayerProps) {
  const { state, playing, at, toggle, screen } = useFragment({ id, mime, read, from, to, seek })
  return (
    <div className="reel-player" data-testid="reel-player">
      <ReelFrame size={size} height={height} className="reel-screen">
        {state.at === 'ready' ? <video src={state.url} autoPlay playsInline aria-label="Video" {...screen} /> : poster && <img className="reel-art" src={poster} alt={name} translate="no" />}
        <KeptPart part={kept} />
        {state.at === 'loading' && <LoadingNote share={state.share} />}
      </ReelFrame>
      <div className="reel-player-bar">
        <IconButton icon={playing ? 'pause' : 'play'} label={playing ? 'Pause' : 'Watch'} onClick={toggle} disabled={state.at === 'loading'} data-testid="reel-play" />
        <PlayedParts parts={parts} says={says} from={from} to={to} at={at} playing={playing} />
      </div>
      {state.at === 'failed' && (
        <p className="hint bad" role="alert">
          {state.message}
        </p>
      )}
    </div>
  )
}

/** Reads a file of a video in pieces. The name the player keeps it by is not the file's, so the file is held here. */
const reader =
  (reelId: string, file: ReelFile): PieceReader =>
  (_id, offset) =>
    call('reels.read', { id: reelId, file, offset })

/** The parts of the visit's steps that lie in a fragment of the recording, in seconds; the whole fragment when the steps are not known. */
export function stepParts(steps: readonly { from: number | null; to: number | null }[], from: number, to: number): number[] {
  const parts = steps.flatMap((step) => (step.from === null || step.to === null ? [] : [Math.min(step.to, to) - Math.max(step.from, from)])).filter((seconds) => seconds > 0.05)
  return parts.length > 0 ? parts : [Math.max(0.1, to - from)]
}

/** The recording of the site, or a fragment of it. */
export function RecordingPlayer({ from = 0, to, height, crop = true }: { from?: number; to?: number; height: number; /** Marks what stays in the video when its shape is another. */ crop?: boolean }) {
  const { reel } = useDesk()
  const recording = recordingOf(reel)
  // A cut makes another file: it is loaded and drawn again.
  const stamp = recording ? `${reel.visit?.startedAt}:${recording.seconds}:${recording.cuts.length}` : null
  const poster = useReelPicture(reel.id, { kind: 'recording' }, stamp)
  if (!recording) return null
  const end = to ?? recording.seconds
  return (
    <ReelPlayer
      id={`reel:${reel.id}:recording:${stamp}`}
      read={reader(reel.id, { kind: 'recording' })}
      poster={poster}
      name=""
      size={recording}
      height={height}
      from={from}
      to={end}
      parts={stepParts(reel.visit?.steps ?? [], from, end)}
      kept={crop ? keptPart(recording, reel.shape) : null}
    />
  )
}

/** One made version of a scene. */
export function TakePlayer({ takeId, seconds, size, height }: { takeId: string; seconds: number; size: Size; height: number }) {
  const { reel } = useDesk()
  const poster = useReelPicture(reel.id, { kind: 'take', takeId }, takeId)
  return <ReelPlayer id={`reel:${reel.id}:take:${takeId}`} read={reader(reel.id, { kind: 'take', takeId })} poster={poster} name="" size={size} height={height} to={seconds} parts={[seconds]} />
}
