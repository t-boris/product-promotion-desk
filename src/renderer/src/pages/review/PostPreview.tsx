import { coverTakenOn, videoCoverNote } from '../../../../shared/video-cover'
import { useEffect, useState, type ReactNode } from 'react'
import { judgedForFit, parseBlocks, platformLabel, renderForPlatform, sendPriceNote, sendProblems, type Block, type Inline, type PostContent, type RenderedPost, type SendWays } from '../../../../shared/post-format'
import { hasTopicField } from '../../../../shared/topic-tag'
import { PREVIEW_PLATFORMS, counterFor, fold, initialOf, previewKind, sketchNote, sketchNoteLook, visiblePictures, whereLine, type PreviewKind } from '../../../../shared/post-preview'
import type { CardShape } from '../../../../shared/quick-post'
import { isVideoMime, type MediaItem } from '../../../../shared/types'
import { videoFrame, videoFrameNote, videoShapeOf, type VideoFrame } from '../../../../shared/video-shape'
import { useQuery } from '../../hooks'
import { PlayableVideo } from '../../pictures/PlayableVideo'
import { frameBox } from '../../pictures/video-frame'
import { ViewableImage } from '../../pictures/ViewableImage'
import { CARD_PICTURE_NAME, drawnPicture, mediaPicture } from '../../pictures/picture-viewer'
import { VideoTile } from '../../pictures/VideoTile'
import { CopyButton } from '../channels/CopyButton'
import { previewPlatformOf, type PreviewVoice } from './quick/preview-model'
import { useThumbs } from './useMedia'

/** The marks of a text as React elements: no HTML is ever built from the text, and a link is shown, never followed. */
function inline(nodes: Inline[], soft: 'space' | 'line', prefix: string): ReactNode[] {
  return nodes.map((node, index): ReactNode => {
    const key = `${prefix}${index}`
    switch (node.t) {
      case 'text':
        return node.v
      case 'strong':
        return <strong key={key}>{inline(node.c, soft, `${key}.`)}</strong>
      case 'em':
        return <em key={key}>{inline(node.c, soft, `${key}.`)}</em>
      case 'strike':
        return <del key={key}>{inline(node.c, soft, `${key}.`)}</del>
      case 'sup':
        return <sup key={key}>{inline(node.c, soft, `${key}.`)}</sup>
      case 'spoiler':
        return (
          <Spoiler key={key}>{inline(node.c, soft, `${key}.`)}</Spoiler>
        )
      case 'code':
        return <code key={key}>{node.v}</code>
      case 'link':
        return (
          <span key={key} className="post-preview-link" title={node.href}>
            {inline(node.c, soft, `${key}.`)}
          </span>
        )
      case 'image':
        return null
      case 'br':
        return node.hard || soft === 'line' ? <br key={key} /> : ' '
    }
  })
}

/** Words that stay hidden until they are pressed, as Reddit shows a spoiler (the sketch hides them the same way). */
function Spoiler({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false)
  return (
    <span className={`post-preview-spoiler${shown ? ' shown' : ''}`} role="button" tabIndex={0} aria-pressed={shown} title="Spoiler: press to show" onClick={() => setShown((v) => !v)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setShown((v) => !v)}>
      {children}
    </span>
  )
}

