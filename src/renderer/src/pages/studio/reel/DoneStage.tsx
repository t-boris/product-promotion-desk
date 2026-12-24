import { useEffect, useRef, useState } from 'react'
import { call, useAction } from '../../../hooks'
import { Button, ErrorNote } from '../../../ui'
import { useThumb } from '../../review/useMedia'
import { useDesk } from './desk'
import { Own, ReelNote } from './parts'
import { SceneThumb } from './MakingStage'
import { RedoBox } from './RedoBox'
import { ReelPlayer, type Seek } from './ReelPlayer'
import { scenesOf } from './reel-view'

/** The finished video: watch it, put it into a post, show its file, or make one scene of it again. */
export function DoneStage({ postHref }: { /** The post the video goes to: the one it was started from, or a new one. */ postHref: string }) {
  const { reel } = useDesk()
  const video = reel.video
  /** The scene the owner opened; undefined until then, so that a failed attempt is shown at once and can be closed. */
  const [open, setOpen] = useState<string | null | undefined>(undefined)
  const [seek, setSeek] = useState<Seek>({ at: 0, n: 0 })
  // A version was chosen: the question under its scene is answered.
  const compared = useRef(false)
  useEffect(() => {
    if (compared.current && reel.redo === null) setOpen(null)
    compared.current = reel.redo?.state === 'compare'
  }, [reel.redo])
  const poster = useThumb(video?.mediaId, 720)
  const [reveal, revealing] = useAction(async (id: string) => {
    await call('media.reveal', { id })
  })
  if (!video) return null
  const scenes = scenesOf(reel)
  const chosen = reel.redo && (reel.redo.state !== 'failed' || open === undefined) ? reel.redo.sceneId : (open ?? null)
  // The voice may make a scene a little longer than the script says: what is in the video is what was made.
  const parts = scenes.map((scene) => reel.takes.find((take) => take.id === reel.current[scene.id])?.seconds ?? scene.seconds)
  const startOf = (index: number): number => parts.slice(0, index).reduce((sum, seconds) => sum + seconds, 0)
  const making = reel.redo?.state === 'making'
  const fromPost = reel.origin.kind === 'post'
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
              <a className={`btn${chosen && !fromPost ? '' : ' btn-primary'}`} href={postHref} data-testid="reel-to-post">
                {fromPost ? 'Put into the post' : 'Make a post with the video'}
              </a>
            </div>
          </section>
          <section className="card">
            <div className="card-head">
              <h2>Scenes</h2>
              <span className="muted">One can be made again</span>
            </div>
            <div className="rows">
              {scenes.map((scene, i) => (
                <div key={scene.id} data-testid="reel-done-scene">
                  <div className={`reel-line${chosen === scene.id ? ' reel-line-sel' : ''}`}>
                    <SceneThumb scene={scene} />
                    <div className="reel-grow">
                      <b>{`Scene ${i + 1}`}</b> <span className="muted">{`· ${Math.round((parts[i] ?? 0) * 10) / 10} s`}</span> {scene.kind === 'recording' ? <span className="muted">· screen recording</span> : scene.kind === 'screenshot' ? <span className="muted">· screenshot</span> : null}
                      <div className="muted">
                        <Own>{scene.title || scene.shown}</Own>
                      </div>
                    </div>
                    <Button variant="quiet" onClick={() => setSeek((was) => ({ at: startOf(i), n: was.n + 1 }))}>
                      Watch
                    </Button>
                    {chosen !== scene.id && (
                      <Button disabled={making || reel.redo?.state === 'compare'} onClick={() => setOpen(scene.id)} data-testid={`reel-redo-${i + 1}`}>
                        Make again
                      </Button>
                    )}
                  </div>
                  {chosen === scene.id && (
                    <div className="reel-redo">
                      <RedoBox key={scene.id} scene={scene} number={i + 1} onClose={() => setOpen(null)} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </>
  )
}
