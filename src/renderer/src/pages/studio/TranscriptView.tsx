import { useId, useState } from 'react'
import { LANGUAGE_AUTO, MAX_TRANSCRIPT_TEXT, clockOf, type MediaTranscript, type SpeechLanguage } from '../../../../shared/transcripts'
import { Button } from '../../ui'
import { transcriptTitle } from './material-view'

/** The text open for correction: the field, and the ways to keep what was typed or to leave it. */
function CorrectionForm({ testId, draft, busy, onDraft, onSave, onDiscard }: { testId: string; draft: string; busy: boolean; onDraft: (text: string) => void; onSave: () => void; onDiscard: () => void }) {
  return (
    <>
      <textarea className="input studio-transcript-edit" value={draft} maxLength={MAX_TRANSCRIPT_TEXT} rows={8} onChange={(e) => onDraft(e.target.value)} aria-label="The transcript" data-no-i18n data-testid={`${testId}-text`} />
      <span className="hint">The AI is given the text as you leave it. The times stay as they were heard.</span>
      <div className="studio-material-actions">
        <Button variant="secondary" onClick={onSave} disabled={busy || draft.trim() === ''} data-testid={`${testId}-save`}>
          Save the text
        </Button>
        <Button variant="quiet" onClick={onDiscard} data-testid={`${testId}-discard`}>
          Cancel
        </Button>
      </div>
    </>
  )
}

/** What is said: the owner's corrected text, or each part as it was heard with its time. */
function SpokenText({ testId, transcript }: { testId: string; transcript: MediaTranscript }) {
  if (transcript.edited) {
    return (
      <p className="studio-transcript-text" data-no-i18n data-testid={`${testId}-edited`}>
        {transcript.text}
      </p>
    )
  }
  return (
    <ol className="studio-transcript-parts" data-testid={`${testId}-parts`}>
      {transcript.segments.map((segment) => (
        <li key={segment.fromMs}>
          <span className="studio-transcript-time" data-no-i18n>
            {clockOf(segment.fromMs)}
          </span>
          <span data-no-i18n>{segment.text}</span>
        </li>
      ))}
    </ol>
  )
}

/** "Transcribe again as…": the language to listen for, from the model's own list, and the button that runs it. */
function TranscribeAgain({ testId, languages, language, busy, onLanguage, onAgain }: { testId: string; languages: readonly SpeechLanguage[]; language: string; busy: boolean; onLanguage: (language: string) => void; onAgain: () => void }) {
  const id = useId()
  return (
    <div className="studio-transcript-again">
      <label htmlFor={`${id}-language`} className="muted small">
        Transcribe again as…
      </label>
      <select id={`${id}-language`} className="input" value={language} disabled={busy} onChange={(e) => onLanguage(e.target.value)} data-testid={`${testId}-language`}>
        <option value={LANGUAGE_AUTO}>Detect the language</option>
        {languages.map((known) => (
          <option key={known.code} value={known.code} data-no-i18n>
            {known.name}
          </option>
        ))}
      </select>
      <Button variant="secondary" onClick={onAgain} disabled={busy} data-testid={`${testId}-again`}>
        Transcribe again
      </Button>
    </div>
  )
}

interface TranscriptViewProps {
  transcript: MediaTranscript
  languages: readonly SpeechLanguage[]
  busy?: boolean
  defaultOpen?: boolean
  /** Starts with the text open for correction (a test shows that state). */
  editing?: boolean
  onEdit: (text: string) => void
  onAgain: (language: string) => void
  onCopy: (text: string) => void
}

/**
 * What is said in a video or a recording, once it is transcribed: closed until the owner opens it. As it was heard, each part has its time; the
 * owner may correct the text (names are often misheard), and the corrected text is what the AI is given. "Transcribe again as…" runs it once
 * more in a language the owner picks from the model's own list.
 */
export function TranscriptView({ transcript, languages, busy = false, defaultOpen = false, editing: editingAtStart = false, onEdit, onAgain, onCopy }: TranscriptViewProps) {
  const [editing, setEditing] = useState(editingAtStart)
  const [draft, setDraft] = useState(transcript.text)
  const [language, setLanguage] = useState(transcript.languageRequested)
  const testId = `transcript-${transcript.mediaId}`
  const save = (): void => {
    onEdit(draft)
    setEditing(false)
  }
  /** Opens or closes the correction with the text as it is kept. */
  const startOver = (open: boolean): void => {
    setDraft(transcript.text)
    setEditing(open)
  }
  return (
    <details className="disclosure studio-transcript" open={defaultOpen || editingAtStart} data-testid={testId}>
      <summary>
        <span>{transcriptTitle(transcript)}</span>
      </summary>
      <div className="disclosure-body studio-transcript-body">
        {editing ? (
          <CorrectionForm testId={testId} draft={draft} busy={busy} onDraft={setDraft} onSave={save} onDiscard={() => startOver(false)} />
        ) : (
          <>
            <SpokenText testId={testId} transcript={transcript} />
            <div className="studio-material-actions">
              <Button variant="quiet" onClick={() => startOver(true)} disabled={busy} data-testid={`${testId}-edit`}>
                Correct the text
              </Button>
              <Button variant="quiet" onClick={() => onCopy(transcript.text)} data-testid={`${testId}-copy`}>
                Copy
              </Button>
            </div>
            <TranscribeAgain testId={testId} languages={languages} language={language} busy={busy} onLanguage={setLanguage} onAgain={() => onAgain(language)} />
            {transcript.edited && <span className="hint">Transcribing again replaces your corrections with what is heard.</span>}
          </>
        )}
      </div>
    </details>
  )
}
