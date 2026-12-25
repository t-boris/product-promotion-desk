// The pictures and videos of a post under its text (DEC-030): what is attached, and the ways to add one.

import { useState } from 'react'
import { isVideoMime, type Attachment, type MediaItem } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { ViewableImage } from '../../pictures/ViewableImage'
import { mediaPicture, type ViewerPicture } from '../../pictures/picture-viewer'
import { VideoTile } from '../../pictures/VideoTile'
import { Badge, Button, ErrorNote, Hint } from '../../ui'
import type { DraftForm } from './DraftEditor'
import { placedPictures } from './editor-marks'
import { MakePicture } from './MakePicture'
import { useThumb } from './useMedia'
import { keyOf, type PostEditorState } from './usePostEditor'

/** What opens a thumbnail large: the picture, the pictures of the same post, and its place among them. */
interface Viewing {
  picture: ViewerPicture
  group: readonly ViewerPicture[]
  index: number
}

function Thumb({ id, name, viewing, mime }: { id: string | undefined; name: string; viewing?: Viewing; mime?: string }) {
  const url = useThumb(id, 128)
  // A picture of a post written before the library has no copy yet; saving the post makes one.
  if (id === undefined) return <div className="post-thumb"><span className="muted small">Copied when you save</span></div>
  // A video shows a frame of itself (or a plain tile) and is not opened large: the system plays it (Show file).
  if (isVideoMime(mime)) return <div className="post-thumb"><VideoTile poster={url} name={name} /></div>
  // A thumbnail inside a button (a tile of the library that attaches the picture) is not a second button: it stays a plain picture, and the one that is attached opens large.
  const picture = url ? viewing ? <ViewableImage src={url} alt={name} picture={viewing.picture} group={viewing.group} index={viewing.index} /> : <img src={url} alt={name} /> : null
  return <div className="post-thumb">{picture ?? <span className="muted small">{url === null ? 'Picture removed' : '…'}</span>}</div>
}

/** What opens an attachment large: its picture among the pictures of the post; nothing for one that has no copy in the library yet. */
function viewingOf(a: Attachment, viewable: readonly ViewerPicture[]): Viewing | undefined {
  const index = viewable.findIndex((picture) => picture.key === a.mediaId)
  return index < 0 ? undefined : { picture: viewable[index], group: viewable, index }
}

/** The pictures of the post that have a copy in the library: they open large together, in the order of the post; the size comes from the library when it is known. */
function viewableOf(attachments: readonly Attachment[], library: readonly MediaItem[]): ViewerPicture[] {
  return attachments.flatMap((a) => (a.mediaId && !isVideoMime(a.mime) ? [mediaPicture({ id: a.mediaId, name: a.name, ...library.find((item) => item.id === a.mediaId) })] : []))
}

interface AttachedProps {
  /** Whether the application can show a file in the Finder. */
  canReveal: boolean
  disabled: boolean
  editor: PostEditorState
  onReveal: (id: string) => void
}

/** One picture or video of the post, and what can be done with it. */
function AttachedPicture({ attachment: a, viewing, placed, canReveal, disabled, editor, onReveal }: AttachedProps & { attachment: Attachment; viewing: Viewing | undefined; /** Whether the text shows the picture. */ placed: boolean }) {
  const { mediaId } = a
  return (
    <div className="post-picture">
      <Thumb id={mediaId} name={a.name} mime={a.mime} viewing={viewing} />
      <div className="post-picture-name" title={a.name}>
        {a.name}
      </div>
      <div className="post-picture-actions">
        {isVideoMime(a.mime) && mediaId && canReveal && (
          <Button variant="quiet" onClick={() => onReveal(mediaId)} data-testid="video-reveal">
            Show file
          </Button>
        )}
        {placed && <Badge>In the text</Badge>}
        {!placed && !disabled && mediaId && <Button variant="quiet" className="accent" onClick={() => editor.insertAgain(a)}>Place in text</Button>}
        {!disabled && (
          <Button variant="quiet" className="danger" onClick={() => editor.detach(a)}>
            Remove
          </Button>
        )}
      </div>
    </div>
  )
}

/** The strip of what the post has, in the order of the post. */
function AttachedPictures({ form, library, ...actions }: AttachedProps & { form: DraftForm; library: readonly MediaItem[] }) {
  if (form.attachments.length === 0) return null
  const placed = new Set(placedPictures(form.text))
  const viewable = viewableOf(form.attachments, library)
  return (
    <div className="post-thumbs" data-testid="draft-attachments">
      {form.attachments.map((a) => (
        <AttachedPicture key={keyOf(a)} attachment={a} viewing={viewingOf(a, viewable)} placed={a.mediaId !== undefined && placed.has(a.mediaId)} {...actions} />
      ))}
    </div>
  )
}

