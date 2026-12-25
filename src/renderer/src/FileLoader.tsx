import { useState, type DragEvent, type HTMLAttributes } from 'react'
import type { FilePurpose } from '../../shared/types'
import { acceptDrop, fileParts, loaderWords, pathsOfDrop, takesMany, type LoaderWords } from './file-loader'
import { call, useAction, useQuery } from './hooks'
import { Button, ErrorNote } from './ui'
import './file-loader.css'

interface FileLoaderProps {
  purpose: FilePurpose
  /** What the field is called, above the area. */
  label: string
  hint?: string
  /**
   * The path that is chosen, when the screen keeps it (a source): the area then shows its name and folder, and "Change…". Left out when the choice is used at once
   * (a picture): the area stays ready for the next one.
   */
  value?: string
  /** What was chosen or dropped (one path, unless the purpose takes many). */
  onChoose: (paths: string[]) => void
  disabled?: boolean
  testId: string
  /** Only the button, in a place too narrow for an area (the profile's picture): its words are `buttonLabel`; the place itself takes drops (`useFileDrop`). */
  compact?: boolean
  buttonLabel?: string
}

/** What a place that takes a dropped file needs: its handlers, whether a file is over it, and what was left out of the drop in words. */
export function useFileDrop(
  purpose: FilePurpose,
  onChoose: (paths: string[]) => void,
  disabled: boolean
): { over: boolean; notice: string | null; clear: () => void; handlers: Pick<HTMLAttributes<HTMLElement>, 'onDrop' | 'onDragOver' | 'onDragEnter' | 'onDragLeave'> } {
  const [over, setOver] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const onDrop = (event: DragEvent<HTMLElement>): void => {
    setOver(false)
    // A file that is dropped and not taken would be opened by the window itself: it is always taken, and refused in words.
    if (event.dataTransfer.files.length === 0) return
    event.preventDefault()
    if (disabled) return
    const dropped = pathsOfDrop(Array.from(event.dataTransfer.files), window.ppd?.pathOf)
    const { accepted, notice: told } = acceptDrop(purpose, dropped.paths, dropped.skipped)
    setNotice(told)
    if (accepted.length > 0) onChoose(accepted)
  }
  const onOver = (event: DragEvent<HTMLElement>): void => {
    if (disabled || !Array.from(event.dataTransfer.types).includes('Files')) return
    event.preventDefault()
    setOver(true)
  }
  const onDragLeave = (event: DragEvent<HTMLElement>): void => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
  }
  return { over, notice, clear: () => setNotice(null), handlers: { onDrop, onDragOver: onOver, onDragEnter: onOver, onDragLeave } }
}


/** The path typed by hand, where there is no dialog. A screen that keeps the path shows it live; one that uses the choice at once has a button for it. */
function TypedPath({
  kept,
  typed,
  setTyped,
  onChoose,
  name,
  disabled,
  testId
}: {
  /** The path the screen keeps; undefined when it uses the choice at once. */
  kept: string | undefined
  typed: string
  setTyped: (path: string) => void
  onChoose: (paths: string[]) => void
  name: string
  disabled: boolean
  testId: string
}) {
  const keeps = kept !== undefined
  const use = (): void => {
    onChoose([typed.trim()])
    setTyped('')
  }
  return (
    <div className="file-loader-typed">
      <input
        className="input"
        value={keeps ? kept : typed}
        disabled={disabled}
        onChange={(e) => (keeps ? onChoose([e.target.value]) : setTyped(e.target.value))}
        aria-label={name}
        placeholder="/Users/you/…"
        data-testid={`${testId}-path`}
      />
      {!keeps && (
        <Button onClick={use} disabled={disabled || typed.trim() === ''} data-testid={`${testId}-use`}>
          Use
        </Button>
      )}
    </div>
  )
}

/** What was left out of the last drop, in words. */
function DropNotice({ notice, testId }: { notice: string | null; testId: string }) {
  if (!notice) return null
  return (
    <span className="hint" role="status" data-testid={`${testId}-notice`}>
      {notice}
    </span>
  )
}

