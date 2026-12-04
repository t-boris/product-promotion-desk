import { call, useAction, useQuery } from '../hooks'
import { Card, Loading } from '../ui'
import { SpeechModelBlock } from './studio/SpeechModelBlock'
import './studio.css'

/**
 * "Speech to text" in the Settings: where the speech model stands, its download, and the way to remove it from the disk. The same block is
 * shown in the Studio where a recording waits for the model.
 */
export function SpeechCard() {
  const speech = useQuery('transcripts.state', undefined, ['transcripts'])
  const [run, state] = useAction(async (work: () => Promise<unknown>) => {
    await work()
    speech.reload()
  })
  return (
    <Card title="Speech to text">
      <p className="hint">What is said in the videos and recordings you give the Studio is turned into text on this computer. Nothing you record is sent anywhere.</p>
      {speech.data ? (
        <SpeechModelBlock
          speech={speech.data}
          busy={state.busy}
          error={state.error ?? speech.error}
          onDownload={() => void run(() => call('transcripts.fetchModel', undefined))}
          onCancel={() => void run(() => call('transcripts.cancelFetch', undefined))}
          onRemove={() => void run(() => call('transcripts.removeModel', undefined))}
        />
      ) : (
        <Loading what="Looking at the speech model" />
      )}
    </Card>
  )
}
