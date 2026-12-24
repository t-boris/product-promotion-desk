import type { ReactNode } from 'react'
import { scriptSeconds, type Reel, type ReelEstimate, type ReelScope } from '../../../../../shared/reel'
import { call, useQuery } from '../../../hooks'
import { Button, ErrorNote, Loading } from '../../../ui'
import { useDesk } from './desk'
import { Kv, Own } from './parts'
import { ReelSheet } from './ReelSheet'
import { chosenService, languageName, numberList, numbersOf, priceText, sceneList, sceneNumbers, scenesOf, totalText } from './reel-view'

function Bill({ title, price, rows }: { title: string; price: string; rows: { name: string; value: ReactNode }[] }) {
  return (
    <section className="reel-bill">
      <div className="row reel-between">
        <h3>{title}</h3>
        <b>{price}</b>
      </div>
      <Kv rows={rows} />
    </section>
  )
}

const pictures = (count: number): string => `${count} approved ${count === 1 ? 'picture' : 'pictures'} and the text of the script`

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

/** The last question before anything is paid for: one block per service with its price, who gets what, and what never leaves this Mac. */
export function ConfirmMakeView({ scope, estimate, loading = false, error = null, onClose, onConfirm }: { scope: ReelScope; estimate: ReelEstimate | undefined; loading?: boolean; error?: string | null; onClose: () => void; onConfirm: (key: string) => void }) {
  const { reel, services, busy } = useDesk()
  const scenes = scenesOf(reel)
  const again = scope.kind === 'scene'
  const title = titleOf(estimate, scope, reel)
  const speaker = chosenService(services, 'voice')?.voices.find((voice) => voice.id === reel.voice)?.name
  const shots = numbersOf(scenes, 'screenshot')
  const clips = numbersOf(scenes, 'recording')
  const video = estimate?.video ?? null
  const voice = estimate?.voice ?? null
  const local = scenes.every((scene) => scene.kind !== 'animated')
  const unknown = video?.usd === null ? 'video' : voice?.usd === null ? 'voice' : null
  const kept = estimate?.keptSceneNumbers ?? []
  const free = estimate !== undefined && !video && !voice
  const pay = free ? 'Put together, free' : unknown ? 'Make without a full estimate' : again ? 'Pay and make again' : !video && local ? 'Pay for the voice-over and make' : kept.length > 0 ? 'Pay and try again' : 'Pay and make'
  return (
    <ReelSheet
      title={title}
      onClose={onClose}
      testId="reel-confirm"
      actions={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || loading || !estimate || estimate.missing !== null} onClick={() => estimate && onConfirm(estimate.key)} data-testid="reel-pay">
            {pay}
          </Button>
        </>
      }
    >
      {!again && <p className="muted">{`${scenes.length} ${scenes.length === 1 ? 'scene' : 'scenes'}, ${scriptSeconds(scenes)} s, ${reel.shape}`}</p>}
      <ErrorNote error={error} />
      {!estimate && !error && <Loading what="Counting the price" />}
      {estimate && (
        <>
          {video ? (
            <Bill
              title="Video"
              price={priceText(video.usd)}
              rows={[
                { name: 'Who gets it', value: <><b translate="no">{video.service}</b>, <span>with your key</span></> },
                { name: 'What is sent', value: again ? `The approved pictures of ${sceneList(video.sceneNumbers)}, its text and your remark` : kept.length > 0 ? `The approved pictures and the text of ${sceneList(video.sceneNumbers)}` : pictures(video.pictures) },
                {
                  name: 'Among them',
                  value: video.people.length > 0 ? <><span>A picture made from a photo of a real person, with the consent confirmed:</span> <Own>{video.people.join(', ')}</Own></> : 'No photos of real people'
                },
                ...(again ? [] : [{ name: 'Paid scenes', value: numberList(video.sceneNumbers) }]),
                ...(!again && kept.length > 0 ? [{ name: 'Stay as they are', value: `Finished ${sceneList(kept)}` }] : []),
                ...(!again && shots.length + clips.length > 0
                  ? [
                      {
                        name: 'Not sent',
                        value: (
                          <>
                            {shots.length > 0 && <span>{`Screenshots of the site (${sceneList(shots)}).`}</span>} {clips.length > 0 && <span>{`The screen recording (${sceneList(clips)}).`}</span>} <span>They are added on this Mac.</span>
                          </>
                        )
                      }
                    ]
                  : [])
              ]}
            />
          ) : (
            !local && <Bill title="Video" price="$0" rows={[{ name: 'Who gets it', value: 'Nobody: all scenes are ready' }]} />
          )}
          {voice ? (
            <Bill
              title="Voice-over"
              price={priceText(voice.usd)}
              rows={[
                { name: 'Who gets it', value: <><b translate="no">{voice.service}</b>, <span>with the key of its own field</span></> },
                { name: 'What is sent', value: voice.sceneNumbers.length === scenes.length ? `The text of the script: the words of all ${scenes.length} scenes. No pictures` : `The words of ${sceneList(voice.sceneNumbers)}. No pictures` },
                { name: 'Voice', value: <Own>{[languageName(reel.language), speaker].filter(Boolean).join(', ')}</Own> }
              ]}
            />
          ) : (
            <Bill title="Voice-over" price="$0" rows={[{ name: 'Who gets it', value: again ? 'Nobody: the words do not change, the voice-over stays' : 'Nobody: the voice-over is ready' }]} />
          )}
          {!again && video && voice && (
            <div className="row reel-between reel-bill-total">
              <span>Together</span>
              <b>{totalText(video, voice)}</b>
            </div>
          )}
          {local && !again && <p>The screenshots and the recording are sent nowhere to make the video: this Mac puts it together, free.</p>}
          {again && <p className="hint">{`The other scenes do not change and are not paid for again. The previous version of scene ${sceneNumbers(reel, [scope.sceneId])[0]} is kept.`}</p>}
          {unknown ? (
            <p className="hint warn">{unknown === 'video' ? "The price of the video could not be found out beforehand. You will see the sum in Google's account after it is made." : "The price of the voice-over could not be found out beforehand. You will see the sum in the service's account after it is made."}</p>
          ) : (
            !free && <p className="hint">This is an estimate. Each service charges the exact sum to your account with it. Putting the video together on this Mac is free.</p>
          )}
          {!free && <p className="hint">If the attempt fails, the application does not repeat it without your consent.</p>}
        </>
      )}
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
