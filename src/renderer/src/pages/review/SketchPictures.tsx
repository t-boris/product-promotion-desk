import { visiblePictures, type PreviewKind } from '../../../../shared/post-preview'
import type { RenderedPost } from '../../../../shared/post-format'
import { isVideoMime } from '../../../../shared/types'
import { PlayableVideo } from '../../pictures/PlayableVideo'
import { CARD_PICTURE_NAME, drawnPicture, mediaPicture } from '../../pictures/picture-viewer'
import { VideoTile } from '../../pictures/VideoTile'
import { ViewableImage } from '../../pictures/ViewableImage'
import { onlyVideoOf, SketchVideoFrame, type SketchVideo } from './SketchVideo'

/** The small copies of the library's pictures, by the id of the picture. */
export type Thumbs = Record<string, string>
type Attached = RenderedPost['attachments'][number]
type Viewable = ReturnType<typeof mediaPicture>

/** A picture that is not saved yet and is drawn from what is on the screen (the card of a quick post): the first picture of the post that has no library id. */
export interface LivePicture {
  url: string
  alt: string
}

/** The slide of a carousel the sketch is on, and the way to another; `live` is the slides drawn from the form, while they are not saved yet. */
export interface Swipe {
  at: number
  onAt: (index: number) => void
  live?: readonly LivePicture[]
}

/** What the pictures of a post are drawn from: the post, the layout of the platform, and what is known of its files. */
export interface PicturesProps {
  rendered: RenderedPost
  kind: PreviewKind
  thumbs: Thumbs
  live?: LivePicture
  video?: SketchVideo
  swipe?: Swipe
}

/** Every picture of the post that is in the library opens large, among the others of the post (also the ones the layout counts as "+N"); the card of a quick post is drawn on the screen. */
const viewablesOf = (all: readonly Attached[], thumbs: Thumbs): Viewable[] =>
  all.flatMap((a) => (a.mediaId && !isVideoMime(a.mime) ? [mediaPicture({ id: a.mediaId, name: a.name }, thumbs[a.mediaId])] : []))

/**
 * The pictures of the post in the layout of the platform: one after another (Reddit), a grid with "+N" (a feed), an album (a chat), the first with a
 * count (Instagram). A post that is one video shows it in the frame the platform gives it (`video`); every video plays where it is shown.
 */
export function Pictures({ rendered, kind, thumbs, live, video, swipe }: PicturesProps) {
  const all = rendered.attachments
  const { shown, more } = visiblePictures(kind, all.length)
  if (shown === 0) return null
  if (swipe && all.length > 1) return <SwipedPictures all={all} kind={kind} thumbs={thumbs} swipe={swipe} />
  const only = onlyVideoOf(rendered)
  if (video && only?.mediaId) {
    return (
      <div className={`pv-pictures pv-pictures-${kind} pv-pictures-video n1`} data-testid="preview-pictures">
        <SketchVideoFrame video={video} mediaId={only.mediaId} mime={only.mime} name={only.name} poster={thumbs[only.mediaId]} />
      </div>
    )
  }
  return <PicturesTogether all={all} shown={shown} more={more} kind={kind} thumbs={thumbs} live={live} />
}

interface TogetherProps extends Pick<PicturesProps, 'kind' | 'thumbs' | 'live'> {
  all: readonly Attached[]
  /** How many of them the layout shows, and how many it only counts. */
  shown: number
  more: number
}

/** The files laid out together: the last one shown says how many more there are, and Instagram counts them all on the first. */
function PicturesTogether({ all, shown, more, kind, thumbs, live }: TogetherProps) {
  const items = all.slice(0, shown)
  const viewable = viewablesOf(all, thumbs)
  const instagram = kind === 'instagram'
  return (
    <div className={`pv-pictures pv-pictures-${kind} n${Math.min(shown, 4)}`} data-testid="preview-pictures">
      {items.map((a, index) => (
        <div key={a.mediaId ?? a.path} className="pv-picture">
          <Attachment attached={a} thumbs={thumbs} viewable={viewable} live={index === 0 ? live : undefined} />
          {more > 0 && index === items.length - 1 && !instagram && <span className="pv-more">+{more}</span>}
        </div>
      ))}
      {instagram && all.length > 1 && <span className="pv-count">1 / {all.length}</span>}
    </div>
  )
}

