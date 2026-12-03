import { useState, type ClipboardEvent, type DragEvent, type ReactNode } from 'react'
import { isVideoMime, type Attachment, type MediaItem } from '../../../../../shared/types'
import { pictureRulesText } from '../../../../../shared/post-pictures'
import { call, useAction, useQuery } from '../../../hooks'
import { ViewableImage } from '../../../pictures/ViewableImage'
import { mediaPicture } from '../../../pictures/picture-viewer'
import { Badge, Button, ErrorNote, Hint } from '../../../ui'
import { imageFilesOf } from '../editor-marks'
import { MakePicture } from '../MakePicture'
import { toAttachment } from '../PostEditorParts'
import { addImageFiles, addVideoFiles, useThumb, videoFilesOf } from '../useMedia'
import { afterAdding, libraryPictures, videoDrop } from './own-files'
import { factsOfMedia, pictureCheck, shapeHint } from './picture-check'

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

/**
 * The picture of a quick post when it is not the card: one picture, from the AI ("Make a picture"), from a file, pasted or dropped, or from the
 * library of the product. Choosing one replaces the one before; the card stays as it was in case the owner goes back. What the ticked platforms
 * refuse about the picture is said under it, from the one table the approval reads (`pictureCheck`). A video dropped here is taken as the post's
 * video (`onChoose` then moves the post to "Video", with the lines to say about it there), as a video chosen in the file dialog is. "Remove from the
 * post" takes the picture out of the post (`onRemove`); the library keeps it.
 */
