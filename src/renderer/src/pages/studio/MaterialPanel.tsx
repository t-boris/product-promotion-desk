import { useEffect, useId, useRef, useState, type ClipboardEvent } from 'react'
import { MAX_NOTE_TEXT, type MaterialRefusal, type StudioMaterial } from '../../../../shared/studio'
import type { SpeechLanguage, TranscriptionState } from '../../../../shared/transcripts'
import { FileLoader } from '../../FileLoader'
import { call, useAction, useQuery } from '../../hooks'
import { Button, ErrorNote } from '../../ui'
import { fileToBase64 } from '../review/useMedia'
import { MaterialItem, type MaterialItemActions } from './MaterialItem'
import { SpeechModelBlock } from './SpeechModelBlock'
import { EMPTY_MATERIAL, panelTitle, waitsForModel } from './material-view'
import { takeFrames } from './take-frames'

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
  frameProblems = {},
  shownTranscript = null,
  editingTranscript = null,
  modelBusy = false,
  modelError = null,
  onToggle,
  onNote,
  onAddNote,
  onChoose,
  onPaste,
  onDownloadModel,
  onCancelModel,
  actions
}: {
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
}) {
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
        {items.length === 0 ? (
          <p className="muted" data-testid="studio-material-empty">
            {EMPTY_MATERIAL}
          </p>
        ) : (
          <ul className="studio-material-list">
            {items.map((item) => (
              <MaterialItem
                key={item.id}
                item={item}
                speech={speech}
                languages={languages}
                busy={busy}
                frameProblem={frameProblems[item.id] ?? null}
                transcriptOpen={shownTranscript === item.id}
                transcriptEditing={editingTranscript === item.id}
                actions={actions}
              />
            ))}
          </ul>
        )}
        <FileLoader purpose="session_material" label="Add files" hint="Pictures, videos, recordings and text files. A picture can also be pasted here. Files are copied into the library; yours are not touched." onChoose={onChoose} disabled={busy} testId="studio-material-files" />
        {refused.length > 0 && (
          <ul className="studio-material-refused hint" role="status" data-testid="studio-material-refused">
            {refused.map((file) => (
              <li key={file.name}>
                <strong data-no-i18n>{file.name}</strong> <span>{file.why}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="field">
          <label className="field-label" htmlFor={`${id}-note`}>
            Add a note
          </label>
          <textarea id={`${id}-note`} className="input" value={note} rows={3} maxLength={MAX_NOTE_TEXT} onChange={(e) => onNote(e.target.value)} disabled={busy} placeholder="What happened, what matters, what you want said" data-testid="studio-material-note" />
          <div className="studio-material-actions">
            <Button variant="secondary" onClick={onAddNote} disabled={busy || note.trim() === ''} data-testid="studio-material-note-add">
              Add the note
            </Button>
          </div>
        </div>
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
  const [note, setNote] = useState('')
  const [refused, setRefused] = useState<MaterialRefusal[]>([])
  const [frameProblems, setFrameProblems] = useState<Record<string, string>>({})
  const speech = useQuery('transcripts.state', undefined, ['transcripts'])
  const languages = useQuery('transcripts.languages', undefined, [])

  const [run, running] = useAction(async (work: () => Promise<unknown>) => {
    await work()
    reload()
  })
  const [model, modelState] = useAction(async (work: () => Promise<unknown>) => {
    await work()
    speech.reload()
  })
  const addFiles = (paths: string[]): void =>
    void run(async () => {
      setRefused([])
      setRefused((await call('studio.materials.addFiles', { sessionId, paths })).refused)
    })
  const paste = (event: ClipboardEvent<HTMLElement>): void => {
    const pictures = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/'))
    if (pictures.length === 0) return
    event.preventDefault()
    void run(async () => {
      for (const file of pictures) await call('studio.materials.addPicture', { sessionId, name: file.name || 'pasted picture.png', base64: await fileToBase64(file), origin: 'pasted' })
    })
  }

  // Each video is looked at once: its frames are taken in the window and kept by the core. One video at a time; a video the window cannot
  // play is said so on its item and not tried again while the panel is open.
  const taking = useRef(false)
  const tried = useRef(new Set<string>())
  useEffect(() => {
    if (taking.current) return
    const next = items.find((item) => item.kind === 'video' && item.media && item.frames.length === 0 && !tried.current.has(item.id))
    if (!next?.media) return
    taking.current = true
    tried.current.add(next.id)
    void takeFrames(next.media)
      .then((frames) => call('studio.materials.setFrames', { id: next.id, frames }))
      .catch((error: unknown) => setFrameProblems((known) => ({ ...known, [next.id]: error instanceof Error ? error.message : String(error) })))
      .finally(() => {
        taking.current = false
        reload()
      })
  }, [items])

  const actions: MaterialItemActions = {
    onRemove: (id) => void run(() => call('studio.materials.remove', { id })),
    onEditNote: (id, text) => void run(() => call('studio.materials.editNote', { id, text })),
    onTranscribe: (mediaId, language) => void run(() => call('transcripts.start', { mediaId, again: true, ...(language ? { language } : {}) })),
    onCancelTranscript: (mediaId) => void run(() => call('transcripts.cancel', { mediaId })),
    onEditTranscript: (mediaId, text) => void run(() => call('transcripts.edit', { mediaId, text })),
    onCopy: (text) => void navigator.clipboard.writeText(text).catch(() => undefined)
  }
  return (
    <MaterialPanelView
      items={items}
      speech={speech.data ?? null}
      languages={languages.data ?? []}
      open={open}
      note={note}
      busy={running.busy}
      error={running.error}
      refused={refused}
      frameProblems={frameProblems}
      modelBusy={modelState.busy}
      modelError={modelState.error}
      onToggle={() => setOpen((now) => !now)}
      onNote={setNote}
      onAddNote={() =>
        void run(async () => {
          await call('studio.materials.addNote', { sessionId, text: note })
          setNote('')
        })
      }
      onChoose={addFiles}
      onPaste={paste}
      onDownloadModel={() => void model(() => call('transcripts.fetchModel', undefined))}
      onCancelModel={() => void model(() => call('transcripts.cancelFetch', undefined))}
      actions={actions}
    />
  )
}
