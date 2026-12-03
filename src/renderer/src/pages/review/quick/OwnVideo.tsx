import { useState, type DragEvent } from 'react'
import type { Attachment, MediaItem } from '../../../../../shared/types'
import { call, useAction, useQuery } from '../../../hooks'
import { VideoTile } from '../../../pictures/VideoTile'
import { Badge, Button, ErrorNote, Hint } from '../../../ui'
import { toAttachment } from '../PostEditorParts'
import { addVideoFiles, useThumb, videoFilesOf } from '../useMedia'
import { afterAdding, libraryVideos, notAVideo, videoDrop } from './own-files'
import { VIDEO_SHAPE_HINT, videoNotes } from './video-notes'

/** The video the owner chose, as a frame of itself with a play mark; the system plays it ("Show file"). */
function ChosenVideo({ video }: { video: Attachment }) {
  const poster = useThumb(video.mediaId, 360)
  return (
    <div className="quick-chosen" data-testid="quick-chosen-video">
      <div className="quick-chosen-frame quick-video-frame">
        <VideoTile poster={poster} name={video.name} />
      </div>
      <span className="quick-chosen-name small" title={video.name}>
        {video.name}
      </span>
    </div>
  )
}

/**
 * Where a video is dropped from the Finder, showing the one chosen. A file that is dropped and not taken would open in this window and lose the post
 * being written: every drop of files is taken here and handed on (`onFiles`), which takes or refuses them in words.
 */
function VideoDropzone({ video, disabled, canPick, onFiles }: { video: Attachment | null; disabled: boolean; canPick: boolean; onFiles: (files: FileList) => void }) {
  const [over, setOver] = useState(false)
  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    setOver(false)
    if (event.dataTransfer.files.length > 0) event.preventDefault()
    if (!disabled) onFiles(event.dataTransfer.files)
  }
  return (
    <div
      className={`quick-dropzone${over ? ' over' : ''}${video ? ' filled' : ''}`}
      tabIndex={disabled ? -1 : 0}
      role="group"
      aria-label="Video of the post"
      onDrop={onDrop}
      onDragOver={(e) => {
        if (!disabled && Array.from(e.dataTransfer.types).includes('Files')) {
          e.preventDefault()
          setOver(true)
        }
      }}
      onDragLeave={() => setOver(false)}
      data-testid="quick-video-dropzone"
    >
      {video ? (
        <ChosenVideo video={video} />
      ) : (
        <span className="muted" data-testid="quick-no-video">
          No video chosen yet.
        </span>
      )}
      {!disabled && <span className="muted small">{canPick ? 'Drop a video here from the Finder, or choose one.' : 'Drop a video here from the Finder.'}</span>}
    </div>
  )
}

/** What each ticked platform does with the video, and the shape that fills the screen. */
function VideoNotes({ platforms, reelOffered, story }: { platforms: readonly string[]; reelOffered: boolean; story: boolean }) {
  if (platforms.length === 0) return null
  return (
    <ul className="quick-rules muted small" data-testid="quick-video-notes">
      {videoNotes(platforms, { reelOffered, story }).map((line) => (
        <li key={line}>{line}</li>
      ))}
      <li>{VIDEO_SHAPE_HINT}</li>
    </ul>
  )
}

/**
 * The video of a quick post, instead of a picture: a Reel on Instagram, a video post (or a Reel) on Facebook, a video post on Threads. It comes from a
 * file (the dialog lists videos only), dropped from the Finder, or from the videos of the product's library; choosing one replaces the one before. A
 * video is never read into the window: the application copies it from where it is (`media.pick`, `media.addPath`). What each ticked platform does
 * with it is said under it (`reelOffered`: a Reel can be chosen below; `story`: Instagram publishes it as a Story). `carried` are lines about a video
 * taken under "Own picture", which moved the post here: they are said here, where the owner now looks.
 */
