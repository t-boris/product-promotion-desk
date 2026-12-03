import { usePlayback } from './use-playback'
import { CANNOT_PLAY, LOADING_THE_VIDEO, MAX_PLAY_BYTES, PLAY_THE_VIDEO, TOO_LARGE_TO_PLAY, loadedPercent, pictureProblem, type PlayState } from './video-source'
import { VideoTile } from './VideoTile'
import './video-tile.css'

/** What is said over the frame: the video loading (polite), why it does not play (at once), or that it is too large to load. */
function PlayNote({ state, tooLarge }: { state: PlayState; tooLarge: boolean }) {
  if (!tooLarge && state.at === 'loading') {
    const percent = loadedPercent(state.share)
    return (
      <span className="playable-video-state small" role="status" data-testid="video-play-note">
        {LOADING_THE_VIDEO}
        {/* Shown, not read out: a screen reader would read every piece's new number (some 75 for a large video). */}
        {percent !== null && <span aria-hidden="true">{` ${percent}%`}</span>}
      </span>
    )
  }
  const text = tooLarge ? TOO_LARGE_TO_PLAY : state.at === 'failed' ? state.message : null
  if (!text) return null
  return (
    <span className="playable-video-state small" role={state.at === 'failed' ? 'alert' : 'status'} data-testid="video-play-note">
      {text}
    </span>
  )
}

/**
 * A video of the library that plays where it is shown: its frame with a play mark until it is pressed, then the video itself with the system's
 * controls. It fills the box it is put in; `whole`: the video is shown whole, on black where its shape leaves room (as Reels and Stories show a
 * video of another shape), otherwise it fills the box (a tile among pictures). A video too large to load, or of a format the window does not play,
 * is said so.
 */
export function PlayableVideo({ mediaId, mime, name, bytes, poster, whole = false }: { mediaId: string; mime: string; name: string; bytes?: number; poster: string | null | undefined; whole?: boolean }) {
  const { state, play, failed } = usePlayback(mediaId, mime)
  const tooLarge = bytes !== undefined && bytes > MAX_PLAY_BYTES
  return (
    <div className={`playable-video${whole ? ' whole' : ''}`} data-testid="playable-video">
      {state.at === 'ready' ? (
        <video
          src={state.url}
          controls
          autoPlay
          playsInline
          aria-label={`Video: ${name}`}
          onError={() => failed(CANNOT_PLAY)}
          // A video whose picture the window cannot decode but whose sound it can (a ProRes MOV with sound) gives no error: it would play over black.
          onLoadedMetadata={(event) => {
            const problem = pictureProblem(event.currentTarget.videoWidth)
            if (problem) failed(problem)
          }}
          data-testid="video-player"
        />
      ) : tooLarge ? (
        <VideoTile poster={poster} name={name} />
      ) : (
        <button type="button" className="playable-video-start" onClick={play} disabled={state.at === 'loading'} aria-label={`${PLAY_THE_VIDEO}: ${name}`} title={PLAY_THE_VIDEO} data-testid="video-play">
          <VideoTile poster={poster} name={name} />
        </button>
      )}
      <PlayNote state={state} tooLarge={tooLarge} />
    </div>
  )
}
