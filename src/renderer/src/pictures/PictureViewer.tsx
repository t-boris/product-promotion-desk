import { useEffect, useRef, useState, type RefObject, type SetStateAction } from 'react'
import { createPortal } from 'react-dom'
import { call, useAction, useQuery } from '../hooks'
import { Button, ErrorNote } from '../ui'
import { VIEWER_SIDE, canStep, fitSize, groupLabel, infoLine, nextFocus, savedLine, stepIndex, type PictureSource, type ViewerPicture } from './picture-viewer'
import './picture-viewer.css'

/**
 * The large copy of a picture, as a data address: `undefined` while it is made, `null` when it cannot be (the file is gone, or the system cannot read it).
 * A stored picture is asked for by its id with the longest side the viewer shows; a drawn one is the address it already is.
 */
function useLargeCopy(source: PictureSource): string | null | undefined {
  const media = useQuery('media.thumb', { id: source.kind === 'media' ? source.id : '', side: VIEWER_SIDE }, [], { skip: source.kind !== 'media' })
  const finding = useQuery('findings.picture', { id: source.kind === 'finding' ? source.id : '', side: VIEWER_SIDE }, [], { skip: source.kind !== 'finding' })
  const profile = useQuery('profiles.picture', { id: source.kind === 'profile' ? source.id : '' }, [], { skip: source.kind !== 'profile' })
  if (source.kind === 'drawn') return source.dataUrl
  const asked = { media, finding, profile }[source.kind]
  if (asked.error) return null
  return asked.data === undefined ? undefined : (asked.data?.dataUrl ?? null)
}

/** The Save dialog for a picture, through the call of the place it is kept in. The path it was saved to, or null when the dialog was closed. */
async function saveOf(picture: ViewerPicture): Promise<{ path: string } | null> {
  const { source } = picture
  switch (source.kind) {
    case 'media':
      return call('media.save', { id: source.id })
    case 'finding':
      return call('findings.savePicture', { id: source.id })
    case 'profile':
      return call('profiles.savePicture', { id: source.id })
    case 'drawn':
      return call('pictures.saveDataUrl', { dataUrl: source.dataUrl, name: picture.name })
  }
}

/**
 * A picture shown large over the window, with Download. Fitted to the window and never cropped; a small picture is enlarged to fill the room, up to four times its size. Esc, a press on the dark area or Close
 * closes it; when the picture belongs to a group the arrow keys (and Previous / Next) walk through it, from the first to the last. The focus stays inside while it is
 * open. Download opens the system's Save dialog and writes the original file; closing that dialog changes nothing.
 */
export function PictureViewer({ pictures, start = 0, onClose }: { pictures: readonly ViewerPicture[]; start?: number; onClose: () => void }) {
  // Over the whole window, outside the page it was opened from: what is pressed here is not pressed on the card or the row behind it.
  return createPortal(<ViewerSheet pictures={pictures} start={start} onClose={onClose} />, document.body)
}

interface Size {
  width: number
  height: number
}

/** What the listeners of the window read: they are set once, and the viewer changes under them. */
interface LatestView {
  index: number
  length: number
  onClose: () => void
}

