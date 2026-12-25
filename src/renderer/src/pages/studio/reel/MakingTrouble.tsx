import { useState } from 'react'
import type { ReelMaking } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Button } from '../../../ui'
import { ConfirmMakeSheet } from './ConfirmMakeSheet'
import { useDesk } from './desk'
import { ReelNote } from './parts'
import { chosenService, sceneList, sceneNumbers } from './reel-view'
import { SETTINGS_HREF } from './VoiceFields'

const VoiceSettings = () => (
  <a className="btn" href={SETTINGS_HREF}>
    Open the voice settings
  </a>
)

function BackToApproval() {
  const { go } = useDesk()
  return <Button onClick={() => go('approval')}>Back to the approval</Button>
}

function AssemblyFailed({ making }: { making: ReelMaking }) {
  const { reel, act, busy } = useDesk()
  return (
    <ReelNote
      tone="bad"
      title="The scenes are ready, but the video could not be put together."
      actions={
        <Button variant="primary" disabled={busy} onClick={() => void act(() => call('reels.assemble', { id: reel.id }))} data-testid="reel-assemble">
          Put together again, free
        </Button>
      }
    >
      <p>
        <span>{making.assembly.problem}</span> <span>All scenes, the screenshots, the recording and the voice-over are kept: putting them together again happens on this Mac and costs nothing.</span>
      </p>
    </ReelNote>
  )
}

function VoiceRefused({ making }: { making: ReelMaking }) {
  const { reel, services, go } = useDesk()
  const service = chosenService(services, 'voice')?.label ?? 'The voice service'
  const number = making.voice.sceneId ? sceneNumbers(reel, [making.voice.sceneId])[0] : undefined
  return (
    <ReelNote tone="bad" title={number ? `${service} refused to voice scene ${number}.` : `${service} refused to voice the script.`} actions={<><Button variant="primary" onClick={() => go('script')}>Change the words</Button><VoiceSettings /></>}>
      <p>
        <span>The reason given by the service:</span> <span>{making.voice.problem}</span> <span>All scenes and visuals are kept. After you change the words, the script needs your approval again.</span>
      </p>
    </ReelNote>
  )
}

function VoiceFailed({ making, onAgain }: { making: ReelMaking; onAgain: () => void }) {
  const { busy } = useDesk()
  const all = making.scenes.every((scene) => scene.state === 'ready')
  return (
    <ReelNote tone="bad" title={all ? 'The scenes are ready, but the voice-over was not made.' : 'The voice-over was not made.'} actions={<><Button variant="primary" disabled={busy} onClick={onAgain} data-testid="reel-again">Make the voice-over again…</Button><VoiceSettings /></>}>
      <p>
        <span>{making.voice.problem}</span> <span>{all ? 'The script, the visuals and all scenes are kept and need not be paid for again.' : 'The voice-over is made before the scenes, so no scene was paid for. The script and the visuals are kept.'}</span> <span>The video is not put together without a voice-over.</span>
      </p>
    </ReelNote>
  )
}

function SceneRefused({ scene }: { scene: ReelMaking['scenes'][number] }) {
  const { reel, services, go } = useDesk()
  const service = chosenService(services, 'video')?.label ?? 'The video service'
  return (
    <ReelNote tone="bad" title={`${service} refused to make scene ${sceneNumbers(reel, [scene.sceneId])[0]}.`} actions={<><Button variant="primary" onClick={() => go('visuals')}>Change the visual</Button><BackToApproval /></>}>
      <p>
        <span>The reason given by the service:</span> <span>{scene.problem}</span> <span>The other scenes, the voice-over, the script and the visuals are kept.</span>
      </p>
    </ReelNote>
  )
}

function ScenesFailed({ making, onAgain }: { making: ReelMaking; onAgain: () => void }) {
  const { reel, busy } = useDesk()
  const failed = making.scenes.find((scene) => scene.state === 'failed')
  const left = making.scenes.filter((scene) => scene.state !== 'ready')
  const numbers = sceneNumbers(
    reel,
    left.map((scene) => scene.sceneId)
  )
  return (
    <ReelNote tone="bad" title={failed ? `The video was not made: scene ${sceneNumbers(reel, [failed.sceneId])[0]} failed.` : 'The video was not made.'} actions={<><Button variant="primary" disabled={busy} onClick={onAgain} data-testid="reel-again">{numbers.length > 0 ? `Make ${sceneList(numbers)} again…` : 'Try again…'}</Button><BackToApproval /></>}>
      <p>
        <span>{failed?.problem}</span> <span>The script, the visuals, the material of the site, the voice-over and the finished scenes are kept. The service may have charged for the failed attempt.</span>
      </p>
    </ReelNote>
  )
}

/** The one thing that is said when several went wrong: the putting together first, then the voice, then the scenes. */
function TroubleNote({ making, onAgain }: { making: ReelMaking; onAgain: () => void }) {
  if (making.assembly.state === 'failed') return <AssemblyFailed making={making} />
  if (making.voice.state === 'refused') return <VoiceRefused making={making} />
  if (making.voice.state === 'failed') return <VoiceFailed making={making} onAgain={onAgain} />
  const refused = making.scenes.find((scene) => scene.state === 'refused')
  if (refused) return <SceneRefused scene={refused} />
  return <ScenesFailed making={making} onAgain={onAgain} />
}

/** What went wrong, what is kept, and the way on. Nothing is repeated for money without another confirmation. */
export function MakingTrouble() {
  const { reel } = useDesk()
  const [confirming, setConfirming] = useState(false)
  const making = reel.making
  if (!making || making.state !== 'failed') return null
  return (
    <>
      <TroubleNote making={making} onAgain={() => setConfirming(true)} />
      {confirming && <ConfirmMakeSheet scope={{ kind: 'video' }} onClose={() => setConfirming(false)} />}
    </>
  )
}
