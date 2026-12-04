import { useState } from 'react'
import { MAX_NOTE_TEXT, type StudioMaterial } from '../../../../shared/studio'
import type { SpeechLanguage, TranscriptionState } from '../../../../shared/transcripts'
import { Icon } from '../../icons'
import { Button } from '../../ui'
import { useThumb } from '../review/useMedia'
import { TranscriptView } from './TranscriptView'
import { aboutLine, canCancel, canRetry, givenLine, speechLine } from './material-view'

export interface MaterialItemActions {
  onRemove: (id: string) => void
  onEditNote: (id: string, text: string) => void
  onTranscribe: (mediaId: string, language?: string) => void
  onCancelTranscript: (mediaId: string) => void
  onEditTranscript: (mediaId: string, text: string) => void
  onCopy: (text: string) => void
}

/** A picture or a video is shown by its small copy; anything else by a tile that names its kind. */
function Tile({ item }: { item: StudioMaterial }) {
  const shows = item.kind === 'picture' || item.kind === 'video'
  const thumb = useThumb(shows ? item.media?.id : null, 96)
  return (
    <div className="studio-material-tile" aria-hidden="true">
      {thumb ? <img src={thumb} alt="" /> : <Icon name={item.kind === 'audio' || item.kind === 'video' ? 'play' : 'comment'} />}
    </div>
  )
}

/**
 * One item of a session's material: what it is, where its speech stands (with the progress and the way to stop it), what of it the AI is given
 * when it does not fit whole, its transcript, and "Remove" (which only takes it out of the session: a file stays in the library).
 */
export function MaterialItem({
  item,
  speech,
  languages,
  busy = false,
  frameProblem = null,
  transcriptOpen = false,
  transcriptEditing = false,
  actions
}: {
  item: StudioMaterial
  speech: TranscriptionState | null
  languages: readonly SpeechLanguage[]
  busy?: boolean
  /** Why the AI is not shown frames of this video, when the window could not take them. */
  frameProblem?: string | null
  transcriptOpen?: boolean
  transcriptEditing?: boolean
  actions: MaterialItemActions
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(item.text)
  const state = speechLine(item, speech)
  const given = givenLine(item.given)
  const transcript = item.transcript
  const mediaId = item.media?.id
  const testId = `material-${item.id}`
  return (
    <li className="studio-material-item" data-kind={item.kind} data-testid={testId}>
      <Tile item={item} />
      <div className="studio-material-main">
        {item.kind === 'note' ? (
          editing ? (
            <>
              <textarea className="input" value={draft} rows={4} maxLength={MAX_NOTE_TEXT} onChange={(e) => setDraft(e.target.value)} aria-label="Your note" data-no-i18n data-testid={`${testId}-text`} />
              <div className="studio-material-actions">
                <Button
                  variant="secondary"
                  onClick={() => {
                    actions.onEditNote(item.id, draft)
                    setEditing(false)
                  }}
                  disabled={busy || draft.trim() === ''}
                  data-testid={`${testId}-save`}
                >
                  Save the note
                </Button>
                <Button variant="quiet" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              </div>
            </>
          ) : (
            <p className="studio-material-note" data-no-i18n data-testid={`${testId}-note`}>
              {item.text}
            </p>
          )
        ) : (
          <div className="studio-material-name" data-no-i18n title={item.title}>
            {item.title}
          </div>
        )}
        <div className="studio-material-about muted small">
          {aboutLine(item).map((part, index) => (
            <span key={index} data-no-i18n={part.data ? true : undefined}>
              {part.text}
            </span>
          ))}
        </div>
        {state && (
          <div className="studio-material-state" data-testid={`${testId}-state`}>
            <span role="status">{state}</span>
            {transcript?.state === 'running' && <progress className="studio-progress" value={transcript.progress} max={100} aria-label="Transcribing" />}
            {mediaId && canCancel(transcript) && (speech?.model.at === 'ready' || transcript?.state === 'running') && (
              <Button variant="quiet" onClick={() => actions.onCancelTranscript(mediaId)} disabled={busy} data-testid={`${testId}-cancel`}>
                Cancel
              </Button>
            )}
            {mediaId && canRetry(transcript) && (
              <Button variant="quiet" onClick={() => actions.onTranscribe(mediaId)} disabled={busy} data-testid={`${testId}-retry`}>
                Transcribe
              </Button>
            )}
          </div>
        )}
        {frameProblem && (
          <p className="hint" role="status" data-testid={`${testId}-frames`}>
            {frameProblem}
          </p>
        )}
        {given && (
          <p className="hint" data-testid={`${testId}-given`}>
            {given}
          </p>
        )}
        {mediaId && transcript?.state === 'done' && (
          <TranscriptView
            key={`${transcript.createdAt}:${transcript.edited}`}
            transcript={transcript}
            languages={languages}
            busy={busy}
            defaultOpen={transcriptOpen}
            editing={transcriptEditing}
            onEdit={(text) => actions.onEditTranscript(mediaId, text)}
            onAgain={(language) => actions.onTranscribe(mediaId, language)}
            onCopy={actions.onCopy}
          />
        )}
        {mediaId && transcript?.state === 'no_speech' && speech?.available && (
          <div className="studio-material-actions">
            <Button variant="quiet" onClick={() => actions.onTranscribe(mediaId, transcript.languageRequested)} disabled={busy} data-testid={`${testId}-again`}>
              Transcribe again
            </Button>
          </div>
        )}
      </div>
      <div className="studio-material-side">
        {item.kind === 'note' && !editing && (
          <Button
            variant="quiet"
            onClick={() => {
              setDraft(item.text)
              setEditing(true)
            }}
            disabled={busy}
            data-testid={`${testId}-edit`}
          >
            Edit
          </Button>
        )}
        <Button variant="quiet" onClick={() => actions.onRemove(item.id)} disabled={busy} title={item.media ? 'Takes it out of this session. The file stays in the library.' : undefined} data-testid={`${testId}-remove`}>
          Remove
        </Button>
      </div>
    </li>
  )
}
