import { useEffect, useRef, useState } from 'react'
import type { Reel } from '../../../../../shared/reel'
import { call, useAction } from '../../../hooks'
import { Button, ErrorNote } from '../../../ui'
import { useThumb } from '../../review/useMedia'
import { useDesk } from './desk'
import { DoneScenes } from './DoneScenes'
import { ReelNote } from './parts'
import { ReelPlayer, type Seek } from './ReelPlayer'
import { scenesOf } from './reel-view'

/** The scene whose box is open: the one that is being made again, or the one the owner opened. */
function useOpenScene(reel: Reel): [string | null, (sceneId: string | null) => void] {
  /** The scene the owner opened; undefined until then, so that a failed attempt is shown at once and can be closed. */
  const [open, setOpen] = useState<string | null | undefined>(undefined)
  // A version was chosen: the question under its scene is answered.
  const compared = useRef(false)
  useEffect(() => {
    if (compared.current && reel.redo === null) setOpen(null)
    compared.current = reel.redo?.state === 'compare'
  }, [reel.redo])
  const chosen = reel.redo && (reel.redo.state !== 'failed' || open === undefined) ? reel.redo.sceneId : (open ?? null)
  return [chosen, setOpen]
}

/** The file of the video: its name and size, the way to it on this Mac, and the way into a post. */
function FinishedFile({ video, postHref, quiet }: { video: NonNullable<Reel['video']>; postHref: string; /** Something else on the page is the main thing to do now. */ quiet: boolean }) {
  const { reel } = useDesk()
  const [reveal, revealing] = useAction(async (id: string) => {
    await call('media.reveal', { id })
  })
  const fromPost = reel.origin.kind === 'post'
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="reel-break" translate="no">
            {video.name}
          </h2>
          <p className="muted">{`${Math.round(video.seconds * 10) / 10} s · ${reel.shape} · ${video.width}×${video.height}`}</p>
        </div>
        <Button disabled={revealing.busy} onClick={() => void reveal(video.mediaId)}>
          Show the file
        </Button>
      </div>
      <ErrorNote error={revealing.error} />
      <div className="row">
        <a className={`btn${quiet && !fromPost ? '' : ' btn-primary'}`} href={postHref} data-testid="reel-to-post">
          {fromPost ? 'Put into the post' : 'Make a post with the video'}
        </a>
      </div>
    </section>
  )
}

/** The finished video: watch it, put it into a post, show its file, or make one scene of it again. */
export function DoneStage({ postHref }: { /** The post the video goes to: the one it was started from, or a new one. */ postHref: string }) {
  const { reel } = useDesk()
  const video = reel.video
  const [chosen, setOpen] = useOpenScene(reel)
  const [seek, setSeek] = useState<Seek>({ at: 0, n: 0 })
  const poster = useThumb(video?.mediaId, 720)
  if (!video) return null
  const scenes = scenesOf(reel)
  // The voice may make a scene a little longer than the script says: what is in the video is what was made.
  const parts = scenes.map((scene) => reel.takes.find((take) => take.id === reel.current[scene.id])?.seconds ?? scene.seconds)
  return (
    <>
      {!chosen && (
        <ReelNote tone="good" title="The video is ready and saved in the product's library.">
          <p>
            {video.siteOnly && <span>The video service was not used.</span>} <span>It is not published: a post still needs your approval.</span>
          </p>
        </ReelNote>
      )}
      {reel.approval.state === 'stale' && (
        <ReelNote tone="warn" title="Something changed after this video was made.">
          <p>The video shown here is the one made before. To make it anew, go through the approval again.</p>
        </ReelNote>
      )}
      <div className="reel-video-pair">
        <section className="card">
          <ReelPlayer id={video.mediaId} poster={poster} name={video.name} size={video} height={440} to={video.seconds} parts={parts} says="scene" seek={seek} />
        </section>
        <div className="stack">
          <FinishedFile video={video} postHref={postHref} quiet={Boolean(chosen)} />
          <DoneScenes scenes={scenes} parts={parts} chosen={chosen} onChoose={setOpen} onWatch={(at) => setSeek((was) => ({ at, n: was.n + 1 }))} />
        </div>
      </div>
    </>
  )
}
