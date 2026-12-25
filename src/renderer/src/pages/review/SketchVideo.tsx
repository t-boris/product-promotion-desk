import type { RenderedPost } from '../../../../shared/post-format'
import { isVideoMime, type MediaItem } from '../../../../shared/types'
import { videoFrame, videoFrameNote, videoShapeOf, type VideoFrame } from '../../../../shared/video-shape'
import { useQuery } from '../../hooks'
import { PlayableVideo } from '../../pictures/PlayableVideo'
import { frameBox } from '../../pictures/video-frame'

/** The tallest a post's one video is drawn in a sketch; its width follows the frame's shape (a 9:16 screen is about 200 wide). */
const SKETCH_VIDEO_HEIGHT = 360

/** The one video of a post, as the platform frames it (`frame`), playing where it is. */
export interface SketchVideo {
  frame: VideoFrame
  /** Its size in bytes, when the library knows it: a video too large to load into the window is played by the system. */
  bytes?: number
}

/** The one video of a post in the frame its platform gives it (a 9:16 screen, or its own shape); it plays there, whole, on black where it leaves room. */
export function SketchVideoFrame({ video, mediaId, mime, name, poster }: { video: SketchVideo; mediaId: string; mime: string; name: string; poster: string | undefined }) {
  const { ratio, screen } = video.frame
  return (
    <div className={`pv-picture pv-video${screen ? ' screen' : ''}`} style={frameBox(ratio, SKETCH_VIDEO_HEIGHT)} data-testid="preview-video" data-screen={screen ? 'yes' : 'no'}>
      <PlayableVideo mediaId={mediaId} mime={mime} name={name} bytes={video.bytes} poster={poster} whole />
    </div>
  )
}

/**
 * A post that is one video is framed as the platform shows it (a Reel, a feed video), from the shape the library read from its header; `note` is
 * what the platform does with a video of that shape (Facebook's feed and Reels), said with the post's other notes.
 */
export function useSketchVideo(rendered: RenderedPost, platform: string, reel: boolean): { video: SketchVideo | undefined; note: string | null } {
  const only = onlyVideoOf(rendered)
  const found = useQuery('media.item', { id: only?.mediaId ?? '' }, ['media'], { skip: !only?.mediaId })
  return sketchVideoOf(rendered, platform, reel, only?.mediaId && found.data?.id === only.mediaId ? found.data : null)
}

/** The attachment of a post that is one video and nothing else; null for any other post. */
export const onlyVideoOf = (rendered: RenderedPost) => (rendered.attachments.length === 1 && isVideoMime(rendered.attachments[0].mime) ? rendered.attachments[0] : null)

/** The frame and the note of a post's one video on `platform`, from its row of the library (`row`: null while it is not known). */
export function sketchVideoOf(rendered: RenderedPost, platform: string, reel: boolean, row: MediaItem | null): { video: SketchVideo | undefined; note: string | null } {
  if (!onlyVideoOf(rendered)) return { video: undefined, note: null }
  const shape = row ? videoShapeOf(row.width, row.height) : null
  return { video: { frame: videoFrame(platform, reel, shape), bytes: row?.bytes }, note: videoFrameNote(platform, reel, shape) }
}
