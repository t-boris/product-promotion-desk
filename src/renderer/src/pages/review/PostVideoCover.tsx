import { useId, useState } from 'react'
import type { Attachment, MediaItem, VideoCover } from '../../../../shared/types'
import { videoShapeOf } from '../../../../shared/video-shape'
import { coverVideoOf, COVER_FIRST_FRAME, COVER_HINT, COVER_TOO_LARGE, coverTimeLabel } from '../../../../shared/video-cover'
import { useQuery } from '../../hooks'
import { frameBox } from '../../pictures/video-frame'
import { MAX_PLAY_BYTES } from '../../pictures/video-source'
import { Button, Hint } from '../../ui'
import { useThumb } from './useMedia'
import { VideoCoverChooser } from './VideoCoverChooser'
import './video-cover.css'

export { VideoCoverChooser } from './VideoCoverChooser'

/** A video too large to load into the window, as far as its size is known. */
const isTooLarge = (bytes: number | undefined): boolean => bytes !== undefined && bytes > MAX_PLAY_BYTES

/**
 * The cover of the post's one video, under it: the frame chosen (small, with its moment) or that none is, "Choose the cover…" which opens the window
 * where a frame is picked, and "Back to the first frame" which takes the choice off. `bytes`: the video's size, when the library knows it (a video too
 * large to load into the window cannot have a frame taken here, and says so). `ratio`: the video's shape, for the frames shown.
 */
export function PostVideoCover({ productId, video, bytes, ratio, cover, onChange, disabled }: { productId: string; video: Attachment; bytes?: number; ratio: number; cover: VideoCover | null; onChange: (cover: VideoCover | null) => void; disabled: boolean }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const tooLarge = isTooLarge(bytes)
  return (
    <section className="video-cover" aria-labelledby={`${id}-title`} data-testid="video-cover">
      <span className="field-label" id={`${id}-title`}>
        Cover
      </span>
      <CoverNow cover={cover} ratio={ratio} />
      {!disabled && video.mediaId && !tooLarge && <CoverButtons chosen={cover !== null} onOpen={() => setOpen(true)} onClear={() => onChange(null)} />}
      {!disabled && tooLarge && <Hint data-testid="video-cover-too-large">{COVER_TOO_LARGE}</Hint>}
      <Hint>{COVER_HINT}</Hint>
      {open && video.mediaId && (
        <VideoCoverChooser
          productId={productId}
          mediaId={video.mediaId}
          mime={video.mime}
          name={video.name}
          ratio={ratio}
          startAtMs={cover?.atMs ?? 0}
          onChoose={(chosen) => {
            onChange(chosen)
            setOpen(false)
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </section>
  )
}

/** The frame chosen, small, with its moment; or that none is chosen. */
function CoverNow({ cover, ratio }: { cover: VideoCover | null; ratio: number }) {
  const shown = useThumb(cover?.picture.mediaId, 160)
  return (
    <div className="video-cover-row">
      {cover && (
        <div className="video-cover-thumb" style={frameBox(ratio, 72)} data-testid="video-cover-thumb">
          {shown && <img src={shown} alt={`The cover: the frame at ${coverTimeLabel(cover.atMs)}`} />}
        </div>
      )}
      <span className="small" data-testid="video-cover-state">
        {cover ? `The frame at ${coverTimeLabel(cover.atMs)}` : COVER_FIRST_FRAME}
      </span>
    </div>
  )
}

/** The way to choose a frame, and, once one is chosen, to take the choice off. */
function CoverButtons({ chosen, onOpen, onClear }: { chosen: boolean; onOpen: () => void; onClear: () => void }) {
  return (
    <div className="quick-own-actions">
      <Button onClick={onOpen} data-testid="video-cover-choose">
        Choose the cover…
      </Button>
      {chosen && (
        <Button onClick={onClear} data-testid="video-cover-clear">
          Back to the first frame
        </Button>
      )}
    </div>
  )
}

/** The shape the library read from the video's header; a phone's screen until it is known. */
const ratioOf = (row: MediaItem | undefined): number => (row ? videoShapeOf(row.width, row.height)?.ratio : undefined) ?? 9 / 16

/**
 * The cover of a post written in the editor: offered while the post carries one video (which video a cover is of is then plain), with the video's size
 * and shape read from its row of the library.
 */
export function PostVideoCoverOf({ productId, attachments, cover, onChange, disabled }: { productId: string; attachments: readonly Attachment[]; cover: VideoCover | null; onChange: (cover: VideoCover | null) => void; disabled: boolean }) {
  const video = coverVideoOf(attachments)
  const mediaId = video?.mediaId
  const found = useQuery('media.item', { id: mediaId ?? '' }, ['media'], { skip: !mediaId })
  if (!video || !mediaId) return null
  const row = found.data?.id === mediaId ? found.data : undefined
  return <PostVideoCover productId={productId} video={video} bytes={row?.bytes} ratio={ratioOf(row)} cover={cover} onChange={onChange} disabled={disabled} />
}
