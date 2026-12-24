import { useState, type DragEvent } from 'react'
import type { Attachment, MediaItem, VideoCover } from '../../../../../shared/types'
import { videoShapeHint, videoShapeLabel, videoShapeOf, type VideoShape } from '../../../../../shared/video-shape'
import { call, useAction, useQuery } from '../../../hooks'
import { PlayableVideo } from '../../../pictures/PlayableVideo'
import { frameBox } from '../../../pictures/video-frame'
import { VideoTile } from '../../../pictures/VideoTile'
import { Badge, Button, ErrorNote, Hint } from '../../../ui'
import { toAttachment } from '../PostEditorParts'
import { PostVideoCover } from '../PostVideoCover'
import { addVideoFiles, useThumb, videoFilesOf } from '../useMedia'
import { afterAdding, libraryVideos, notAVideo, videoDrop } from './own-files'
import { videoNotes } from './video-notes'

/** The height of the chosen video's frame; its width follows the video's shape (a 9:16 video is 160 wide). */
const FRAME_HEIGHT = 284

/**
 * The video the owner chose, in a frame of its own shape (9:16 until its shape is known), with its shape and size in words under it. Pressing the
 * frame plays it here, whole; `item` is its row of the library (its bytes: a video too large to load into the window says so).
 */
export function ChosenVideo({ video, item, shape, cover = null }: { video: Attachment; item: MediaItem | undefined; shape: VideoShape | null; cover?: VideoCover | null }) {
  // Before it plays, the video shows its cover when the owner chose one: the frame a reader will see first.
  const own = useThumb(video.mediaId, 360)
  const chosen = useThumb(cover?.picture.mediaId, 360)
  const poster = cover ? (chosen ?? own) : own
  return (
    <div className="quick-chosen quick-chosen-video" data-testid="quick-chosen-video">
      <div className="quick-video-frame" style={frameBox(shape?.ratio ?? 9 / 16, FRAME_HEIGHT)} data-testid="quick-video-frame">
        {video.mediaId ? <PlayableVideo mediaId={video.mediaId} mime={video.mime} name={video.name} bytes={item?.bytes} poster={poster} whole /> : <VideoTile poster={poster} name={video.name} />}
      </div>
      <span className="quick-chosen-name small" title={video.name}>
        {video.name}
      </span>
      {shape && (
        <span className="muted small" data-testid="quick-video-shape">
          {videoShapeLabel(shape)}
        </span>
      )}
    </div>
  )
}

/**
 * Where a video is dropped from the Finder, showing the one chosen. A file that is dropped and not taken would open in this window and lose the post
 * being written: every drop of files is taken here and handed on (`onFiles`), which takes or refuses them in words.
 */
function VideoDropzone({ video, item, shape, cover, disabled, canPick, onFiles }: { video: Attachment | null; item: MediaItem | undefined; shape: VideoShape | null; cover: VideoCover | null; disabled: boolean; canPick: boolean; onFiles: (files: FileList) => void }) {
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
        <ChosenVideo video={video} item={item} shape={shape} cover={cover} />
      ) : (
        <span className="muted" data-testid="quick-no-video">
          No video chosen yet.
        </span>
      )}
      {!disabled && <span className="muted small">{canPick ? 'Drop a video here from the Finder, or choose one.' : 'Drop a video here from the Finder.'}</span>}
    </div>
  )
}

/** What each ticked platform does with the video, and whether its shape fills the screen of Reels and Stories. */
function VideoNotes({ platforms, reelOffered, story, shape }: { platforms: readonly string[]; reelOffered: boolean; story: boolean; shape: VideoShape | null }) {
  if (platforms.length === 0) return null
  const hint = videoShapeHint(shape, platforms)
  return (
    <ul className="quick-rules muted small" data-testid="quick-video-notes">
      {videoNotes(platforms, { reelOffered, story }).map((line) => (
        <li key={line}>{line}</li>
      ))}
      {hint && <li data-testid="quick-video-shape-hint">{hint}</li>}
    </ul>
  )
}

