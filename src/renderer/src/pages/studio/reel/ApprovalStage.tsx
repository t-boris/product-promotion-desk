import { useState, type ReactNode } from 'react'
import { scriptSeconds, type ReelVisual } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Badge, Button } from '../../../ui'
import { ConfirmMakeSheet } from './ConfirmMakeSheet'
import { useDesk } from './desk'
import { Kv, Own, ReelNote, StageFoot } from './parts'
import { DeleteRecordingSheet } from './RecordingTools'
import { SHAPE_NAME, asSentences, chosenService, isApproved, isCropped, isSiteVisual, lackOf, languageName, numbersOf, recordingOf, sceneList, sceneNumbers, scenesOf, siteOnly, type Lack } from './reel-view'
import { DeleteShotSheet, stepOfVisual } from './ShotTools'
import { VisualLook } from './VisualCard'
import { SETTINGS_HREF } from './VoiceFields'

/** What is missing before the video can be made: the title, what it means and the button to the Settings. */
function lackWords(lack: Lack, service: string | null, animated: string): { title: string; says: string; button: string } {
  switch (lack) {
    case 'video_service':
      return { title: 'No service for video generation is chosen.', says: `It is needed for ${animated}: they have to be animated. The script and the visuals are kept. Choose a service and enter its key to go on.`, button: 'Open Settings' }
    case 'video_key':
      return { title: `There is no working key for ${service ?? 'the video service'}.`, says: `It is needed for ${animated}. The script and the visuals are kept. Enter the key in Settings: the steps to get it are beside the field.`, button: 'Enter the key' }
    case 'voice_service':
      return { title: 'No voice service is chosen.', says: 'The voice-over is required, so no video is made without it and no paid generation starts. The script and the visuals are kept.', button: 'Open Settings' }
    case 'voice_key':
      return { title: `There is no working key for the voice-over: ${service ?? 'the voice service'}.`, says: 'The voice-over is required for every video, so no video is made without it and no paid generation starts. The key of the video service is not used for the voice-over.', button: 'Enter the voice key' }
  }
}

/** One screenshot or part of the recording as it goes into the video, with the way to drop it. */
function SiteMaterial({ visual }: { visual: ReelVisual }) {
  const { reel, go } = useDesk()
  const [deleting, setDeleting] = useState(false)
  const recorded = visual.source === 'recording'
  const step = stepOfVisual(reel.visit?.steps ?? [], visual)
  const scenes = sceneList(sceneNumbers(reel, visual.sceneIds))
  const cropped = isCropped(reel).site
  return (
    <section className="card stack">
      <div className="row reel-between">
        <h2>{`${recorded ? 'Screen recording' : 'Screenshot'} · ${scenes}`}</h2>
        {isApproved(visual) ? <Badge tone="good">Approved</Badge> : <Badge tone="warn">Not approved</Badge>}
      </div>
      <VisualLook visual={visual} height={260} />
      <p className="hint">
        <span>{recorded ? 'The recording itself is shown.' : 'As it is, only the frame moves.'}</span> {cropped && <span>The bright part of the frame stays in the video.</span>}
      </p>
      <div className="row">
        {recorded ? (
          recordingOf(reel) && (
            <>
              <Button variant="quiet" onClick={() => go('visuals')}>
                Cut out a part…
              </Button>
              <Button variant="quiet" onClick={() => setDeleting(true)}>
                Delete the recording…
              </Button>
            </>
          )
        ) : (
          step && (
            <Button variant="quiet" onClick={() => setDeleting(true)}>
              Delete the screenshot…
            </Button>
          )
        )}
      </div>
      {deleting && (recorded ? <DeleteRecordingSheet onClose={() => setDeleting(false)} /> : step && <DeleteShotSheet step={step} onClose={() => setDeleting(false)} />)}
    </section>
  )
}

