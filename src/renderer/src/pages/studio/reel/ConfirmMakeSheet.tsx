import { scriptSeconds, type Reel, type ReelEstimate, type ReelScene, type ReelScope } from '../../../../../shared/reel'
import { call, useQuery } from '../../../hooks'
import { Button, ErrorNote, Loading } from '../../../ui'
import { VideoBill, VoiceBill } from './ConfirmBills'
import { useDesk } from './desk'
import { ReelSheet } from './ReelSheet'
import { sceneNumbers, scenesOf, totalText } from './reel-view'

/** What the question is: the whole video, the scenes that failed, the voice alone, or one scene again. */
function titleOf(estimate: ReelEstimate | undefined, scope: ReelScope, reel: Reel): string {
  if (scope.kind === 'scene') return `Make scene ${sceneNumbers(reel, [scope.sceneId])[0]} again?`
  // The scenes made on this Mac are ready at once: only a paid scene that is kept says that a part was already made.
  const again = estimate !== undefined && estimate.keptSceneNumbers.length > 0
  if (!again) return 'Make the video?'
  if (!estimate.video) return estimate.voice ? 'Make the voice-over again?' : 'Put the video together again?'
  const count = estimate.video.sceneNumbers.length
  return count === 1 ? 'Make one scene again?' : `Make ${count} scenes again?`
}

/** The service whose price could not be found out beforehand; the video's is told about first. */
function unknownPrice(estimate: ReelEstimate | undefined): 'video' | 'voice' | null {
  if (estimate?.video?.usd === null) return 'video'
  return estimate?.voice?.usd === null ? 'voice' : null
}

/** Nothing is paid for: everything is made already and is only put together. */
const isFree = (estimate: ReelEstimate | undefined): boolean => estimate !== undefined && !estimate.video && !estimate.voice

/** Every scene is made on this Mac from the site's material. */
const isLocal = (scenes: readonly ReelScene[]): boolean => scenes.every((scene) => scene.kind !== 'animated')

/** The words of the button: what is paid for by pressing it. */
function payWords(estimate: ReelEstimate | undefined, scope: ReelScope, local: boolean): string {
  if (isFree(estimate)) return 'Put together, free'
  if (unknownPrice(estimate)) return 'Make without a full estimate'
  if (scope.kind === 'scene') return 'Pay and make again'
  if (!estimate?.video && local) return 'Pay for the voice-over and make'
  return estimate && estimate.keptSceneNumbers.length > 0 ? 'Pay and try again' : 'Pay and make'
}

/** How much is made: the scenes, their length and the shape of the video. */
function sizeWords(reel: Reel): string {
  const scenes = scenesOf(reel)
  return `${scenes.length} ${scenes.length === 1 ? 'scene' : 'scenes'}, ${scriptSeconds(scenes)} s, ${reel.shape}`
}

/** How exact the price is, and what happens when the attempt fails. */
function PriceHints({ estimate }: { estimate: ReelEstimate }) {
  if (isFree(estimate)) return null
  const unknown = unknownPrice(estimate)
  return (
    <>
      {unknown ? (
        <p className="hint warn">{unknown === 'video' ? "The price of the video could not be found out beforehand. You will see the sum in Google's account after it is made." : "The price of the voice-over could not be found out beforehand. You will see the sum in the service's account after it is made."}</p>
      ) : (
        <p className="hint">This is an estimate. Each service charges the exact sum to your account with it. Putting the video together on this Mac is free.</p>
      )}
      <p className="hint">If the attempt fails, the application does not repeat it without your consent.</p>
    </>
  )
}

/** The estimate, once it is counted: one block per service, the sum, and what is not paid for. */
function EstimateDetails({ estimate, scope }: { estimate: ReelEstimate; scope: ReelScope }) {
  const { reel } = useDesk()
  const scenes = scenesOf(reel)
  const local = isLocal(scenes)
  const again = scope.kind === 'scene'
  const { video, voice, keptSceneNumbers } = estimate
  return (
    <>
      {(video || !local) && <VideoBill video={video} kept={keptSceneNumbers} scenes={scenes} again={again} />}
      <VoiceBill voice={voice} scenes={scenes} again={again} />
      {!again && video && voice && (
        <div className="row reel-between reel-bill-total">
          <span>Together</span>
          <b>{totalText(video, voice)}</b>
        </div>
      )}
      {local && !again && <p>The screenshots and the recording are sent nowhere to make the video: this Mac puts it together, free.</p>}
      {again && <p className="hint">{`The other scenes do not change and are not paid for again. The previous version of scene ${sceneNumbers(reel, [scope.sceneId])[0]} is kept.`}</p>}
      <PriceHints estimate={estimate} />
    </>
  )
}

interface ConfirmMakeViewProps {
  scope: ReelScope
  estimate: ReelEstimate | undefined
  loading?: boolean
  error?: string | null
  onClose: () => void
  onConfirm: (key: string) => void
}

/** The last question before anything is paid for: one block per service with its price, who gets what, and what never leaves this Mac. */
export function ConfirmMakeView({ scope, estimate, loading = false, error = null, onClose, onConfirm }: ConfirmMakeViewProps) {
  const { reel, busy } = useDesk()
  return (
    <ReelSheet
      title={titleOf(estimate, scope, reel)}
      onClose={onClose}
      testId="reel-confirm"
      actions={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || loading || !estimate || estimate.missing !== null} onClick={() => estimate && onConfirm(estimate.key)} data-testid="reel-pay">
            {payWords(estimate, scope, isLocal(scenesOf(reel)))}
          </Button>
        </>
      }
    >
      {scope.kind !== 'scene' && <p className="muted">{sizeWords(reel)}</p>}
      <ErrorNote error={error} />
      {!estimate && !error && <Loading what="Counting the price" />}
      {estimate && <EstimateDetails estimate={estimate} scope={scope} />}
    </ReelSheet>
  )
}

export function ConfirmMakeSheet({ scope, onClose }: { scope: ReelScope; onClose: () => void }) {
  const { reel, act } = useDesk()
  // Asked again when the video changes: the price belongs to the video exactly as it is.
  const estimate = useQuery('reels.estimate', { id: reel.id, scope }, ['reels', 'settings'])
  const make = async (key: string): Promise<void> => {
    if (await act(() => call('reels.make', { id: reel.id, scope, key }))) onClose()
    else estimate.reload()
  }
  return <ConfirmMakeView scope={scope} estimate={estimate.data} loading={estimate.loading} error={estimate.error} onClose={onClose} onConfirm={(key) => void make(key)} />
}