export function OwnPicture({
  productId,
  picture,
  caption,
  platforms,
  disabled,
  onChoose,
  onRemove,
  wish,
  onWish,
  extras
}: {
  productId: string
  picture: Attachment | null
  caption: string
  platforms: readonly string[]
  disabled: boolean
  /** `told`: what to say about the file; for a video it is said under "Video", where the post moves. */
  onChoose: (file: Attachment, told: string[]) => void
  onRemove: () => void
  /** The description an illustration is made from, kept by the form (the AI's help proposes one into it). */
  wish: string
  onWish: (wish: string) => void
  extras?: ReactNode
}) {
  const status = useQuery('media.status', {}, [])
  const library = useQuery('media.list', { productId }, ['media'])
  const [making, setMaking] = useState(false)
  const [showLibrary, setShowLibrary] = useState(false)
  // Each line is said on its own, so each is read (and translated) whole.
  const [notices, setNotices] = useState<string[]>([])
  const [over, setOver] = useState(false)
  const canPick = status.data?.canPick === true
  const use = (item: MediaItem, told: string[] = []): void => {
    onChoose(toAttachment(item), told)
    // A video moves the post to "Video", which says the lines; a picture stays here, and so do they.
    setNotices(isVideoMime(item.mime) ? [] : told)
  }
  const [pick, picking] = useAction(async () => {
    setNotices([])
    const items = await call('media.pick', { productId })
    if (items.length > 0) use(items[0], items.length > 1 ? ['A post has one picture or one video: the first of the files you chose is used.'] : [])
  })
  const [add, adding] = useAction(async (files: File[], origin: 'pasted' | 'dropped', skipped?: number) => {
    const { items, refused } = await addImageFiles(productId, files, origin)
    const told = [...refused]
    if (items.length > 1) told.push('A quick post has one picture: the first was used.')
    if (skipped !== undefined && skipped > 0) told.push(`${skipped} file${skipped === 1 ? ' that is' : 's that are'} not a picture ${skipped === 1 ? 'was' : 'were'} left out.`)
    if (items.length > 0) use(items[0], told)
    else setNotices(told)
  })
  const [addVideo, addingVideo] = useAction(async (file: File, told: string[]) => {
    const { items, refused } = await addVideoFiles(productId, [file], canPick ? 'Choose a file…' : null)
    if (items.length > 0) use(items[0], told)
    else setNotices(afterAdding(false, refused, told))
  })
  const onPaste = (event: ClipboardEvent<HTMLDivElement>): void => {
    const images = imageFilesOf(event.clipboardData.files)
    if (images.length === 0 || disabled) return
    event.preventDefault()
    void add(images, 'pasted')
  }
  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    setOver(false)
    // A file that is dropped and not taken would open in this window and lose the post being written: it is always taken, and refused in words.
    if (event.dataTransfer.files.length > 0) event.preventDefault()
    if (disabled) return
    const images = imageFilesOf(event.dataTransfer.files)
    if (images.length === 0) {
      const { take, notices } = videoDrop(event.dataTransfer.files.length, videoFilesOf(event.dataTransfer.files))
      if (take !== null) void addVideo(take, notices)
      else if (event.dataTransfer.files.length > 0) setNotices(['Only PNG, JPEG, GIF and WebP pictures, or one video, can be added to a post.'])
      return
    }
    void add(images, 'dropped', event.dataTransfer.files.length - images.length)
  }
  const row = picture?.mediaId ? library.data?.find((item) => item.id === picture.mediaId) : undefined
  const problems = row ? pictureCheck(platforms, factsOfMedia(row)) : []
  const hint = shapeHint(platforms)
  const rules = [...new Set(platforms)].map(pictureRulesText).filter((line): line is string => line !== null)
  const unused = libraryPictures(library.data ?? [], picture?.mediaId)

  return (
    <div className="quick-own" data-testid="quick-own-picture">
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
      {!disabled && (
        <PictureActions
          making={{ open: making, toggle: () => setMaking(!making) }}
          pick={canPick ? { run: () => void pick(), busy: picking.busy || adding.busy || addingVideo.busy } : null}
          library={unused.length > 0 ? { count: unused.length, open: showLibrary, toggle: () => setShowLibrary(!showLibrary) } : null}
          remove={
            picture
              ? () => {
                  setNotices([])
                  onRemove()
                }
              : null
          }
        />
      )}
      {adding.busy && <Hint>Adding the picture…</Hint>}
      {addingVideo.busy && <Hint>Adding the video…</Hint>}
      {showLibrary && !disabled && unused.length > 0 && (
        <div className="post-thumbs post-library" data-testid="quick-library-list">
          {unused.map((item) => (
            <LibraryPicture key={item.id} item={item} onUse={() => use(item)} />
          ))}
        </div>
      )}
      {making && !disabled && (
        <MakePicture
          productId={productId}
          title=""
          text={caption}
          description={wish}
          onDescription={onWish}
          onUse={(item) => {
            use(item)
            setMaking(false)
          }}
          onClose={() => setMaking(false)}
        />
      )}
      {hint && <Hint data-testid="quick-shape-hint">{hint}</Hint>}
      {rules.length > 0 && (
        <ul className="quick-rules muted small" data-testid="quick-picture-rules">
          {rules.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {problems.length > 0 && (
        <ul className="quick-problems small" data-testid="quick-picture-problems">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      {picture && row === undefined && library.data !== undefined && <Badge tone="warn">This picture is not in the library any more.</Badge>}
      <ErrorNote error={picking.error ?? adding.error ?? addingVideo.error} />
      {notices.map((line) => (
        <ErrorNote key={line} error={line} />
      ))}
      {extras}
    </div>
  )
}

/** A tile of the library: the whole tile is the button that uses the picture, so its thumbnail is a plain picture (a second button inside it would be wrong). */
function LibraryPicture({ item, onUse }: { item: MediaItem; onUse: () => void }) {
  const url = useThumb(item.id, 128)
  return (
    <button type="button" className="post-picture library" onClick={onUse} title={item.description || item.name}>
      <div className="post-thumb">{url ? <img src={url} alt={item.name} /> : <span className="muted small">{url === null ? 'Picture removed' : '…'}</span>}</div>
      <div className="post-picture-name">{item.name}</div>
    </button>
  )
}

/** The buttons under the picture: make one, choose a file, choose one of the library, take it out of the post. Each is shown when it can be used. */
function PictureActions({ making, pick, library, remove }: { making: { open: boolean; toggle: () => void }; pick: { run: () => void; busy: boolean } | null; library: { count: number; open: boolean; toggle: () => void } | null; remove: (() => void) | null }) {
  return (
    <div className="quick-own-actions">
      <Button onClick={making.toggle} aria-expanded={making.open} data-testid="quick-make">
        Make a picture…
      </Button>
      {pick && (
        <Button onClick={pick.run} disabled={pick.busy} data-testid="quick-choose">
          Choose a file…
        </Button>
      )}
      {library && (
        <Button onClick={library.toggle} aria-expanded={library.open} data-testid="quick-library">
          From the library ({library.count})
        </Button>
      )}
      {remove && (
        <Button onClick={remove} data-testid="quick-picture-remove">
          Remove from the post
        </Button>
      )}
    </div>
  )
}