/** Everything the video is made of on one page: the owner approves it exactly as it is, then sees the price. */
export function ApprovalStage() {
  const { reel, services, act, go, busy } = useDesk()
  const [confirming, setConfirming] = useState(false)
  const scenes = scenesOf(reel)
  const local = siteOnly(reel)
  const waiting = reel.visuals.filter((visual) => !isApproved(visual))
  const approved = reel.approval.state === 'approved'
  const lack = lackOf(reel, services)
  const animated = sceneList(numbersOf(scenes, 'animated'))
  const video = chosenService(services, 'video')
  const voice = chosenService(services, 'voice')
  const drawn = reel.visuals.filter((visual) => !isSiteVisual(visual))
  const cropped = isCropped(reel)
  const voiceName = voice?.voices.find((candidate) => candidate.id === reel.voice)?.name
  const noVoice = voice !== null && services !== undefined && reel.voice === null

  let top: ReactNode = null
  if (waiting.length > 0) {
    top = (
      <ReelNote
        tone="warn"
        title={
          <>
            <span>Not approved:</span> <Own>{waiting.map((visual) => visual.name).join(', ')}</Own>
          </>
        }
        actions={<Button onClick={() => go('visuals')}>Open the visuals</Button>}
      >
        <p>Screenshots and screen recordings are approved like the other visuals. Until all of them are, the video cannot be made.</p>
      </ReelNote>
    )
  } else if (reel.approval.state === 'stale') {
    top = (
      <ReelNote tone="warn" title="Something changed after your approval.">
        <p>
          <span>Check the script and the visuals and approve them again.</span> {reel.video && <span>The video made before is kept.</span>}
        </p>
      </ReelNote>
    )
  } else if (lack) {
    const words = lackWords(lack, (lack.startsWith('video') ? video : voice)?.label ?? null, animated)
    top = (
      <ReelNote
        tone="warn"
        title={words.title}
        testId="reel-lack"
        actions={
          <a className="btn btn-primary" href={SETTINGS_HREF}>
            {words.button}
          </a>
        }
      >
        <p>{words.says}</p>
      </ReelNote>
    )
  } else if (noVoice) {
    top = (
      <ReelNote tone="warn" title="No voice is chosen." actions={<Button onClick={() => go('script')}>Choose a voice</Button>}>
        <p>The voice-over is required. Choose the voice beside the script.</p>
      </ReelNote>
    )
  } else if (approved) {
    top = (
      <ReelNote tone="good" title="You approved the script and all visuals.">
        <p>{local ? 'The video service is not needed for this video. Nothing has been sent to the voice service yet.' : 'Nothing has been sent to the video service or to the voice service yet.'}</p>
      </ReelNote>
    )
  } else if (local) {
    top = (
      <ReelNote title="The video service and its key are not needed.">
        <p>All scenes are made of the site's material, and this Mac puts the video together. Only the voice-over is paid.</p>
      </ReelNote>
    )
  }
  const says =
    waiting.length > 0
      ? 'You can approve once all visuals are approved.'
      : approved && !lack && !noVoice
        ? local
          ? 'Before anything is sent you will see the price of the voice-over and who gets the text.'
          : 'Before anything is sent you will see the price and who gets what, for the video and for the voice-over.'
        : approved
          ? local
            ? 'This video does not need the video service, but the voice-over is required.'
            : 'The script and the visuals can be prepared now. This video needs both services with working keys.'
          : 'Your approval covers the script, the visuals, the screenshots and the recording shown here.'
  return (
    <>
      {top}
      <div className="reel-with-side">
        <section className="card">
          <div className="card-head">
            <h2>{`Script · ${scriptSeconds(scenes)} s`}</h2>
            <Button onClick={() => go('script')}>Change</Button>
          </div>
          <div className="rows">
            {scenes.map((scene, i) => (
              <div key={scene.id} className="reel-scene-read">
                <span className="muted">{`${i + 1} · ${scene.seconds} s`}</span>
                <div className="reel-tight">
                  <div translate="no">{asSentences(scene.shown, scene.happens)}</div>
                  <div className="reel-said" translate="no">
                    {scene.words}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
        <aside className="stack">
          {drawn.length > 0 && (
            <section className="card stack">
              <div className="row reel-between">
                <h2>Visuals</h2>
                <Button onClick={() => go('visuals')}>Change</Button>
              </div>
              <div className="reel-mini">
                {drawn.map((visual) => (
                  <div key={visual.id}>
                    <VisualLook visual={visual} height={96} />
                    <Own>{visual.name}</Own>
                    {isApproved(visual) ? <Badge tone="good">Approved</Badge> : <Badge tone="warn">Not approved</Badge>}
                  </div>
                ))}
              </div>
            </section>
          )}
          {reel.visuals.filter(isSiteVisual).map((visual) => (
            <SiteMaterial key={visual.id} visual={visual} />
          ))}
          <section className="card stack">
            <h2>Video</h2>
            <Kv
              rows={[
                {
                  name: 'Shape of the video',
                  value: reel.shape ? (cropped.site || (cropped.made && !local) ? `${SHAPE_NAME[reel.shape]}, ${reel.shape}, with cropped edges` : `${SHAPE_NAME[reel.shape]}, ${reel.shape}`) : 'Not chosen'
                },
                { name: 'Video service', value: local ? 'Not needed for this video' : video ? <><Own>{video.label}</Own>{lack === 'video_key' && <span>, no key</span>}</> : 'Not chosen' },
                {
                  name: 'Voice-over',
                  value: voice ? (
                    <>
                      <Own>{[languageName(reel.language), voiceName].filter(Boolean).join(', ')}</Own>
                      <div className="muted">
                        <Own>{voice.label}</Own>
                        {!lack || lack !== 'voice_key' ? null : <span>, no key</span>}
                      </div>
                    </>
                  ) : (
                    'No service chosen'
                  )
                },
                { name: 'Subtitles', value: 'The same words' },
                { name: 'Music', value: 'None' }
              ]}
            />
          </section>
        </aside>
      </div>
      <StageFoot says={says}>
        {approved ? (
          <Button variant="primary" disabled={busy || lack !== null || noVoice || !services} onClick={() => setConfirming(true)} data-testid="reel-make">
            Make the video…
          </Button>
        ) : (
          <Button variant="primary" disabled={busy || waiting.length > 0} onClick={() => void act(() => call('reels.approve', { id: reel.id }))} data-testid="reel-approve">
            Approve the script and the visuals
          </Button>
        )}
      </StageFoot>
      {confirming && <ConfirmMakeSheet scope={{ kind: 'video' }} onClose={() => setConfirming(false)} />}
    </>
  )
}
