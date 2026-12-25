// How a post written in the post editor (DEC-030) looks on each platform. One pure module serves the preview on the screen, the request the
// application sends and the check before approval, so what the owner saw is what is sent.
//
// A post is written in a small Markdown subset: emphasis, headings, lists, quotes, code, links and pictures placed in the text as
// `![alt](media:<id>)`. Platforms have no typefaces; Reddit shows Markdown, the others show plain text. A draft that is not `markdown` (every
// older draft, every reply, every text the AI wrote) is sent exactly as it is written.

import { pictureIdsIn, withoutInlinePictures } from './inline-pictures'
import { instagramMediaNotes, type InstagramPostForm, type InstagramUserTag } from './instagram-media'
import { carouselRule, formOf, kindsOf, PLATFORM_FORMS, platformLabel, type PlatformForm } from './platform-forms'
import { deadAddressNote, placeLink, type PlacedLink } from './post-link'
import { marksIn, toPlainText } from './post-plain-text'
import type { PostType } from './quick-post'
import type { Attachment, PostMarkup, VideoAs, VideoCover } from './types'
import { reelProblem, videoAsNote } from './video-as'

export { pictureIdsIn, removePictures, withoutInlinePictures } from './inline-pictures'
export { carouselRule, formOf, kindsOf, PLATFORM_FORMS, platformLabel, type PlatformForm } from './platform-forms'
export { parseBlocks, type Block } from './post-blocks'
export { parseInline, type Inline } from './post-inline'
export { BIO_LINE, deadAddressNote, LINK_PLACEMENT_VERSION, linkPlacementOf, linkRuleOf, siteLinkFor, TAGGED_IN_TEXT_VERSION, taggedLink } from './post-link'
export { inlineToPlain, marksIn, raisedWords, toPlainText, type MarksUsed } from './post-plain-text'
export { noConnectorProblem, sendPriceNote, sendProblems, type SendWays } from './post-send'

/**
 * The version of what a markdown post becomes on a platform. It is part of the approval hash of a markdown post: change a rule of the
 * renderer or a limit of a platform in a way that changes what is sent, and raise this number, so that every approval given under the old
 * rule stops matching and the owner approves what the new rule sends. (A draft that is not markdown is never rendered by these rules, except for where its link goes, which `linkPlacementOf` binds apart.)
 * Version 2: strikethrough, superscript, spoilers and tables are marks of the post (before, they were sent as the characters they are written with).
 */
export const RENDER_VERSION = 2

/** One measure of length for the limits, the counter on the screen and the approval: characters, so an emoji is one. */
export const characterCount = (text: string): number => [...text].length

export interface PostContent {
  title: string | null
  text: string
  link: string | null
  attachments: Attachment[]
  markup: PostMarkup
  /** `quick`: one picture and a caption, sent as it is written (DEC-046). Left out, the post is an article (an older draft is one). */
  postType?: PostType
  /** `reel`: the owner chose that the one video goes out as a Reel; the preview says so. */
  videoAs?: VideoAs | null
  /** The cover the owner chose for the post's one video: the preview shows it before the video plays, and says where it cannot be set. */
  videoCover?: VideoCover | null
  /** `story`: publish a single picture or video as a 24-hour Instagram Story; the preview says so. */
  postForm?: InstagramPostForm | null
  /** Custom picture alt text for an Instagram API post; the preview notes it. */
  altText?: string | null
  /** People tagged on an Instagram API picture post; the preview notes them. */
  userTags?: readonly InstagramUserTag[]
}

/**
 * Whether the application judges what a platform takes of this post (its limits, its pictures, the way it is carried) before it is approved:
 * a post written in the post editor, and a quick post, whose caption is plain words (`markup` legacy) but whose picture must fit the platform.
 * An older draft is judged by its connector, as before (DEC-030). One answer for the approval, the gate, the group view and the preview.
 */
export const judgedForFit = (content: Pick<PostContent, 'markup' | 'postType'>): boolean => content.markup === 'markdown' || content.postType === 'quick'

export interface RenderedPost {
  title: string | null
  text: string
  link: string | null
  /**
   * The link as the post shows it: the draft's link where it stands in the text (DEC-036), null where the platform leaves it out.
   */
  shownLink: string | null
  attachments: Attachment[]
  format: 'markdown' | 'plain'
  /** Things the owner should know about how the platform will show this post; they do not stop it. */
  notes: string[]
  /** Reasons the platform cannot take this post as it is; an approval is refused while there are any. */
  problems: string[]
}

