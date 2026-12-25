import { coverTakenOn, videoCoverNote } from '../../../../shared/video-cover'
import { useEffect, useState } from 'react'
import { judgedForFit, platformLabel, renderForPlatform, sendPriceNote, sendProblems, type PostContent, type RenderedPost, type SendWays } from '../../../../shared/post-format'
import { hasTopicField } from '../../../../shared/topic-tag'
import { PREVIEW_PLATFORMS, counterFor, previewKind, sketchNote, sketchNoteLook } from '../../../../shared/post-preview'
import type { CardShape } from '../../../../shared/quick-post'
import { isVideoMime } from '../../../../shared/types'
import { CopyButton } from '../channels/CopyButton'
import { Sketch, type PostAuthor } from './PostSketch'
import { previewPlatformOf, type PreviewVoice } from './quick/preview-model'
import type { LivePicture, Swipe, Thumbs } from './SketchPictures'
import { onlyVideoOf, useSketchVideo } from './SketchVideo'
import { useThumbs } from './useMedia'

export type { PostAuthor } from './PostSketch'
export type { LivePicture } from './SketchPictures'
export { SketchVideoFrame, sketchVideoOf, type SketchVideo } from './SketchVideo'

/** The post as one text to paste into a site by hand: the title, the words and the link, each on its own paragraph. */
export const postAsText = (rendered: { title: string | null; text: string; link: string | null }): string =>
  [rendered.title, rendered.text, rendered.link].filter((part): part is string => typeof part === 'string' && part.trim() !== '').join('\n\n')

export interface PostPreviewProps {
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
}

/** Whether the platform is one the post goes to, or only a look at it (`ticked` names the ones it goes to; all of them when absent). */
const onlyALook = (platform: string, ticked: readonly string[] | undefined): boolean => ticked !== undefined && !ticked.includes(platform)

/** The platforms the pop-up offers, by name: the channels the post goes to, or every platform there is a sketch of, with the channel's own among them. */
function choicesOf({ channelPlatform, platforms, ticked }: PostPreviewProps): { platform: string; label: string }[] {
  if (platforms) return platforms.map((p) => ({ platform: p, label: `${platformLabel(p)}${onlyALook(p, ticked) ? ' (not selected)' : ''}` }))
  if (PREVIEW_PLATFORMS.some((p) => p.platform === channelPlatform)) return PREVIEW_PLATFORMS
  return [...PREVIEW_PLATFORMS, { platform: channelPlatform, label: platformLabel(channelPlatform) }]
}

/** What the sketch is, in words: how the post goes out there, or that it is only a look. */
function lineUnder(platform: string, { channelPlatform, platforms, ticked }: PostPreviewProps): string {
  if (!platforms) return sketchNote(platform, channelPlatform)
  return onlyALook(platform, ticked) ? sketchNoteLook(platform) : sketchNote(platform, platform)
}

/** The post with the link of the channel it is shown for, when it has none of its own. */
const withLinkOf = (voice: PreviewVoice | undefined, content: PostContent): PostContent => (voice && content.link === null ? { ...content, link: voice.link } : content)

/** The platform the post is looked at as, and the way to choose another. */
function usePickedPlatform(channelPlatform: string, platforms: readonly string[] | undefined): [string, (platform: string) => void] {
  const [picked, setPicked] = useState(channelPlatform)
  // A different channel starts at its own platform again.
  useEffect(() => setPicked(channelPlatform), [channelPlatform])
  return [platforms ? (previewPlatformOf(picked, platforms) ?? channelPlatform) : picked, setPicked]
}

/** A quick post with several pictures is a carousel: the sketch shows one slide at a time, and the owner goes through them. */
function useSwipe({ content, slideAt, onSlideAt, liveSlides }: PostPreviewProps): Swipe | undefined {
  const [ownSlide, setOwnSlide] = useState(0)
  const several = content.postType === 'quick' && content.attachments.length > 1 && content.attachments.every((a) => !isVideoMime(a.mime))
  return several ? { at: slideAt ?? ownSlide, onAt: onSlideAt ?? setOwnSlide, live: liveSlides } : undefined
}

/** The small pictures of the post. The cover the owner chose stands for the video until it plays, wherever the post is one video. */
function useSketchThumbs(rendered: RenderedPost, content: PostContent): Thumbs {
  const videoId = onlyVideoOf(rendered)?.mediaId
  const coverId = onlyVideoOf(rendered) ? content.videoCover?.picture.mediaId : undefined
  const ids = [...rendered.attachments.map((a) => a.mediaId), coverId].filter((id): id is string => id !== undefined)
  const loaded = useThumbs(ids, 320)
  return videoId && coverId && loaded[coverId] ? { ...loaded, [videoId]: loaded[coverId] } : loaded
}