export function OwnVideo(props: {
  productId: string
  video: Attachment | null
  platforms: readonly string[]
  reelOffered: boolean
  story: boolean
  disabled: boolean
  carried?: readonly string[]
  onChoose: (video: Attachment) => void
}) {
  const { productId, video, disabled, onChoose } = props
  const status = useQuery('media.status', {}, [])
  const library = useQuery('media.list', { productId }, ['media'])
  const [showLibrary, setShowLibrary] = useState(false)
  // Each line is said on its own, so each is read (and translated) whole.
  const [notices, setNotices] = useState<string[]>(() => [...(props.carried ?? [])])
  const canPick = status.data?.canPick === true
  /** Uses a file as the video, and says the rest; a file that is not a video is refused in words, whichever way it came in. */
  const use = (item: MediaItem, told: string[] = []): void => {
    const refusal = notAVideo(item)
    if (refusal === null) onChoose(toAttachment(item))
    setNotices(refusal === null ? told : afterAdding(false, [refusal], told))
  }
  const [pick, picking] = useAction(async () => {
    setNotices([])
    const items = await call('media.pick', { productId, only: 'video' })
    // The dialog of videos takes one file.
    if (items.length > 0) use(items[0])
  })
  const [add, adding] = useAction(async (file: File, told: string[]) => {
    const { items, refused } = await addVideoFiles(productId, [file], canPick ? 'Choose a video…' : null)
    if (items.length > 0) use(items[0], told)
    else setNotices(afterAdding(false, refused, told))
  })
  // A video is played by the system: "Show file" puts it in the Finder, where Space plays it.
  const [reveal, revealing] = useAction(async (id: string) => {
    await call('media.reveal', { id })
  })
  const onFiles = (files: FileList): void => {
    const { take, notices: told } = videoDrop(files.length, videoFilesOf(files))
    setNotices(take === null ? told : [])
    if (take !== null) void add(take, told)
  }
  const unused = libraryVideos(library.data ?? [], video?.mediaId)
  const inLibrary = video?.mediaId ? (library.data ?? []).some((item) => item.id === video.mediaId) : true

  return (
    <div className="quick-own" data-testid="quick-own-video">
      <VideoDropzone video={video} disabled={disabled} canPick={canPick} onFiles={onFiles} />
      {!disabled && (
        <div className="quick-own-actions">
          {canPick && (
            <Button onClick={() => void pick()} disabled={picking.busy || adding.busy} data-testid="quick-choose-video">
              Choose a video…
            </Button>
          )}
          {video?.mediaId && status.data?.canReveal === true && (
            <Button onClick={() => void reveal(video.mediaId as string)} disabled={revealing.busy} data-testid="quick-video-reveal">
              Show file
            </Button>
          )}
          {unused.length > 0 && (
            <Button onClick={() => setShowLibrary(!showLibrary)} aria-expanded={showLibrary} data-testid="quick-video-library">
              From the library ({unused.length})
            </Button>
          )}
        </div>
      )}
      {adding.busy && <Hint>Adding the video…</Hint>}
      {showLibrary && !disabled && unused.length > 0 && (
        <div className="post-thumbs post-library" data-testid="quick-video-library-list">
          {unused.map((item) => (
            <LibraryVideo key={item.id} item={item} onUse={() => use(item)} />
          ))}
        </div>
      )}
      <VideoNotes platforms={props.platforms} reelOffered={props.reelOffered} story={props.story} />
      {video && !inLibrary && library.data !== undefined && <Badge tone="warn">This video is not in the library any more.</Badge>}
      <ErrorNote error={picking.error ?? adding.error ?? revealing.error} />
      {notices.map((line) => (
        <ErrorNote key={line} error={line} />
      ))}
    </div>
  )
}

/** A video of the library: the whole tile is the button that uses it. */
function LibraryVideo({ item, onUse }: { item: MediaItem; onUse: () => void }) {
  const poster = useThumb(item.id, 128)
  return (
    <button type="button" className="post-picture library" onClick={onUse} title={item.description || item.name}>
      <div className="post-thumb">
        <VideoTile poster={poster} name={item.name} />
      </div>
      <div className="post-picture-name">{item.name}</div>
    </button>
  )
}