/**
 * The video of a quick post, instead of a picture: a Reel on Instagram, a video post (or a Reel) on Facebook, a video post on Threads. It comes from a
 * file (the dialog lists videos only), dropped from the Finder, or from the videos of the product's library; choosing one replaces the one before. A
 * video is added by its path: the application copies it from where it is (`media.pick`, `media.addPath`). What each ticked platform does
 * with it is said under it (`reelOffered`: a Reel can be chosen below; `story`: Instagram publishes it as a Story). `carried` are lines about a video
 * taken under "Own picture", which moved the post here: they are said here, where the owner now looks. The video plays where it is shown, its shape
 * is said from the size the library read from its header, and "Remove from the post" takes it out of the post (`onRemove`); the library keeps it.
 * Under the buttons stands its cover (`cover`, `onCover`): the frame the owner chose to be shown before the video plays.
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
  onRemove: () => void
  cover?: VideoCover | null
  onCover?: (cover: VideoCover | null) => void
  /** Leaves for the Studio to make a video with the AI. */
  onCreate?: () => void
}) {
  const { productId, video, disabled, onChoose, onRemove } = props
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
  // "Show file" puts the video in the Finder (where Space plays it, and from where it can be posted by hand).
  const [reveal, revealing] = useAction(async (id: string) => {
    await call('media.reveal', { id })
  })
  const onFiles = (files: FileList): void => {
    const { take, notices: told } = videoDrop(files.length, videoFilesOf(files))
    setNotices(take === null ? told : [])
    if (take !== null) void add(take, told)
  }
  const unused = libraryVideos(library.data ?? [], video?.mediaId)
  const row = video?.mediaId ? library.data?.find((item) => item.id === video.mediaId) : undefined
  const inLibrary = video?.mediaId ? row !== undefined : true
  const shape = row ? videoShapeOf(row.width, row.height) : null
  const actions: VideoActionsProps = {
    pick: canPick ? { run: () => void pick(), busy: picking.busy || adding.busy } : null,
    reveal: video?.mediaId && status.data?.canReveal === true ? { run: () => void reveal(video.mediaId as string), busy: revealing.busy } : null,
    library: unused.length > 0 ? { count: unused.length, open: showLibrary, toggle: () => setShowLibrary(!showLibrary) } : null,
    create: props.onCreate ?? null,
    remove: video
      ? () => {
          setNotices([])
          onRemove()
        }
      : null
  }

  return (
    <div className="quick-own" data-testid="quick-own-video">
      <VideoDropzone video={video} item={row} shape={shape} cover={props.cover ?? null} disabled={disabled} canPick={canPick} onFiles={onFiles} />
      {!disabled && <VideoActions {...actions} />}
      {!disabled && !video && props.onCreate && <Hint>Making a video opens in the Studio. This post is kept, and you come back to it with the finished video.</Hint>}
      {video && props.onCover && <PostVideoCover productId={productId} video={video} bytes={row?.bytes} ratio={shape?.ratio ?? 9 / 16} cover={props.cover ?? null} onChange={props.onCover} disabled={disabled} />}
      {adding.busy && <Hint>Adding the video…</Hint>}
      {showLibrary && !disabled && unused.length > 0 && (
        <div className="post-thumbs post-library" data-testid="quick-video-library-list">
          {unused.map((item) => (
            <LibraryVideo key={item.id} item={item} onUse={() => use(item)} />
          ))}
        </div>
      )}
      <VideoNotes platforms={props.platforms} reelOffered={props.reelOffered} story={props.story} shape={shape} />
      {video && !inLibrary && library.data !== undefined && <Badge tone="warn">This video is not in the library any more.</Badge>}
      <ErrorNote error={picking.error ?? adding.error ?? revealing.error} />
      {notices.map((line) => (
        <ErrorNote key={line} error={line} />
      ))}
    </div>
  )
}

interface VideoActionsProps {
  pick: { run: () => void; busy: boolean } | null
  reveal: { run: () => void; busy: boolean } | null
  library: { count: number; open: boolean; toggle: () => void } | null
  /** "Create a video with AI": shown where the post can be left for the Studio and come back to. */
  create?: (() => void) | null
  /** "Remove from the post": shown while the post has a video. */
  remove: (() => void) | null
}

/** The buttons under the video: choose one, show its file, choose one of the library, take it out of the post. Each is shown when it can be used. */
export function VideoActions({ pick, reveal, library, create = null, remove }: VideoActionsProps) {
  return (
    <div className="quick-own-actions">
      {pick && (
        <Button onClick={pick.run} disabled={pick.busy} data-testid="quick-choose-video">
          Choose a video…
        </Button>
      )}
      {reveal && (
        <Button onClick={reveal.run} disabled={reveal.busy} data-testid="quick-video-reveal">
          Show file
        </Button>
      )}
      {library && (
        <Button onClick={library.toggle} aria-expanded={library.open} data-testid="quick-video-library">
          From the library ({library.count})
        </Button>
      )}
      {create && (
        <Button variant="secondary" icon="video" onClick={create} data-testid="quick-video-create">
          Create a video with AI
        </Button>
      )}
      {remove && (
        <Button onClick={remove} data-testid="quick-video-remove">
          Remove from the post
        </Button>
      )}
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
      {item.origin === 'generated' && <Badge tone="info">Made with AI</Badge>}
    </button>
  )
}