export interface RenderOptions {
  /** `keep`: pictures stay in the Markdown text (the AI browser places them in the platform's own editor). Default `drop`: pictures go beside the text. */
  pictures?: 'drop' | 'keep'
}

/**
 * The post as `platform` receives it. A draft that is not `markdown` is returned as written, but for where its link goes (DEC-036): nothing else
 * is changed, so nothing that was approved before the post editor can differ. For a `markdown` draft: Reddit gets the Markdown (pictures beside it), every other
 * platform gets plain text, and a title the platform has no place for is left out and said so.
 */
export function renderForPlatform(content: PostContent, platform: string, options: RenderOptions = {}): RenderedPost {
  const target: Target = { platform, form: formOf(platform), label: platformLabel(platform) }
  return content.markup === 'markdown' ? renderMarkdown(content, target, options) : renderAsWritten(content, target)
}

/** The platform a post is made for: its form, and its name for a sentence. */
interface Target {
  platform: string
  form: PlatformForm
  label: string
}

const said = (notes: (string | null | undefined)[]): string[] => notes.filter((note): note is string => Boolean(note))

/** The link of the post where the platform puts it; an Instagram Story carries none. */
function linkIn(text: string, content: PostContent, { platform, form, label }: Target): PlacedLink {
  if (platform === 'instagram' && content.postForm === 'story') return { text, link: null, shown: null, note: null }
  return placeLink(form, label, text, content.link)
}

/** What is said of the post's words and video whatever the way it is written: `words` before the link is placed, `text` after. */
function commonNotes(content: PostContent, { platform, label }: Target, words: string, linked: PlacedLink): (string | null)[] {
  return [
    linked.note,
    deadAddressNote(platform, words),
    platform === 'facebook' && reelProblem(content.attachments) === null ? videoAsNote(content.videoAs, label) : null,
    ...(platform === 'instagram' ? instagramMediaNotes(content, linked.text) : [])
  ]
}

/**
 * A draft that is not markdown: written as it is, except where a known platform has no field for the link (it is the last line of the text, or left out)
 * or no field for a title (the title is left out, as on Threads/Instagram/Facebook/X/LinkedIn/Telegram): nothing could carry it otherwise.
 */
function renderAsWritten(content: PostContent, target: Target): RenderedPost {
  const { platform, form, label } = target
  const placed = linkIn(content.text, content, target)
  const knownPlatform = Object.prototype.hasOwnProperty.call(PLATFORM_FORMS, platform.toLowerCase())
  const droppedTitle = Boolean(content.title && knownPlatform && !form.hasTitle)
  const title = droppedTitle ? null : content.title
  // A quick post is judged whole, by the rules of the platform, on the caption as it is written (plus the link where it is placed in the text).
  const problems = content.postType === 'quick' ? formProblems(form, label, { title, text: placed.text, link: placed.link, ...kindsOf(content.attachments) }) : lengthAddedByLink(content.text, placed.text, target)
  return {
    title,
    text: placed.text,
    link: placed.link,
    shownLink: placed.shown,
    attachments: content.attachments,
    format: 'plain',
    notes: said([...commonNotes(content, target, content.text, placed), slidesNote(content, platform), droppedTitle ? `${label} has no title: the title is left out.` : null]),
    problems
  }
}

/**
 * Nothing else of an older draft is judged here; but a link added to the text can take it over the limit, and that is said (it did not count before).
 * Only what the link caused: a draft that was over the limit without it was never judged here, and is not now.
 */
function lengthAddedByLink(written: string, sent: string, { form, label }: Target): string[] {
  const limit = form.textLimit
  if (sent === written || limit === null || characterCount(written) > limit || characterCount(sent) <= limit) return []
  return [`The text is ${characterCount(sent)} characters; ${label} allows ${limit}.`]
}

/** A quick post with several pictures is a carousel: what the platform makes of the slides is said, since not every one swipes them. */
function slidesNote(content: PostContent, platform: string): string | null {
  const { pictures, videos } = kindsOf(content.attachments)
  if (content.postType !== 'quick' || videos > 0 || pictures <= 1) return null
  const rule = carouselRule(platform, pictures)
  return rule.fits ? rule.line : null
}

