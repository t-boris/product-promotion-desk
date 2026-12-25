import { useState, type ClipboardEvent, type DragEvent } from 'react'
import type { Attachment } from '../../../../../shared/types'
import { ViewableImage } from '../../../pictures/ViewableImage'
import { mediaPicture } from '../../../pictures/picture-viewer'
import { imageFilesOf } from '../editor-marks'
import { useThumb } from '../useMedia'

/** The picture the owner chose, as a frame the size of a thumbnail. */
function Chosen({ picture }: { picture: Attachment }) {
  const url = useThumb(picture.mediaId, 360)
  return (
    <div className="quick-chosen" data-testid="quick-chosen-picture">
      <div className="quick-chosen-frame">
        {url && picture.mediaId ? <ViewableImage src={url} alt={picture.name} picture={mediaPicture({ id: picture.mediaId, name: picture.name })} /> : <span className="muted small">{url === null ? 'Picture removed' : '…'}</span>}
      </div>
      <span className="quick-chosen-name small" title={picture.name}>
        {picture.name}
      </span>
    </div>
  )
}

/** Where a picture is pasted or dropped, showing the one chosen. What is dropped is handed on whole (`onDropped`), which takes or refuses it in words. */
export function PictureDropzone({ picture, disabled, canPick, onPasted, onDropped }: { picture: Attachment | null; disabled: boolean; canPick: boolean; onPasted: (images: File[]) => void; onDropped: (files: FileList) => void }) {
  const [over, setOver] = useState(false)
  const onPaste = (event: ClipboardEvent<HTMLDivElement>): void => {
    const images = imageFilesOf(event.clipboardData.files)
    if (images.length === 0 || disabled) return
    event.preventDefault()
    onPasted(images)
  }
  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    setOver(false)
    // A file that is dropped and not taken would open in this window and lose the post being written: it is always taken, and refused in words.
    if (event.dataTransfer.files.length > 0) event.preventDefault()
    if (!disabled) onDropped(event.dataTransfer.files)
  }
  return (
    <div
      className={`quick-dropzone${over ? ' over' : ''}${picture ? ' filled' : ''}`}
      tabIndex={disabled ? -1 : 0}
      role="group"
      aria-label="Picture of the post"
      onPaste={onPaste}
      onDrop={onDrop}
      onDragOver={(e) => {
        if (!disabled && Array.from(e.dataTransfer.types).includes('Files')) {
          e.preventDefault()
          setOver(true)
        }
      }}
      onDragLeave={() => setOver(false)}
      data-testid="quick-dropzone"
    >
      {picture ? (
        <Chosen picture={picture} />
      ) : (
        <span className="muted" data-testid="quick-no-picture">
          No picture chosen yet.
        </span>
      )}
      {!disabled && <span className="muted small">{canPick ? 'Paste a picture (⌘V) or drop it here, or choose a file.' : 'Paste a picture (⌘V) or drop it here.'}</span>}
    </div>
  )
}
