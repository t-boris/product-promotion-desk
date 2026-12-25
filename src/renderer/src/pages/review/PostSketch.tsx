import type { ReactNode } from 'react'
import { parseBlocks, type RenderedPost } from '../../../../shared/post-format'
import { fold, initialOf, whereLine, type PreviewKind } from '../../../../shared/post-preview'
import { markedBlocks } from './PostMarks'
import { Pictures, type PicturesProps } from './SketchPictures'

/** Who the post is from and where it goes, as the sketch names them. */
export interface PostAuthor {
  /** The account's name ("selena"). */
  name: string
  /** The channel's address ("r/astrology"); only Reddit shows it. */
  target: string
}

/** A post and what its sketch needs beside it. */
export interface SketchProps extends PicturesProps {
  author: PostAuthor
  /** The words are shown with their marks (Reddit); every other platform shows them plain. */
  markdown: boolean
  flair?: string | null
  topic?: string | null
}

function Author({ author, kind }: { author: PostAuthor; kind: PreviewKind }) {
  return (
    <div className="pv-author">
      <Avatar name={author.name} />
      <span className="pv-author-text">
        <span className="pv-author-name">{kind === 'reddit' ? whereLine(kind, author.target, author.name) : author.name}</span>
      </span>
    </div>
  )
}

function Avatar({ name }: { name: string }) {
  return (
    <span className="pv-avatar" aria-hidden="true">
      {initialOf(name)}
    </span>
  )
}

function Words({ rendered, markdown = false }: { rendered: RenderedPost; markdown?: boolean }) {
  if (markdown) {
    return (
      <div className="pv-words marked" data-no-i18n>
        {markedBlocks(parseBlocks(rendered.text))}
      </div>
    )
  }
  if (rendered.text === '') return null
  return (
    <div className="pv-words pv-plain" data-no-i18n>
      {rendered.text}
    </div>
  )
}

function LinkLine({ link }: { link: string | null }) {
  return link ? <div className="pv-link small" data-no-i18n>{link}</div> : null
}

function RedditSketch(props: SketchProps) {
  const { rendered, flair } = props
  return (
    <>
      <Author author={props.author} kind={props.kind} />
      {rendered.title && <div className="pv-title" data-no-i18n>{rendered.title}</div>}
      {flair && (
        <div className="pv-flair" data-testid="preview-flair" data-no-i18n>
          {flair}
        </div>
      )}
      <Words rendered={rendered} markdown={props.markdown} />
      <Pictures {...picturesOf(props)} />
      <LinkLine link={rendered.link} />
    </>
  )
}

function InstagramSketch(props: SketchProps) {
  const { rendered, author, kind } = props
  const { shown, hidden } = fold(rendered.text, kind)
  return (
    <>
      <Author author={author} kind={kind} />
      {rendered.attachments.length > 0 ? <Pictures {...picturesOf(props)} /> : <div className="pv-pictures pv-pictures-instagram pv-needed">Instagram needs a picture or a video: add one.</div>}
      <div className="pv-caption" data-no-i18n>
        <strong>{author.name || 'account'}</strong> {shown}
        {hidden !== '' && <span className="muted"> … more</span>}
      </div>
      <LinkLine link={rendered.link} />
    </>
  )
}

function FeedSketch(props: SketchProps) {
  return (
    <>
      <Author author={props.author} kind={props.kind} />
      <Words rendered={props.rendered} />
      <LinkLine link={props.rendered.link} />
      <Pictures {...picturesOf(props)} />
    </>
  )
}

function ShortSketch(props: SketchProps) {
  const { rendered, author, topic } = props
  return (
    <div className="pv-short">
      <Avatar name={author.name} />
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
        <Words rendered={rendered} />
        <LinkLine link={rendered.link} />
        <Pictures {...picturesOf(props)} />
      </div>
    </div>
  )
}

function ChatSketch(props: SketchProps) {
  return (
    <div className="pv-bubble">
      <Pictures {...picturesOf(props)} />
      <Words rendered={props.rendered} />
      <LinkLine link={props.rendered.link} />
    </div>
  )
}

function PlainSketch(props: SketchProps) {
  return (
    <>
      <Words rendered={props.rendered} />
      <LinkLine link={props.rendered.link} />
      <Pictures {...picturesOf(props)} />
    </>
  )
}

const picturesOf = ({ rendered, kind, thumbs, live, video, swipe }: SketchProps): PicturesProps => ({ rendered, kind, thumbs, live, video, swipe })

const SKETCHES: Record<PreviewKind, (props: SketchProps) => ReactNode> = {
  reddit: RedditSketch,
  instagram: InstagramSketch,
  feed: FeedSketch,
  short: ShortSketch,
  chat: ChatSketch,
  plain: PlainSketch
}

/** The post in the layout of its platform. */
export function Sketch(props: SketchProps) {
  const Layout = SKETCHES[props.kind]
  return <Layout {...props} />
}