function renderMarkdown(content: PostContent, target: Target, options: RenderOptions): RenderedPost {
  const { form, label } = target
  const keepPictures = options.pictures === 'keep'
  const markdown = (): string => (keepPictures ? content.text.trim() : withoutInlinePictures(content.text))
  const words = form.format === 'markdown' ? markdown() : toPlainText(content.text)
  const linked = linkIn(words, content, target)
  const { text, link } = linked
  const droppedTitle = Boolean(content.title) && !form.hasTitle
  const title = droppedTitle ? null : content.title
  return {
    title,
    text,
    link,
    shownLink: linked.shown,
    attachments: content.attachments,
    format: form.format,
    notes: said([
      ...commonNotes(content, target, words, linked),
      ...(form.format === 'plain' ? lostMarksNotes(content.text, label) : []),
      keepPictures ? null : besideTextNote(content, label),
      droppedTitle ? `${label} has no title: the title is left out.` : null
    ]),
    problems: formProblems(form, label, { title, text, link, ...kindsOf(content.attachments) })
  }
}

/** What becomes of the marks of a text on a platform that shows plain words. */
function lostMarksNotes(source: string, label: string): (string | null)[] {
  // A picture or a video in the text is written as ![alt](media:ID), which is not formatting: only the marks of the words count here.
  const formatted = /[*_#>`~]|\]\(|^[ \t]*[-+][ \t]/m.test(withoutInlinePictures(source))
  const used = marksIn(source)
  return [
    formatted ? `${label} shows no formatting: the marks are removed and the words stay.` : null,
    used.spoiler ? `${label} has no spoilers: the hidden words show as they are.` : null,
    used.table ? `${label} has no tables: the rows are shown as lines, the cells apart by a bar.` : null,
    used.strike ? `${label} cannot cross words out: they show as they are.` : null
  ]
}

/** Where the pictures or the video placed in the text are shown when the platform takes them beside it. */
function besideTextNote(content: PostContent, label: string): string | null {
  if (pictureIdsIn(content.text).length === 0) return null
  return kindsOf(content.attachments).videos > 0 ? `${label} takes the video beside the text, not inside it: it is shown after the text.` : `${label} takes the pictures beside the text, not inside it: they are shown after the text, in order.`
}

/** A post as a platform's form is filled with it. */
interface FilledForm {
  title: string | null
  text: string
  link: string | null
  pictures: number
  videos: number
}

/**
 * What a platform's form refuses about a post whatever the way it is written: the pictures it takes, needs or refuses, the limits of its title and
 * text (`text` is what is typed, the link included where it is placed in the text), a post with nothing in it. One list for a post written in
 * the post editor and for a quick post, so the two cannot be judged by different rules.
 */
function formProblems(form: PlatformForm, label: string, post: FilledForm): string[] {
  const problems = [...pictureProblems(form, label, post), ...videoProblems(form, label, post)]
  if (post.title && form.titleLimit !== null && characterCount(post.title) > form.titleLimit) problems.push(`The title is ${characterCount(post.title)} characters; ${label} allows ${form.titleLimit}.`)
  if (form.textLimit !== null && characterCount(post.text) > form.textLimit) problems.push(`The text is ${characterCount(post.text)} characters; ${label} allows ${form.textLimit}.`)
  if (isEmpty(post)) problems.push(form.videos !== 'none' ? 'There is nothing to post: no words, no picture and no video.' : 'There is nothing to post: no words and no picture.')
  return problems
}

const isEmpty = (post: FilledForm): boolean => post.text === '' && post.pictures === 0 && post.videos === 0 && !post.title && !post.link

function pictureProblems(form: PlatformForm, label: string, { pictures, videos }: FilledForm): string[] {
  const problems: string[] = []
  if (form.pictures === 'none' && pictures > 0) problems.push(`${label} takes no pictures with a post.`)
  // A post that lacks its picture may have a video in its place wherever the platform takes one, a quick post as well (one picture or one video).
  if (form.pictures === 'required' && pictures === 0 && videos === 0) problems.push(`${label} needs a picture${form.videos !== 'none' ? ' or a video' : ''}: add one.`)
  if (pictures > form.maxPictures && form.maxPictures > 0) problems.push(`${label} takes at most ${form.maxPictures} picture${form.maxPictures === 1 ? '' : 's'}; this post has ${pictures}.`)
  return problems
}

function videoProblems(form: PlatformForm, label: string, { pictures, videos }: FilledForm): string[] {
  if (videos === 0) return form.videos === 'required' ? [`${label} needs a video: add one.`] : []
  if (form.videos === 'none') return [`${label} takes no videos with a post.`]
  const problems: string[] = []
  if (videos > form.maxVideos) problems.push(`${label} takes ${form.maxVideos === 1 ? 'one video' : `at most ${form.maxVideos} videos`} with a post; this post has ${videos}.`)
  if (pictures > 0) problems.push(`${label} takes a video or pictures with a post, not both: take one kind out.`)
  return problems
}