/** The room the picture has: the stage between the bars. The picture is sized to it (`fitSize`), so a small one is enlarged and a large one is fitted. */
function useRoom(stage: RefObject<HTMLDivElement | null>): Size | null {
  const [room, setRoom] = useState<Size | null>(null)
  useEffect(() => {
    const element = stage.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => setRoom({ width: Math.floor(entry.contentRect.width), height: Math.floor(entry.contentRect.height) }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return room
}

/** The viewer hears a key and nothing else does. */
function keepKey(event: KeyboardEvent): void {
  event.preventDefault()
  event.stopPropagation()
}

/** Tab and Shift+Tab walk through the viewer's own buttons. */
function moveFocus(event: KeyboardEvent, root: HTMLElement | null): void {
  const places = [...(root?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])]
  const next = nextFocus(places.length, places.indexOf(document.activeElement as HTMLElement), event.shiftKey)
  keepKey(event)
  if (next >= 0) places[next].focus()
}

/** Takes the focus into the viewer and hears its keys while it is open: Esc closes, the arrows walk through the group, Tab stays inside. */
function useViewerKeys(root: RefObject<HTMLDivElement | null>, latest: RefObject<LatestView>, showAt: (index: number) => void): void {
  useEffect(() => {
    root.current?.focus()
    const walk = (event: KeyboardEvent, delta: number): void => {
      const { length, index } = latest.current
      if (!canStep(index, delta, length)) return
      keepKey(event)
      showAt(stepIndex(index, delta, length))
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        keepKey(event)
        latest.current.onClose()
      } else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && latest.current.length > 1) {
        walk(event, event.key === 'ArrowLeft' ? -1 : 1)
      } else if (event.key === 'Tab') {
        moveFocus(event, root.current)
      }
    }
    // Captured: while a picture is large nothing else on the page hears the keys.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
}

/** Download and "Show in Finder" for the picture shown, and the path it was saved to until another picture is shown. */
function useSaving(picture: ViewerPicture) {
  const [saved, setSaved] = useState<string | null>(null)
  const [download, downloading] = useAction(async () => {
    setSaved(null)
    const result = await saveOf(picture)
    if (result) setSaved(result.path)
  })
  const [reveal, revealing] = useAction(async () => {
    if (saved) await call('pictures.revealSaved', { path: saved })
  })
  return { saved, forget: () => setSaved(null), download, downloading, reveal, revealing }
}

/** The page below hears nothing of what happens in the viewer (a press must not reach the card or the row the picture sits in). */
const hush = (event: { stopPropagation(): void }): void => event.stopPropagation()

/** The viewer itself: the backdrop, the bars and the picture. Apart from the portal so that it can be drawn to markup in a test. */
export function ViewerSheet({ pictures, start = 0, onClose }: { pictures: readonly ViewerPicture[]; start?: number; onClose: () => void }) {
  const [index, setIndex] = useState(Math.min(Math.max(start, 0), Math.max(pictures.length - 1, 0)))
  const picture = pictures[index]
  const [measured, setMeasured] = useState<Size | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const latest = useRef<LatestView>({ index, length: pictures.length, onClose })
  latest.current = { index, length: pictures.length, onClose }
  const large = useLargeCopy(picture.source)
  const saving = useSaving(picture)
  const room = useRoom(stage)
  const showAt = (next: SetStateAction<number>): void => {
    setIndex(next)
    setMeasured(null)
    saving.forget()
  }
  useViewerKeys(root, latest, showAt)

  // A press on the dark area (outside the bars and the picture) closes it; a press on the picture or a button does not.
  const closeOnDark = (event: { target: EventTarget; currentTarget: EventTarget }): void => {
    if (event.target === event.currentTarget) onClose()
  }
  return (
    <div className="picture-viewer-backdrop" onMouseDown={closeOnDark} onClick={hush} onKeyDown={hush} data-testid="picture-viewer-backdrop">
      <div className="picture-viewer" role="dialog" aria-modal="true" aria-label="Picture viewer" tabIndex={-1} ref={root} data-testid="picture-viewer">
        <ViewerBar line={infoLine(picture, measured)} downloading={saving.downloading.busy} onDownload={() => void saving.download()} onClose={onClose} />
        <div className="picture-viewer-stage" onMouseDown={closeOnDark} ref={stage} data-testid="picture-viewer-stage">
          <StagePicture picture={picture} large={large} size={measured && room ? fitSize(measured, room) : null} onMeasured={setMeasured} />
        </div>
        <div className="picture-viewer-foot">
          <GroupWalk index={index} length={pictures.length} onStep={(delta) => showAt((at) => stepIndex(at, delta, latest.current.length))} />
          {saving.saved !== null && <SavedPlace path={saving.saved} revealing={saving.revealing.busy} onReveal={() => void saving.reveal()} />}
          <ErrorNote error={saving.downloading.error ?? saving.revealing.error} />
        </div>
      </div>
    </div>
  )
}

function ViewerBar({ line, downloading, onDownload, onClose }: { line: string; downloading: boolean; onDownload: () => void; onClose: () => void }) {
  return (
    <div className="picture-viewer-bar">
      <span className="picture-viewer-name" title={line} data-testid="picture-viewer-name">
        {line}
      </span>
      <Button variant="primary" onClick={onDownload} disabled={downloading} data-testid="picture-download">
        Download
      </Button>
      <Button onClick={onClose} data-testid="picture-close">
        Close
      </Button>
    </div>
  )
}

/** The large copy, the small one the screen already holds when the large one cannot be made, or a line that says why there is no picture. */
function StagePicture({ picture, large, size, onMeasured }: { picture: ViewerPicture; large: string | null | undefined; size: Size | null; onMeasured: (size: Size) => void }) {
  const shown = large ?? (large === null ? (picture.preview ?? null) : undefined)
  if (!shown) {
    return (
      <span className="picture-viewer-note" data-testid="picture-viewer-note">
        {shown === null ? 'This picture could not be shown.' : 'Opening the picture…'}
      </span>
    )
  }
  return (
    <img
      src={shown}
      alt={picture.alt}
      style={size ?? undefined}
      onLoad={(event) => onMeasured({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
      data-testid="picture-viewer-image"
    />
  )
}

/** Previous and Next with the place in the group; nothing for a picture on its own. */
function GroupWalk({ index, length, onStep }: { index: number; length: number; onStep: (delta: number) => void }) {
  const label = groupLabel(index, length)
  if (label === null) return null
  return (
    <div className="picture-viewer-walk" data-testid="picture-viewer-walk">
      <Button onClick={() => onStep(-1)} disabled={!canStep(index, -1, length)} data-testid="picture-previous">
        Previous
      </Button>
      <span className="picture-viewer-count" aria-live="polite" data-testid="picture-viewer-count">
        {label}
      </span>
      <Button onClick={() => onStep(1)} disabled={!canStep(index, 1, length)} data-testid="picture-next">
        Next
      </Button>
    </div>
  )
}

function SavedPlace({ path, revealing, onReveal }: { path: string; revealing: boolean; onReveal: () => void }) {
  return (
    <div className="picture-viewer-saved" data-testid="picture-viewer-saved">
      <span className="picture-viewer-saved-line" title={path}>
        {savedLine(path)}
      </span>
      <Button variant="quiet" onClick={onReveal} disabled={revealing} data-testid="picture-reveal">
        Show in Finder
      </Button>
    </div>
  )
}