/** One file of the post: a video plays where it is, a picture opens large, and a file that cannot be shown is named. `live`: what is drawn for a picture that is not saved yet. */
function Attachment({ attached, thumbs, viewable, live }: { attached: Attached; thumbs: Thumbs; viewable: Viewable[]; live?: LivePicture }) {
  const { mediaId, mime, name } = attached
  if (isVideoMime(mime)) return mediaId ? <PlayableVideo mediaId={mediaId} mime={mime} name={name} poster={thumbs[mediaId]} /> : <VideoTile poster={undefined} name={name} />
  if (mediaId && thumbs[mediaId]) return libraryPicture(mediaId, name, thumbs, viewable)
  if (live && !mediaId) return drawnOnScreen(live)
  return <span className="muted small">{name}</span>
}

/** A picture of the library, opening large among the others of the post. */
const libraryPicture = (mediaId: string, name: string, thumbs: Thumbs, viewable: Viewable[]) => (
  <ViewableImage src={thumbs[mediaId]} alt={name} picture={viewable.find((v) => v.key === mediaId) ?? viewable[0]} group={viewable} index={Math.max(0, viewable.findIndex((v) => v.key === mediaId))} />
)

/** A picture that is not saved yet, as it is on the screen. */
const drawnOnScreen = (live: LivePicture) => <ViewableImage src={live.url} alt={live.alt} picture={drawnPicture(live.url, CARD_PICTURE_NAME, live.alt)} data-testid="preview-live-picture" />

/**
 * The pictures of a carousel, one at a time, as a reader swipes through them: the slide, the two buttons that go to the one before and the one
 * after, and its place ("2 / 4"). A platform that lays the pictures out together says so under the sketch; here every slide can be looked at whole.
 */
function SwipedPictures({ all, kind, thumbs, swipe }: { all: RenderedPost['attachments']; kind: PreviewKind; thumbs: Thumbs; swipe: Swipe }) {
  const at = Math.max(0, Math.min(all.length - 1, swipe.at))
  return (
    <div className={`pv-pictures pv-pictures-${kind} pv-swipe n1`} data-testid="preview-pictures" data-swipe="yes" data-slide={at + 1}>
      <div className="pv-picture">
        <Slide slide={all[at]} drawn={swipe.live?.[at]} thumbs={thumbs} viewable={viewablesOf(all, thumbs)} />
      </div>
      <button type="button" className="pv-swipe-btn prev" onClick={() => swipe.onAt(at - 1)} disabled={at === 0} aria-label="Previous slide" title="Previous slide" data-testid="preview-slide-prev">
        ‹
      </button>
      <button type="button" className="pv-swipe-btn next" onClick={() => swipe.onAt(at + 1)} disabled={at === all.length - 1} aria-label="Next slide" title="Next slide" data-testid="preview-slide-next">
        ›
      </button>
      <span className="pv-count" data-testid="preview-slide-count">
        {at + 1} / {all.length}
      </span>
    </div>
  )
}

/** The slide shown: as the form draws it, while it is not saved; else the library's picture; else its words. */
function Slide({ slide, drawn, thumbs, viewable }: { slide: Attached; drawn: LivePicture | undefined; thumbs: Thumbs; viewable: Viewable[] }) {
  if (drawn?.url) return drawnOnScreen(drawn)
  if (slide.mediaId && thumbs[slide.mediaId]) return libraryPicture(slide.mediaId, slide.name, thumbs, viewable)
  return <span className="muted small">{drawn?.alt ?? slide.name}</span>
}