/** What is said of the cover the owner chose, where the channel cannot be given it. */
function coverNoteOf(rendered: RenderedPost, platform: string, { content, channelPlatform, ways }: PostPreviewProps): string | null {
  const cover = onlyVideoOf(rendered) ? (content.videoCover ?? null) : null
  return videoCoverNote(cover, coverTakenOn(platform, { story: content.postForm === 'story', own: platform === channelPlatform ? ways : null }), platformLabel(platform))
}

/** Why the post cannot be sent as it is, and what the send costs, as far as the way it goes out is known. */
function judgementOf(rendered: RenderedPost, platform: string, { content, channelPlatform, ways }: PostPreviewProps): { problems: string[]; price: string | null } {
  // What the send costs is the channel's own matter: a look at the post as another platform says nothing of money.
  const price = ways && platform === channelPlatform ? sendPriceNote(platform, rendered, ways) : null
  // An older draft is judged by its connector; the one thing said of it is that a link added to the end of the text took it over the limit (DEC-036). A quick post is judged whole, like a post written in the editor (its picture's own rules are shown by the composer).
  if (!judgedForFit(content)) return { problems: rendered.problems, price }
  return { problems: ways ? sendProblems(platform, rendered, ways) : [], price }
}

const isEmpty = (rendered: RenderedPost): boolean => !rendered.title && rendered.text.trim() === '' && rendered.attachments.length === 0 && !rendered.link

/**
 * The post as a platform shows it (DEC-030), from the same function the application sends with: what is here is what goes out. Each platform
 * has its own sketch (Reddit a titled post, Instagram a picture over a caption, Facebook a feed post, Threads and X a short post, Telegram a
 * message), and the owner can look at the post as any of them: the platform of the channel is the start. Below the sketch, in words, what
 * the platform changes in the post and why it cannot be sent, if it cannot.
 */
export function PostPreview(props: PostPreviewProps) {
  const { content, channelPlatform, platforms } = props
  const [platform, pickPlatform] = usePickedPlatform(channelPlatform, platforms)
  const swipe = useSwipe(props)
  const voice = props.voices?.[platform]
  const rendered = renderForPlatform(withLinkOf(voice, content), platform)
  const thumbs = useSketchThumbs(rendered, content)
  const { video, note: frameNote } = useSketchVideo(rendered, platform, content.videoAs === 'reel')
  const kind = previewKind(platform)
  const empty = isEmpty(rendered)
  return (
    <section className="post-preview" aria-label={`The post as ${platformLabel(platform)} shows it`} data-testid="post-preview" data-platform={platform} data-shape={props.pictureShape}>
      <PreviewHead platform={platform} onPick={pickPlatform} choices={choicesOf(props)} thisChannel={platforms ? null : channelPlatform} text={rendered.text} />
      <div className={`pv pv-${kind}`} data-testid="preview-sketch" data-kind={kind}>
        {empty ? (
          <div className="muted small">Nothing to show yet.</div>
        ) : (
          <Sketch
            rendered={rendered}
            kind={kind}
            author={voice?.author ?? props.author}
            thumbs={thumbs}
            markdown={rendered.format === 'markdown' && content.markup === 'markdown'}
            live={props.livePicture}
            flair={props.flair}
            topic={hasTopicField(platform) ? props.topic : null}
            video={video}
            swipe={swipe}
          />
        )}
      </div>
      <div className="muted small">{lineUnder(platform, props)}</div>
      {!empty && (
        <div className="post-preview-copy">
          <CopyButton text={postAsText(rendered)} label="Copy post" testId="copy-post" />
          <span className="muted small">The words as {platformLabel(platform)} receives them, to publish by hand.</span>
        </div>
      )}
      <PreviewNotes notes={[...rendered.notes, frameNote, coverNoteOf(rendered, platform, props)]} {...judgementOf(rendered, platform, props)} />
    </section>
  )
}

/** The platform the post is looked at as, to choose from, and how much of its limit the text takes. `thisChannel`: the platform marked as the channel's own, when the pop-up offers every platform. */
function PreviewHead({ platform, onPick, choices, thisChannel, text }: { platform: string; onPick: (platform: string) => void; choices: { platform: string; label: string }[]; thisChannel: string | null; text: string }) {
  const counter = counterFor(platform, text)
  return (
    <div className="post-preview-head">
      <label className="post-preview-pick">
        <span className="post-preview-title">Preview as</span>
        <select className="input" value={platform} onChange={(e) => onPick(e.target.value)} data-testid="preview-platform">
          {choices.map((p) => (
            <option key={p.platform} value={p.platform}>
              {p.label}
              {p.platform === thisChannel ? ' (this channel)' : ''}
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
  )
}

/** Below the sketch, in words: what the platform changes in the post, why it cannot be sent, and what the send costs. */
function PreviewNotes({ notes, problems, price }: { notes: (string | null)[]; problems: string[]; price: string | null }) {
  const said = notes.filter((note): note is string => note !== null)
  return (
    <>
      {said.length > 0 && (
        <ul className="post-preview-notes muted small" data-testid="post-notes">
          {said.map((note) => (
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
    </>
  )
}