/** The pictures of the library the post does not have yet: a press puts one into the post. */
function LibraryPictures({ items, onAttach }: { items: readonly MediaItem[]; onAttach: (item: MediaItem) => void }) {
  return (
    <div className="post-thumbs post-library" data-testid="pictures-library-list">
      {items.map((item) => (
        <button key={item.id} type="button" className="post-picture library" onClick={() => onAttach(item)} title={item.description || item.name}>
          <Thumb id={item.id} name={item.name} mime={item.mime} />
          <div className="post-picture-name">{item.name}</div>
        </button>
      ))}
    </div>
  )
}

/** A panel under the pictures that a button of the head opens and closes. */
interface Panel {
  open: boolean
  toggle: () => void
}

interface AddPictureProps {
  /** Whether the application has a dialog to choose files with. */
  canPick: boolean
  busy: boolean
  onPick: () => void
  making: Panel
  library: Panel
  /** How many pictures of the library the post does not have yet. */
  unused: number
}

/** The ways to add a picture. */
function AddPictureButtons({ canPick, busy, onPick, making, library, unused }: AddPictureProps) {
  return (
    <div className="post-pictures-actions">
      {canPick && (
        <Button onClick={onPick} disabled={busy} data-testid="pictures-choose">
          Choose files…
        </Button>
      )}
      <Button onClick={making.toggle} aria-expanded={making.open} data-testid="pictures-make">
        Make a picture…
      </Button>
      {unused > 0 && (
        <Button onClick={library.toggle} aria-expanded={library.open} data-testid="pictures-library">
          From the library ({unused})
        </Button>
      )}
    </div>
  )
}

/** The title of the strip and, in an editor that can still change, the ways to add a picture. */
function PicturesHead({ disabled, ...add }: AddPictureProps & { disabled: boolean }) {
  return (
    <>
      <div className="post-pictures-head">
        <span className="post-pictures-title">Pictures and videos</span>
        {!disabled && <AddPictureButtons {...add} />}
      </div>
      {!disabled && <div className="muted small">{add.canPick ? 'Paste a picture (⌘V) or drop a picture or a video on the text, or choose files.' : 'Paste a picture (⌘V) or drop a picture on the text.'} It is placed in the text where the cursor is. A post takes one video, or pictures.</div>}
    </>
  )
}

/** What an editor that can still change offers under the pictures: the library and the making of a picture, each while it is open. */
function AddPicturePanels({ form, productId, editor, unused, showLibrary, making, onCloseMaking }: { form: DraftForm; productId: string; editor: PostEditorState; unused: readonly MediaItem[]; showLibrary: boolean; making: boolean; onCloseMaking: () => void }) {
  const attach = (item: MediaItem): void => editor.attach(item, true)
  return (
    <>
      {showLibrary && unused.length > 0 && <LibraryPictures items={unused} onAttach={attach} />}
      {making && <MakePicture productId={productId} title={form.title} text={form.text} onUse={attach} onClose={onCloseMaking} />}
    </>
  )
}

/** The pictures of the post, and how to add one: choose files, paste or drop, a picture of the library, or have the AI make one. */
export function PostPictures({ form, productId, disabled, editor }: { form: DraftForm; productId: string; disabled: boolean; editor: PostEditorState }) {
  const status = useQuery('media.status', {}, [])
  const library = useQuery('media.list', { productId }, ['media'])
  const [showLibrary, setShowLibrary] = useState(false)
  const [making, setMaking] = useState(false)
  const [pick, picking] = useAction(async () => {
    editor.attachMany(await call('media.pick', { productId }), true)
  })
  // A video is played by the system: "Show file" puts it in the Finder, where Space plays it.
  const [reveal, revealing] = useAction(async (id: string) => {
    await call('media.reveal', { id })
  })
  const items = library.data ?? []
  const unused = items.filter((item) => !form.attachments.some((a) => a.mediaId === item.id))

  return (
    <div className="post-pictures" data-testid="post-pictures">
      <PicturesHead
        disabled={disabled}
        canPick={status.data?.canPick === true}
        busy={picking.busy || editor.adding}
        onPick={() => void pick()}
        making={{ open: making, toggle: () => setMaking(!making) }}
        library={{ open: showLibrary, toggle: () => setShowLibrary(!showLibrary) }}
        unused={unused.length}
      />
      <AttachedPictures form={form} library={items} canReveal={status.data?.canReveal === true} disabled={disabled} editor={editor} onReveal={(id) => void reveal(id)} />
      {!disabled && <AddPicturePanels form={form} productId={productId} editor={editor} unused={unused} showLibrary={showLibrary} making={making} onCloseMaking={() => setMaking(false)} />}
      {editor.adding && <Hint>Adding the picture…</Hint>}
      <ErrorNote error={picking.error ?? revealing.error ?? editor.notice} />
    </div>
  )
}
