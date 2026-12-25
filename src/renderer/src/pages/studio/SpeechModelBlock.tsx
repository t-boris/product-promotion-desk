import type { TranscriptionState } from '../../../../shared/transcripts'
import { Button, ErrorNote } from '../../ui'
import { NOT_TRANSCRIBED, modelOffer, type ModelOffer } from './material-view'

interface SpeechModelBlockProps {
  speech: TranscriptionState
  /** A recording of the panel waits for the model: the block says so first. */
  waiting?: boolean
  busy?: boolean
  error?: string | null
  onDownload: () => void
  onCancel: () => void
  /** Given in the Settings only: there the model can be removed from the disk. */
  onRemove?: () => void
}

/** The model is not on this computer: why it is needed, and the button that downloads it (with why the last download failed, if it did). */
function ModelMissing({ offer, waiting, busy, onDownload }: { offer: Extract<ModelOffer, { at: 'missing' }> } & Pick<SpeechModelBlockProps, 'waiting' | 'busy' | 'onDownload'>) {
  return (
    <>
      {waiting && <p className="studio-speech-lead">{NOT_TRANSCRIBED}</p>}
      <Button variant="secondary" onClick={onDownload} disabled={busy} data-testid="speech-model-download">
        {offer.label}
      </Button>
      <p className="hint">Speech is turned into text on this computer. The model is downloaded once and kept here; nothing you record is sent anywhere.</p>
      {offer.error && (
        <p className="hint" role="status" data-testid="speech-model-error">
          {offer.error}
        </p>
      )}
    </>
  )
}

/** The model is on its way: how much of it is here, and the way to stop. */
function ModelDownloading({ offer, busy, onCancel }: { offer: Extract<ModelOffer, { at: 'downloading' }> } & Pick<SpeechModelBlockProps, 'busy' | 'onCancel'>) {
  return (
    <>
      <progress className="studio-progress" value={offer.percent} max={100} aria-label="Downloading the speech model" data-testid="speech-model-progress" />
      <div className="studio-speech-row">
        <span className="muted small" role="status">
          {offer.line}
        </span>
        <Button variant="quiet" onClick={onCancel} disabled={busy} data-testid="speech-model-cancel">
          Stop the download
        </Button>
      </div>
    </>
  )
}

/**
 * Where the speech model stands, and the one button about it: download it (once, with its size said), stop the download, or — in the Settings —
 * remove it. In the Material panel it is shown only while a recording waits for the model (`waiting`), with the reason first.
 */
export function SpeechModelBlock({ speech, waiting = false, busy = false, error = null, onDownload, onCancel, onRemove }: SpeechModelBlockProps) {
  const offer = modelOffer(speech)
  return (
    <div className="studio-speech" data-testid="speech-model" data-at={offer.at}>
      {offer.at === 'unavailable' && <p className="hint">{offer.reason}</p>}
      {offer.at === 'missing' && <ModelMissing offer={offer} waiting={waiting} busy={busy} onDownload={onDownload} />}
      {offer.at === 'downloading' && <ModelDownloading offer={offer} busy={busy} onCancel={onCancel} />}
      {offer.at === 'ready' && onRemove && (
        <div className="studio-speech-row">
          <span>The speech model is on this computer.</span>
          <Button variant="quiet" onClick={onRemove} disabled={busy} data-testid="speech-model-remove">
            Remove the model
          </Button>
        </div>
      )}
      <ErrorNote error={error} />
    </div>
  )
}
