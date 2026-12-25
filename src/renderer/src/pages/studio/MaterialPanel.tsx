import { useId, useState, type ClipboardEvent } from 'react'
import { MAX_NOTE_TEXT, type MaterialRefusal, type StudioMaterial } from '../../../../shared/studio'
import type { SpeechLanguage, TranscriptionState } from '../../../../shared/transcripts'
import { FileLoader } from '../../FileLoader'
import { call, useAction, useQuery } from '../../hooks'
import { Button, ErrorNote } from '../../ui'
import { MaterialItem, type MaterialItemActions } from './MaterialItem'
import { SpeechModelBlock } from './SpeechModelBlock'
import { EMPTY_MATERIAL, panelTitle, waitsForModel } from './material-view'
import { useMaterialChanges } from './useMaterialChanges'
import { useVideoFrames } from './useVideoFrames'

interface MaterialPanelViewProps {
  items: readonly StudioMaterial[]
  speech: TranscriptionState | null
  languages: readonly SpeechLanguage[]
  open: boolean
  /** What is typed in the note field. */
  note: string
  busy?: boolean
  error?: string | null
  /** What of the last files was not taken, each with its reason. */
  refused?: readonly MaterialRefusal[]
  frameProblems?: Readonly<Record<string, string>>
  /** The item whose transcript starts open, and the one whose transcript starts in correction (tests show those states). */
  shownTranscript?: string | null
  editingTranscript?: string | null
  modelBusy?: boolean
  modelError?: string | null
  onToggle: () => void
  onNote: (text: string) => void
  onAddNote: () => void
  onChoose: (paths: string[]) => void
  onPaste?: (event: ClipboardEvent<HTMLElement>) => void
  onDownloadModel: () => void
  onCancelModel: () => void
  actions: MaterialItemActions
}

function MaterialList({
  items,
  speech,
  languages,
  busy,
  frameProblems,
  shownTranscript,
  editingTranscript,
  actions
}: Pick<MaterialPanelViewProps, 'items' | 'speech' | 'languages' | 'busy' | 'frameProblems' | 'shownTranscript' | 'editingTranscript' | 'actions'>) {
  if (items.length === 0) {
    return (
      <p className="muted" data-testid="studio-material-empty">
        {EMPTY_MATERIAL}
      </p>
    )
  }
  return (
    <ul className="studio-material-list">
      {items.map((item) => (
        <MaterialItem
          key={item.id}
          item={item}
          speech={speech}
          languages={languages}
          busy={busy}
          frameProblem={frameProblems?.[item.id] ?? null}
          transcriptOpen={shownTranscript === item.id}
          transcriptEditing={editingTranscript === item.id}
          actions={actions}
        />
      ))}
    </ul>
  )
}

function RefusedFiles({ refused }: { refused: readonly MaterialRefusal[] }) {
  if (refused.length === 0) return null
  return (
    <ul className="studio-material-refused hint" role="status" data-testid="studio-material-refused">
      {refused.map((file) => (
        <li key={file.name}>
          <strong data-no-i18n>{file.name}</strong> <span>{file.why}</span>
        </li>
      ))}
    </ul>
  )
}

function NoteField({ id, note, busy, onNote, onAddNote }: { id: string } & Pick<MaterialPanelViewProps, 'note' | 'busy' | 'onNote' | 'onAddNote'>) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        Add a note
      </label>
      <textarea id={id} className="input" value={note} rows={3} maxLength={MAX_NOTE_TEXT} onChange={(e) => onNote(e.target.value)} disabled={busy} placeholder="What happened, what matters, what you want said" data-testid="studio-material-note" />
      <div className="studio-material-actions">
        <Button variant="secondary" onClick={onAddNote} disabled={busy || note.trim() === ''} data-testid="studio-material-note-add">
          Add the note
        </Button>
      </div>
    </div>
  )
}

/**
 * The Material of a session as it is drawn: a column beside the workbench in a wide window, a section that opens above it in a narrow one (the
 * stylesheet decides which; `open` matters only when narrow). It holds nothing: the container below asks the core.
 */
export function MaterialPanelView({
  items,
  speech,
  languages,
  open,
  note,
  busy = false,
  error = null,
  refused = [],
  frameProblems,
  shownTranscript,
  editingTranscript,
  modelBusy,
  modelError,
  onToggle,
  onNote,
  onAddNote,
  onChoose,
  onPaste,
  onDownloadModel,
  onCancelModel,
  actions
}: MaterialPanelViewProps) {
  const id = useId()
  const title = panelTitle(items.length)
  return (
    <aside className={`studio-material${open ? '' : ' collapsed'}`} aria-labelledby={`${id}-title`} onPaste={onPaste} data-testid="studio-material">
      <h3 id={`${id}-title`} className="studio-material-title">
        {title}
      </h3>
      <button type="button" className="btn studio-material-toggle" aria-expanded={open} aria-controls={`${id}-body`} onClick={onToggle} data-testid="studio-material-toggle">
        <span>{title}</span>
        <span className="muted small">{open ? 'Hide' : 'Show'}</span>
      </button>
      <div id={`${id}-body`} className="studio-material-body">
        {speech && waitsForModel(items, speech) && <SpeechModelBlock speech={speech} waiting busy={modelBusy} error={modelError} onDownload={onDownloadModel} onCancel={onCancelModel} />}
        <MaterialList items={items} speech={speech} languages={languages} busy={busy} frameProblems={frameProblems} shownTranscript={shownTranscript} editingTranscript={editingTranscript} actions={actions} />
        <FileLoader purpose="session_material" label="Add files" hint="Pictures, videos, recordings and text files. A picture can also be pasted here. Files are copied into the library; yours are not touched." onChoose={onChoose} disabled={busy} testId="studio-material-files" />
        <RefusedFiles refused={refused} />
        <NoteField id={`${id}-note`} note={note} busy={busy} onNote={onNote} onAddNote={onAddNote} />
        <ErrorNote error={error} />
      </div>
    </aside>
  )
}

/**
 * The Material of one session: adds what the owner chooses, drops or pastes, takes frames of each video once (so the AI can look at it), and
 * follows the transcription and the download of the speech model as they move.
 */
export function MaterialPanel({ sessionId, items, reload }: { sessionId: string; items: readonly StudioMaterial[]; reload: () => void }) {
  const [open, setOpen] = useState(false)
  const speech = useQuery('transcripts.state', undefined, ['transcripts'])
  const languages = useQuery('transcripts.languages', undefined, [])
  const changes = useMaterialChanges(sessionId, reload)
  const [model, modelState] = useAction(async (work: () => Promise<unknown>) => {
    await work()
    speech.reload()
  })
  const frameProblems = useVideoFrames(items, reload)
  return (
    <MaterialPanelView
      items={items}
      speech={speech.data ?? null}
      languages={languages.data ?? []}
      open={open}
      note={changes.note}
      busy={changes.busy}
      error={changes.error}
      refused={changes.refused}
      frameProblems={frameProblems}
      modelBusy={modelState.busy}
      modelError={modelState.error}
      onToggle={() => setOpen((now) => !now)}
      onNote={changes.setNote}
      onAddNote={changes.addNote}
      onChoose={changes.addFiles}
      onPaste={changes.paste}
      onDownloadModel={() => void model(() => call('transcripts.fetchModel', undefined))}
      onCancelModel={() => void model(() => call('transcripts.cancelFetch', undefined))}
      actions={changes.actions}
    />
  )
}