function blocks(list: Block[]): ReactNode[] {
  return list.map((block, index): ReactNode => {
    const key = `b${index}`
    switch (block.t) {
      case 'p':
        return <p key={key}>{inline(block.c, 'space', `${key}.`)}</p>
      case 'h': {
        const Tag = `h${Math.min(6, block.level + 1)}` as 'h2'
        return <Tag key={key}>{inline(block.c, 'space', `${key}.`)}</Tag>
      }
      case 'ul':
        return (
          <ul key={key}>
            {block.items.map((item, i) => (
              <li key={i} style={block.depths[i] > 0 ? { marginLeft: `${block.depths[i] * 1.25}em` } : undefined}>
                {inline(item, 'space', `${key}.${i}.`)}
              </li>
            ))}
          </ul>
        )
      case 'ol':
        return (
          <ol key={key} start={block.start}>
            {block.items.map((item, i) => (
              <li key={i} style={block.depths[i] > 0 ? { marginLeft: `${block.depths[i] * 1.25}em` } : undefined}>
                {inline(item, 'space', `${key}.${i}.`)}
              </li>
            ))}
          </ol>
        )
      case 'quote':
        return (
          <blockquote key={key}>
            {block.c.map((paragraph, i) => (
              <p key={i}>{inline(paragraph, 'space', `${key}.${i}.`)}</p>
            ))}
          </blockquote>
        )
      case 'pre':
        return <pre key={key}>{block.v}</pre>
      case 'table':
        return (
          <table key={key}>
            <thead>
              <tr>
                {block.head.map((cell, i) => (
                  <th key={i} style={block.align[i] ? { textAlign: block.align[i] ?? undefined } : undefined}>
                    {inline(cell, 'space', `${key}.h${i}.`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, i) => (
                    <td key={i} style={block.align[i] ? { textAlign: block.align[i] ?? undefined } : undefined}>
                      {inline(cell, 'space', `${key}.${r}.${i}.`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )
      case 'hr':
        return <hr key={key} />
    }
  })
}

/** Who the post is from and where it goes, as the sketch names them. */
export interface PostAuthor {
  /** The account's name ("selena"). */
  name: string
  /** The channel's address ("r/astrology"); only Reddit shows it. */
  target: string
}

type Thumbs = Record<string, string>

/** A picture that is not saved yet and is drawn from what is on the screen (the card of a quick post): the first picture of the post that has no library id. */
export interface LivePicture {
  url: string
  alt: string
}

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
function useSketchVideo(rendered: RenderedPost, platform: string, reel: boolean): { video: SketchVideo | undefined; note: string | null } {
  const only = onlyVideoOf(rendered)
  const found = useQuery('media.item', { id: only?.mediaId ?? '' }, ['media'], { skip: !only?.mediaId })
  return sketchVideoOf(rendered, platform, reel, only?.mediaId && found.data?.id === only.mediaId ? found.data : null)
}

const onlyVideoOf = (rendered: RenderedPost) => (rendered.attachments.length === 1 && isVideoMime(rendered.attachments[0].mime) ? rendered.attachments[0] : null)

/** The frame and the note of a post's one video on `platform`, from its row of the library (`row`: null while it is not known). */
export function sketchVideoOf(rendered: RenderedPost, platform: string, reel: boolean, row: MediaItem | null): { video: SketchVideo | undefined; note: string | null } {
  if (!onlyVideoOf(rendered)) return { video: undefined, note: null }
  const shape = row ? videoShapeOf(row.width, row.height) : null
  return { video: { frame: videoFrame(platform, reel, shape), bytes: row?.bytes }, note: videoFrameNote(platform, reel, shape) }
}

/**
 * The pictures of the post in the layout of the platform: one after another (Reddit), a grid with "+N" (a feed), an album (a chat), the first with a
 * count (Instagram). A post that is one video shows it in the frame the platform gives it (`video`); every video plays where it is shown.
 */
function Pictures({ rendered, kind, thumbs, live, video, swipe }: { rendered: RenderedPost; kind: PreviewKind; thumbs: Thumbs; live?: LivePicture; video?: SketchVideo; swipe?: Swipe }) {
  const all = rendered.attachments
  const { shown, more } = visiblePictures(kind, all.length)
  if (shown === 0) return null
  if (swipe && all.length > 1) return <SwipedPictures all={all} kind={kind} thumbs={thumbs} swipe={swipe} />
  const only = all.length === 1 ? all[0] : null
  if (video && only?.mediaId && isVideoMime(only.mime)) {
    return (
      <div className={`pv-pictures pv-pictures-${kind} pv-pictures-video n1`} data-testid="preview-pictures">
        <SketchVideoFrame video={video} mediaId={only.mediaId} mime={only.mime} name={only.name} poster={thumbs[only.mediaId]} />
      </div>
    )
  }
  const items = all.slice(0, shown)
  // Every picture of the post that is in the library opens large, among the others of the post (also the ones the layout counts as "+N"); the card of a quick post is drawn on the screen.
  const viewable = all.flatMap((a) => (a.mediaId && !isVideoMime(a.mime) ? [mediaPicture({ id: a.mediaId, name: a.name }, thumbs[a.mediaId])] : []))
  return (
    <div className={`pv-pictures pv-pictures-${kind} n${Math.min(shown, 4)}`} data-testid="preview-pictures">
      {items.map((a, index) => (
        <div key={a.mediaId ?? a.path} className="pv-picture">
          {isVideoMime(a.mime) ? (
            a.mediaId ? <PlayableVideo mediaId={a.mediaId} mime={a.mime} name={a.name} poster={thumbs[a.mediaId]} /> : <VideoTile poster={undefined} name={a.name} />
          ) : a.mediaId && thumbs[a.mediaId] ? (
            <ViewableImage src={thumbs[a.mediaId]} alt={a.name} picture={viewable.find((v) => v.key === a.mediaId) ?? viewable[0]} group={viewable} index={Math.max(0, viewable.findIndex((v) => v.key === a.mediaId))} />
          ) : live && index === 0 && !a.mediaId ? (
            <ViewableImage src={live.url} alt={live.alt} picture={drawnPicture(live.url, CARD_PICTURE_NAME, live.alt)} data-testid="preview-live-picture" />
          ) : <span className="muted small">{a.name}</span>}
          {more > 0 && index === items.length - 1 && kind !== 'instagram' && <span className="pv-more">+{more}</span>}
        </div>
      ))}
      {kind === 'instagram' && all.length > 1 && <span className="pv-count">1 / {all.length}</span>}
    </div>
  )
}

/** The slide of a carousel the sketch is on, and the way to another; `live` is the slides drawn from the form, while they are not saved yet. */
interface Swipe {
  at: number
  onAt: (index: number) => void
  live?: readonly LivePicture[]
}

/**
 * The pictures of a carousel, one at a time, as a reader swipes through them: the slide, the two buttons that go to the one before and the one
 * after, and its place ("2 / 4"). A platform that lays the pictures out together says so under the sketch; here every slide can be looked at whole.
 */
function SwipedPictures({ all, kind, thumbs, swipe }: { all: RenderedPost['attachments']; kind: PreviewKind; thumbs: Thumbs; swipe: Swipe }) {
  const at = Math.max(0, Math.min(all.length - 1, swipe.at))
  const one = all[at]
  const drawn = swipe.live?.[at]
  const viewable = all.flatMap((a) => (a.mediaId && !isVideoMime(a.mime) ? [mediaPicture({ id: a.mediaId, name: a.name }, thumbs[a.mediaId])] : []))
  return (
    <div className={`pv-pictures pv-pictures-${kind} pv-swipe n1`} data-testid="preview-pictures" data-swipe="yes" data-slide={at + 1}>
      <div className="pv-picture">
        {drawn?.url ? (
          <ViewableImage src={drawn.url} alt={drawn.alt} picture={drawnPicture(drawn.url, CARD_PICTURE_NAME, drawn.alt)} data-testid="preview-live-picture" />
        ) : one.mediaId && thumbs[one.mediaId] ? (
          <ViewableImage src={thumbs[one.mediaId]} alt={one.name} picture={viewable.find((v) => v.key === one.mediaId) ?? viewable[0]} group={viewable} index={Math.max(0, viewable.findIndex((v) => v.key === one.mediaId))} />
        ) : (
          <span className="muted small">{drawn?.alt ?? one.name}</span>
        )}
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

function Author({ author, kind, line }: { author: PostAuthor; kind: PreviewKind; line?: string }) {
  return (
    <div className="pv-author">
      <span className="pv-avatar" aria-hidden="true">
        {initialOf(author.name)}
      </span>
      <span className="pv-author-text">
        <span className="pv-author-name">{kind === 'reddit' ? whereLine(kind, author.target, author.name) : author.name}</span>
        {line && <span className="pv-author-line muted small">{line}</span>}
      </span>
    </div>
  )
}

function Words({ rendered, markdown }: { rendered: RenderedPost; markdown: boolean }) {
  return markdown ? (
    <div className="pv-words marked" data-no-i18n>
      {blocks(parseBlocks(rendered.text))}
    </div>
  ) : rendered.text !== '' ? (
    <div className="pv-words pv-plain" data-no-i18n>
      {rendered.text}
    </div>
  ) : null
}

function Sketch({ rendered, kind, author, thumbs, markdown, live, flair, topic, video, swipe }: { rendered: RenderedPost; kind: PreviewKind; author: PostAuthor; thumbs: Thumbs; markdown: boolean; live?: LivePicture; flair?: string | null; topic?: string | null; video?: SketchVideo; swipe?: Swipe }) {
  const link = rendered.link ? <div className="pv-link small" data-no-i18n>{rendered.link}</div> : null
  const pictures = <Pictures rendered={rendered} kind={kind} thumbs={thumbs} live={live} video={video} swipe={swipe} />
  switch (kind) {
    case 'reddit':
      return (
        <>
          <Author author={author} kind={kind} />
          {rendered.title && <div className="pv-title" data-no-i18n>{rendered.title}</div>}
          {flair && (
            <div className="pv-flair" data-testid="preview-flair" data-no-i18n>
              {flair}
            </div>
          )}
          <Words rendered={rendered} markdown={markdown} />
          {pictures}
          {link}
        </>
      )
    case 'instagram': {
      const { shown, hidden } = fold(rendered.text, kind)
      return (
        <>
          <Author author={author} kind={kind} />
          {rendered.attachments.length > 0 ? pictures : <div className="pv-pictures pv-pictures-instagram pv-needed">Instagram needs a picture or a video: add one.</div>}
          <div className="pv-caption" data-no-i18n>
            <strong>{author.name || 'account'}</strong> {shown}
            {hidden !== '' && <span className="muted"> … more</span>}
          </div>
          {link}
        </>
      )
    }
    case 'feed':
      return (
        <>
          <Author author={author} kind={kind} />
          <Words rendered={rendered} markdown={false} />
          {link}
          {pictures}
        </>
      )
    case 'short':
      return (
        <div className="pv-short">
          <span className="pv-avatar" aria-hidden="true">
            {initialOf(author.name)}
          </span>
          <div className="pv-short-body">
            <span className="pv-author-name">
              {author.name || 'account'}
              {topic && (
                <span className="pv-topic" data-testid="preview-topic">
                  {' › '}
                  {topic}
                </span>
              )}
            </span>
            <Words rendered={rendered} markdown={false} />
            {link}
            {pictures}
          </div>
        </div>
      )
    case 'chat':
      return (
        <div className="pv-bubble">
          {pictures}
          <Words rendered={rendered} markdown={false} />
          {link}
        </div>
      )
    default:
      return (
        <>
          <Words rendered={rendered} markdown={false} />
          {link}
          {pictures}
        </>
      )
  }
}

/**
 * The post as a platform shows it (DEC-030), from the same function the application sends with: what is here is what goes out. Each platform
 * has its own sketch (Reddit a titled post, Instagram a picture over a caption, Facebook a feed post, Threads and X a short post, Telegram a
 * message), and the owner can look at the post as any of them: the platform of the channel is the start. Below the sketch, in words, what
 * the platform changes in the post and why it cannot be sent, if it cannot.
 */
/** The post as one text to paste into a site by hand: the title, the words and the link, each on its own paragraph. */
export const postAsText = (rendered: { title: string | null; text: string; link: string | null }): string =>
  [rendered.title, rendered.text, rendered.link].filter((part): part is string => typeof part === 'string' && part.trim() !== '').join('\n\n')

export function PostPreview({
  content,
  channelPlatform,
  author,
  ways,
  platforms,
  ticked,
  livePicture,
  liveSlides,
  slideAt,
  onSlideAt,
  pictureShape,
  flair = null,
  topic = null,
  voices
}: {
  content: PostContent
  channelPlatform: string
  author: PostAuthor
  /** How the post would go out, as the application judges it at the approval (`useSendWays`). Not known yet: nothing is said of the way. */
  ways?: SendWays
  /**
   * The platforms the owner can look at the post as, when they are only the channels it goes to (the quick-post composer): the pop-up offers these and
   * no other, and the sketch's note speaks of the platform shown, since each of them is a place the post is going.
   */
  platforms?: readonly string[]
  /** Of `platforms`, the ones the post goes to; the others are only a look (they are marked "not selected"). All of them when absent. */
  ticked?: readonly string[]
  /** The first picture of the post without a library id, drawn from what is on the screen (the card of a quick post that is not saved yet). */
  livePicture?: LivePicture
  /** The slides of a carousel that is not saved yet, drawn from what is on the screen, in order. */
  liveSlides?: readonly LivePicture[]
  /** The slide shown, when the screen that holds the preview follows it (the composer's editor is on the same slide); left out, the preview keeps its own. */
  slideAt?: number
  onSlideAt?: (index: number) => void
  /** The shape of the picture when it is known (the card's): the sketch gives the picture that shape instead of its own. */
  pictureShape?: CardShape
  /** The flair of the post: Reddit shows it under the title. Nothing for a platform that has none. */
  flair?: string | null
  /** The topic of the post: Threads shows it beside the account's name. Nothing for a platform that has no topic field. */
  topic?: string | null
  /**
   * For a post going to several channels: who it is from and the link it carries on each platform (`previewVoices`). The platform shown is named with its
   * own channel's account, and a post with no link of its own shows that channel's. Absent: `author` and the content's link everywhere.
   */
  voices?: Readonly<Record<string, PreviewVoice>>
}) {
  const [picked, setPicked] = useState(channelPlatform)
  // A different channel starts at its own platform again.
  useEffect(() => setPicked(channelPlatform), [channelPlatform])
  const platform = platforms ? (previewPlatformOf(picked, platforms) ?? channelPlatform) : picked
  const choices = platforms
    ? platforms.map((p) => ({ platform: p, label: `${platformLabel(p)}${ticked && !ticked.includes(p) ? ' (not selected)' : ''}` }))
    : PREVIEW_PLATFORMS.some((p) => p.platform === channelPlatform)
      ? PREVIEW_PLATFORMS
      : [...PREVIEW_PLATFORMS, { platform: channelPlatform, label: platformLabel(channelPlatform) }]
  const kind = previewKind(platform)
  // A quick post with several pictures is a carousel: the sketch shows one slide at a time, and the owner goes through them.
  const [ownSlide, setOwnSlide] = useState(0)
  const several = content.postType === 'quick' && content.attachments.length > 1 && content.attachments.every((a) => !isVideoMime(a.mime))
  const swipe: Swipe | undefined = several ? { at: slideAt ?? ownSlide, onAt: onSlideAt ?? setOwnSlide, live: liveSlides } : undefined
  const voice = voices?.[platform]
  const speaker = voice?.author ?? author
  const rendered = renderForPlatform(voice && content.link === null ? { ...content, link: voice.link } : content, platform)
  // An older draft is judged by its connector; the one thing said of it is that a link added to the end of the text took it over the limit (DEC-036). A quick post is judged whole, like a post written in the editor (its picture's own rules are shown by the composer).
  const problems = judgedForFit(content) ? (ways ? sendProblems(platform, rendered, ways) : []) : rendered.problems
  // What the send costs is the channel's own matter: a look at the post as another platform says nothing of money.
  const price = ways && platform === channelPlatform ? sendPriceNote(platform, rendered, ways) : null
  // The cover the owner chose stands for the video until it plays, wherever the post is one video; where the channel cannot be given it, that is said.
  const only = onlyVideoOf(rendered)
  const cover = only ? (content.videoCover ?? null) : null
  const coverId = cover?.picture.mediaId
  const ids = [...rendered.attachments.map((a) => a.mediaId), coverId].filter((id): id is string => id !== undefined)
  const loaded = useThumbs(ids, 320)
  const thumbs = only?.mediaId && coverId && loaded[coverId] ? { ...loaded, [only.mediaId]: loaded[coverId] } : loaded
  const coverNote = videoCoverNote(cover, coverTakenOn(platform, { story: content.postForm === 'story', own: platform === channelPlatform ? ways : null }), platformLabel(platform))
  const { video, note: frameNote } = useSketchVideo(rendered, platform, content.videoAs === 'reel')
  const notes = [...rendered.notes, frameNote, coverNote].filter((note): note is string => note !== null)
  const empty = !rendered.title && rendered.text.trim() === '' && rendered.attachments.length === 0 && !rendered.link
  const markdown = rendered.format === 'markdown' && content.markup === 'markdown'
  const counter = counterFor(platform, rendered.text)
  return (
    <section className="post-preview" aria-label={`The post as ${platformLabel(platform)} shows it`} data-testid="post-preview" data-platform={platform} data-shape={pictureShape}>
      <div className="post-preview-head">
        <label className="post-preview-pick">
          <span className="post-preview-title">Preview as</span>
          <select className="input" value={platform} onChange={(e) => setPicked(e.target.value)} data-testid="preview-platform">
            {choices.map((p) => (
              <option key={p.platform} value={p.platform}>
                {p.label}
                {!platforms && p.platform === channelPlatform ? ' (this channel)' : ''}
              </option>
            ))}
          </select>
        </label>
        {counter && (
          <span className={`post-preview-count small${counter.over ? ' over' : ' muted'}`} data-testid="preview-count">
            {counter.label}
          </span>
        )}
      </div>
      <div className={`pv pv-${kind}`} data-testid="preview-sketch" data-kind={kind}>
        {empty ? <div className="muted small">Nothing to show yet.</div> : <Sketch rendered={rendered} kind={kind} author={speaker} thumbs={thumbs} markdown={markdown} live={livePicture} flair={flair} topic={hasTopicField(platform) ? topic : null} video={video} swipe={swipe} />}
      </div>
      <div className="muted small">{platforms && ticked && !ticked.includes(platform) ? sketchNoteLook(platform) : sketchNote(platform, platforms ? platform : channelPlatform)}</div>
      {!empty && (
        <div className="post-preview-copy">
          <CopyButton text={postAsText(rendered)} label="Copy post" testId="copy-post" />
          <span className="muted small">The words as {platformLabel(platform)} receives them, to publish by hand.</span>
        </div>
      )}
      {notes.length > 0 && (
        <ul className="post-preview-notes muted small" data-testid="post-notes">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      {problems.length > 0 && (
        <ul className="post-preview-problems small" data-testid="post-problems">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      {price && (
        <p className="post-preview-notes muted small" data-testid="post-price">
          {price}
        </p>
      )}
    </section>
  )
}
