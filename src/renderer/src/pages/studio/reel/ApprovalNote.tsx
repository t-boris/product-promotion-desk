import { Button } from '../../../ui'
import type { ApprovalStanding } from './approval'
import { useDesk } from './desk'
import { Own, ReelNote } from './parts'
import { numbersOf, sceneList, type Lack } from './reel-view'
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

function LackNote({ lack, standing }: { lack: Lack; standing: ApprovalStanding }) {
  const service = lack.startsWith('video') ? standing.video : standing.voice
  const words = lackWords(lack, service?.label ?? null, sceneList(numbersOf(standing.scenes, 'animated')))
  return (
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
}

function WaitingNote({ names, onOpen }: { names: string; onOpen: () => void }) {
  return (
    <ReelNote
      tone="warn"
      title={
        <>
          <span>Not approved:</span> <Own>{names}</Own>
        </>
      }
      actions={<Button onClick={onOpen}>Open the visuals</Button>}
    >
      <p>Screenshots and screen recordings are approved like the other visuals. Until all of them are, the video cannot be made.</p>
    </ReelNote>
  )
}

/** The one message over the approval: the first thing that stands in the way, or what was approved when nothing does. */
export function ApprovalNote({ standing }: { standing: ApprovalStanding }) {
  const { reel, go } = useDesk()
  const { waiting, lack, noVoice, approved, local } = standing
  if (waiting.length > 0) return <WaitingNote names={waiting.map((visual) => visual.name).join(', ')} onOpen={() => go('visuals')} />
  if (reel.approval.state === 'stale') {
    return (
      <ReelNote tone="warn" title="Something changed after your approval.">
        <p>
          <span>Check the script and the visuals and approve them again.</span> {reel.video && <span>The video made before is kept.</span>}
        </p>
      </ReelNote>
    )
  }
  if (lack) return <LackNote lack={lack} standing={standing} />
  if (noVoice) {
    return (
      <ReelNote tone="warn" title="No voice is chosen." actions={<Button onClick={() => go('script')}>Choose a voice</Button>}>
        <p>The voice-over is required. Choose the voice beside the script.</p>
      </ReelNote>
    )
  }
  if (approved) {
    return (
      <ReelNote tone="good" title="You approved the script and all visuals.">
        <p>{local ? 'The video service is not needed for this video. Nothing has been sent to the voice service yet.' : 'Nothing has been sent to the video service or to the voice service yet.'}</p>
      </ReelNote>
    )
  }
  if (!local) return null
  return (
    <ReelNote title="The video service and its key are not needed.">
      <p>All scenes are made of the site's material, and this Mac puts the video together. Only the voice-over is paid.</p>
    </ReelNote>
  )
}