/** What the area shows: the name and the folder of the chosen path, or the invitation to drop one. */
function AreaContent({ path, invitation, testId }: { path: string | null; invitation: string; testId: string }) {
  if (path === null) return <span className="file-loader-drop">{invitation}</span>
  const parts = fileParts(path)
  return (
    <div className="file-loader-chosen" title={path}>
      <span className="file-loader-name" data-testid={`${testId}-name`}>
        {parts.name}
      </span>
      {parts.folder && <span className="file-loader-folder">{parts.folder}</span>}
    </div>
  )
}

/** The system's dialog as the buttons see it: how to open it, and whether it is open now. */
interface FileDialog {
  open: () => void
  busy: boolean
}

function ChooseButton({ says, dialog, disabled, testId }: { says: string; dialog: FileDialog; disabled: boolean; testId: string }) {
  return (
    <Button variant="secondary" onClick={dialog.open} disabled={disabled || dialog.busy} data-testid={`${testId}-choose`}>
      {dialog.busy ? 'Opening…' : says}
    </Button>
  )
}

/** The area a file is dropped on, with the button of the dialog in it. */
function DropArea({
  label,
  value,
  words,
  drop,
  dialog,
  disabled,
  testId
}: {
  label: string
  value: string | undefined
  words: LoaderWords
  drop: ReturnType<typeof useFileDrop>
  dialog: FileDialog
  disabled: boolean
  testId: string
}) {
  const chosen = value !== undefined && value.trim() !== '' ? value : null
  const look = ['file-loader', drop.over && 'over', chosen !== null && 'filled', disabled && 'disabled'].filter(Boolean).join(' ')
  return (
    <div className={look} role="group" aria-label={label} {...drop.handlers} data-testid={`${testId}-area`}>
      <AreaContent path={chosen} invitation={words.drop} testId={testId} />
      <ChooseButton says={chosen === null ? words.choose : words.change} dialog={dialog} disabled={disabled} testId={testId} />
    </div>
  )
}

/**
 * The one way to give the application a file or a folder (instead of typing its path): a button that opens the system's dialog, and an area a file can be dropped
 * on. Where this build has no dialog (the loopback web mode) the path is typed as before, and the line under it says why.
 */
export function FileLoader({ purpose, label, hint, value, onChoose, disabled = false, testId, compact = false, buttonLabel }: FileLoaderProps) {
  const standard = loaderWords(purpose)
  const words = { ...standard, choose: buttonLabel ?? standard.choose }
  const status = useQuery('media.status', {}, [])
  const [typed, setTyped] = useState('')
  const hand = (paths: string[]): void => {
    drop.clear()
    if (paths.length > 0) onChoose(takesMany(purpose) ? paths : paths.slice(0, 1))
  }
  const drop = useFileDrop(purpose, hand, disabled)
  const [choose, choosing] = useAction(async () => {
    hand(await call('files.choose', { purpose }))
  })

  if (status.data?.canPick === false) {
    return (
      <div className="field" data-testid={testId}>
        {!compact && <span className="field-label">{label}</span>}
        <TypedPath kept={value} typed={typed} setTyped={setTyped} onChoose={onChoose} name={words.typed} disabled={disabled} testId={testId} />
        <span className="hint">This version cannot open a file dialog here, so the path is typed.</span>
      </div>
    )
  }

  const dialog: FileDialog = { open: () => void choose(), busy: choosing.busy }
  if (compact) {
    return (
      <>
        <ChooseButton says={words.choose} dialog={dialog} disabled={disabled} testId={testId} />
        <DropNotice notice={drop.notice} testId={testId} />
        <ErrorNote error={choosing.error} />
      </>
    )
  }

  return (
    <div className="field" data-testid={testId}>
      <span className="field-label">{label}</span>
      <DropArea label={label} value={value} words={words} drop={drop} dialog={dialog} disabled={disabled} testId={testId} />
      {hint && <span className="hint">{hint}</span>}
      <DropNotice notice={drop.notice} testId={testId} />
      <ErrorNote error={choosing.error} />
    </div>
  )
}
