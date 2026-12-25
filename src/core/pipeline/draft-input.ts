// Validation and normalization of user-supplied draft content. What is stored here is exactly what the
// approval hash covers, so it is normalized once (surrounding whitespace trimmed) and never again.
//
// Pictures (DEC-030): every attachment of a draft is a picture of the product's library, a file in the data folder that never changes. A file
// given by its path (an API call, an older client) is added to the library first, so what is approved cannot be moved, edited or deleted behind
// the approval. A text written in the post editor (`markdown`) may place pictures in it, `![alt](media:<id>)`; each must be one the draft carries.

import { ApiError } from '../../shared/api'
import type { DraftInput } from '../../shared/api'
import { kindsOf, pictureIdsIn, platformLabel } from '../../shared/post-format'
import {
  altTextProblem,
  hasInstagramMediaOptions,
  instagramMediaFitProblems,
  normalizeAltText,
  parseInstagramUserTags,
  storyProblem
} from '../../shared/instagram-media'
import { CAROUSEL_MAX_SLIDES, CAROUSEL_MIN_SLIDES, parseQuickCard, QUICK_PLATFORMS, SLIDE_HEADLINE_MAX, SLIDE_TEXT_MAX, type PostType, type QuickCard } from '../../shared/quick-post'
import { cleanTopicTag, hasTopicField, topicTagProblem } from '../../shared/topic-tag'
import { reelProblem } from '../../shared/video-as'
import { COVER_MAX_AT_MS, COVER_PICTURE_MIMES, coverVideoOf, videoCoverProblem } from '../../shared/video-cover'
import type { Attachment, Id, InstagramPostForm, InstagramUserTag, VideoAs, VideoCover } from '../../shared/types'
import type { MediaService } from '../media/service'
import { ATTACHMENT_MAX_COUNT, validateAttachments } from './attachments'
import type { DraftContent } from './store'

export const MAX_TEXT_LENGTH = 40_000
export const MAX_TITLE_LENGTH = 300
/** A flair is a short label of the community's own list. */
export const MAX_FLAIR_LENGTH = 100

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

/** The ids of the pictures placed in a markdown text, in the order of their first appearance. */
export function inlineMediaIds(text: string): Id[] {
  return pictureIdsIn(text)
}

/** The pictures placed in the text come first, in the order they appear; the others keep the order they were given in. */
function orderAttachments(text: string, attachments: Attachment[]): Attachment[] {
  const placed = inlineMediaIds(text)
  const first = placed.map((id) => attachments.find((a) => a.mediaId === id)).filter((a): a is Attachment => a !== undefined)
  return [...first, ...attachments.filter((a) => !first.includes(a))]
}

export interface DraftInputContext {
  /** The product the draft is for: its library holds the draft's pictures. */
  productId: Id
  media: MediaService
}

type Words = Pick<DraftContent, 'title' | 'text' | 'link'>

function wordsOf(input: DraftInput): Words {
  const text = (input.text ?? '').trim()
  const title = (input.title ?? '').trim() || null
  const link = (input.link ?? '').trim() || null
  return { title, text, link }
}

function assertWordsFit({ title, text, link }: Words): void {
  if (text.length > MAX_TEXT_LENGTH) throw new ApiError('invalid_input', `The text is longer than ${MAX_TEXT_LENGTH} characters.`)
  if (title && title.length > MAX_TITLE_LENGTH) throw new ApiError('invalid_input', `The title is longer than ${MAX_TITLE_LENGTH} characters.`)
  if (link && !isHttpUrl(link)) throw new ApiError('invalid_input', 'The link must be a full http(s) address.')
}

function postTypeOf(input: DraftInput): PostType | undefined {
  if (input.postType !== undefined && input.postType !== 'article' && input.postType !== 'quick') throw new ApiError('invalid_input', 'The post type must be "article" or "quick".')
  return input.postType
}

/** The card of a quick post: left out (undefined) keeps the earlier draft's, null takes it off. */
function cardOf(input: DraftInput, postType: PostType | undefined): QuickCard | null | undefined {
  if (input.card === undefined || input.card === null) return input.card
  if (postType !== 'quick') throw new ApiError('invalid_input', 'Card parameters belong to a quick post.')
  const card = parseQuickCard(input.card)
  if (!card) throw new ApiError('invalid_input', input.card.slides ? `The carousel is not valid: it has ${CAROUSEL_MIN_SLIDES} to ${CAROUSEL_MAX_SLIDES} slides, each with a headline of at most ${SLIDE_HEADLINE_MAX} characters and a text of at most ${SLIDE_TEXT_MAX}.` : 'The card parameters are not valid (style, colour, shape and a headline of at most 140 characters).')
  return card
}

// The options of a post. Left out (undefined) keeps the earlier draft's; an empty one takes it off.

function flairOf(input: DraftInput): string | null | undefined {
  if (input.flair === undefined) return undefined
  const flair = (input.flair ?? '').trim().replace(/\s+/g, ' ') || null
  if (flair && flair.length > MAX_FLAIR_LENGTH) throw new ApiError('invalid_input', `The flair is longer than ${MAX_FLAIR_LENGTH} characters.`)
  return flair
}

function topicTagOf(input: DraftInput): string | null | undefined {
  if (input.topicTag === undefined) return undefined
  const topicTag = cleanTopicTag(input.topicTag ?? '') || null
  const wrong = topicTag ? topicTagProblem(topicTag) : null
  if (wrong) throw new ApiError('invalid_input', wrong)
  return topicTag
}

/** The form of the video: null is the usual video post. */
function videoAsOf(input: DraftInput): VideoAs | null | undefined {
  if (input.videoAs !== undefined && input.videoAs !== null && input.videoAs !== 'reel') {
    throw new ApiError('invalid_input', 'The video form must be "reel" or empty.')
  }
  return input.videoAs
}

// Instagram API publishing options (DEC-097): Stories, picture alt text, and people tags.

function postFormOf(input: DraftInput): InstagramPostForm | null | undefined {
  if (input.postForm !== undefined && input.postForm !== null && input.postForm !== 'story') {
    throw new ApiError('invalid_input', 'The Instagram post form must be "story" or empty.')
  }
  return input.postForm
}

function altTextOf(input: DraftInput): string | null | undefined {
  if (input.altText === undefined) return undefined
  const altText = normalizeAltText(input.altText)
  const wrong = altText ? altTextProblem(altText) : null
  if (wrong) throw new ApiError('invalid_input', wrong)
  return altText
}

function userTagsOf(input: DraftInput): InstagramUserTag[] | undefined {
  if (input.userTags === undefined) return undefined
  const parsed = parseInstagramUserTags(input.userTags)
  if (parsed.error) throw new ApiError('invalid_input', parsed.error)
  return parsed.tags
}

type GivenAttachment = NonNullable<DraftInput['attachments']>[number]

/** The picture of the library an attachment names; null when the attachment is a file given by its path. */
function namedPicture(attachment: GivenAttachment, ctx: DraftInputContext): ReturnType<MediaService['store']['get']> {
  if (!attachment.mediaId) return null
  const item = ctx.media.store.get(attachment.mediaId)
  if (!item || item.productId !== ctx.productId) throw new ApiError('invalid_attachment', `Attachment "${attachment.name || attachment.mediaId}": the picture is not in this product's library.`)
  return item
}

/** A file given by its path becomes a picture of the library, so nothing outside can change it behind the approval. */
function addGivenFile(attachment: GivenAttachment, ctx: DraftInputContext): ReturnType<MediaService['addFile']> {
  const name = attachment.name || attachment.path.split('/').pop() || 'picture'
  return ctx.media.addFile(attachment.path, { productId: ctx.productId, name, origin: 'picked', description: '' })
}

/** The attachments as pictures of the library, each once; a file given by its path is added to the library here. */
async function attachmentsOf(input: DraftInput, ctx: DraftInputContext): Promise<Attachment[]> {
  const given = input.attachments ?? []
  if (given.length > ATTACHMENT_MAX_COUNT) throw new ApiError('invalid_attachment', `At most ${ATTACHMENT_MAX_COUNT} attachments are allowed.`)

  const kept: Attachment[] = []
  for (const attachment of given) {
    const picture = namedPicture(attachment, ctx) ?? (await addGivenFile(attachment, ctx))
    if (attachment.mime && attachment.mime !== picture.mime) throw new ApiError('invalid_attachment', `Attachment "${attachment.name || picture.name}": declared type ${attachment.mime} does not match a ${picture.mime} file.`)
    if (kept.some((a) => a.mediaId === picture.id)) continue
    kept.push({ name: picture.name, path: picture.path, mime: picture.mime, sha256: picture.sha256, mediaId: picture.id })
  }
  // The file is read again here, so a picture that vanished or changed since it was added is refused now, not at the send.
  const checked = await validateAttachments(kept.map(({ mediaId: _id, ...rest }) => rest))
  return checked.map((a, i) => ({ ...a, mediaId: kept[i].mediaId }))
}

function assertNotEmpty({ title, text, link }: Words, attachments: Attachment[]): void {
  if (!text && !title && !link && attachments.length === 0) throw new ApiError('invalid_input', 'The draft is empty: write some text or add a picture or a video.')
}

function assertPlacedPicturesCarried(text: string, attachments: Attachment[]): void {
  for (const id of inlineMediaIds(text)) {
    if (!attachments.some((a) => a.mediaId === id)) throw new ApiError('invalid_input', 'A picture in the text is not one of the draft\'s pictures. Add it again from the library, or take it out of the text.')
  }
}

/** Only the fields that were given: one left out must stay out of the content, so that the earlier draft's is kept (`inheritPostType`). */
function givenOnly<T extends object>(fields: T): Partial<T> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Partial<T>
}

/** What the options ask of the attachments: a Reel is one video, the Instagram options go with what they are for. */
function assertOptionsFit(content: DraftContent): void {
  const notReel = content.videoAs ? reelProblem(content.attachments) : null
  if (notReel) throw new ApiError('invalid_input', `${notReel} Leave only the video on the post, or choose “Video post”.`)
  const igIssues = hasInstagramMediaOptions(content) ? instagramMediaFitProblems(content) : []
  if (igIssues.length > 0) throw new ApiError('invalid_input', igIssues[0] as string)
}

export async function normalizeDraftInput(input: DraftInput, ctx: DraftInputContext): Promise<DraftContent> {
  const words = wordsOf(input)
  const postType = postTypeOf(input)
  if (postType === 'quick' && words.title) throw new ApiError('invalid_input', 'A quick post has no title: the caption is the text.')
  const card = cardOf(input, postType)
  assertWordsFit(words)
  const flair = flairOf(input)
  const topicTag = topicTagOf(input)
  const videoAs = videoAsOf(input)
  const postForm = postFormOf(input)
  const altText = altTextOf(input)
  const userTags = userTagsOf(input)
  const carried = await attachmentsOf(input, ctx)
  assertNotEmpty(words, carried)

  // A quick post is a caption and one picture or one video, with no title and no marks of its own: the caption is sent as it is written (DEC-046).
  const inMarkdown = postType !== 'quick' && input.markup === 'markdown'
  if (inMarkdown) assertPlacedPicturesCarried(words.text, carried)
  const attachments = inMarkdown ? orderAttachments(words.text, carried) : carried
  const videoCover = await coverOf(input.videoCover, attachments, ctx)
  const content: DraftContent = {
    ...words,
    attachments,
    markup: inMarkdown ? 'markdown' : 'legacy',
    ...givenOnly({ postType, card, flair, topicTag, videoAs, videoCover, postForm, altText, userTags })
  }
  assertOptionsFit(content)
  if (postType === 'quick') assertQuickPost(content)
  return content
}

/**
 * What makes a draft a quick post (DEC-046; a video since the quick composer's DEC-050, 0.128.0): exactly one picture or one video (or, for a carousel, one picture for each slide of its card), no title, and no marks of its own; a card is a
 * picture, so a video post has none. Stated once, so the first save, an edit that keeps the type and a group's versions all hold to it.
 */
export function assertQuickPost(content: DraftContent): void {
  if (content.title) throw new ApiError('invalid_input', 'A quick post has no title: the caption is the text.')
  if (content.card && kindsOf(content.attachments).videos > 0) throw new ApiError('invalid_input', 'A card is a picture: a post with a video has no card.')
  // A carousel is the one quick post with several pictures: one for each slide of its card, in the slides' order, so what is approved is every slide.
  const slides = content.card?.slides
  if (slides) {
    if (content.attachments.length !== slides.length) throw new ApiError('invalid_input', `A carousel has one picture for each slide: it has ${slides.length} slides and ${content.attachments.length} pictures.`)
    return
  }
  if (content.attachments.length !== 1) throw new ApiError('invalid_input', 'A quick post is one picture or one video and a caption: it needs exactly one of them.')
}

/** What a draft that replaces another may keep of it. */
interface PreviousPost {
  postType: PostType
  card: QuickCard | null
  flair?: string | null
  topicTag?: string | null
  videoAs?: VideoAs | null
  videoCover?: VideoCover | null
  attachments?: Attachment[]
  postForm?: InstagramPostForm | null
  altText?: string | null
  userTags?: InstagramUserTag[]
}

/** The flair and the topic belong to the channel, not to the words: whoever rewrites the words (the AI's adaptation, an edit of the master) does not say them, and they stay. */
function keepChannelLabels(next: DraftContent, previous: PreviousPost): void {
  if (next.flair === undefined && previous.flair) next.flair = previous.flair
  if (next.topicTag === undefined && previous.topicTag) next.topicTag = previous.topicTag
}

function keepVideoChoices(next: DraftContent, previous: PreviousPost): void {
  // The choice of a Reel stays with the post while the post is still one video: whoever rewrites the words does not say it.
  if (next.videoAs === undefined && previous.videoAs && reelProblem(next.attachments) === null) next.videoAs = previous.videoAs
  // The cover stays with the video: whoever rewrites the words does not say it, and it stays while the post still carries that very video.
  if (next.videoCover !== undefined || !previous.videoCover) return
  const video = coverVideoOf(next.attachments)
  const before = coverVideoOf(previous.attachments ?? [])
  if (video && before && video.sha256 === before.sha256) next.videoCover = previous.videoCover
}

// Instagram Story, alt text and people tags stay across word rewrites while the attachments still fit and nothing conflicts.

function keepStory(next: DraftContent, previous: PreviousPost): void {
  if (next.postForm !== undefined || previous.postForm !== 'story') return
  const describesPicture = !!next.altText || (next.userTags?.length ?? 0) > 0
  if (!describesPicture && storyProblem(next.attachments) === null) next.postForm = previous.postForm
}

function keepPictureNotes(next: DraftContent, previous: PreviousPost): void {
  if (next.postForm === 'story' || kindsOf(next.attachments).pictures === 0) return
  if (next.altText === undefined && previous.altText) next.altText = previous.altText
  if (next.userTags === undefined && (previous.userTags?.length ?? 0) > 0) next.userTags = previous.userTags
}

/**
 * A draft that replaces another keeps its post type, card, flair and topic unless the caller says otherwise (editing never changes the type, DEC-046). The type
 * stored is always explicit; this only chooses it when the input did not.
 */
export function inheritPostType(content: DraftContent, previous: PreviousPost | null): DraftContent {
  const postType = content.postType ?? previous?.postType ?? 'article'
  const next: DraftContent = { ...content, postType }
  if (previous) {
    keepChannelLabels(next, previous)
    keepVideoChoices(next, previous)
    keepStory(next, previous)
    keepPictureNotes(next, previous)
  }
  if (postType === 'quick') {
    next.markup = 'legacy'
    // The card stays with a rewrite of the words while the post is still a picture; a video put in its place has no card.
    if (content.card === undefined) next.card = previous?.postType === 'quick' && kindsOf(next.attachments).videos === 0 ? previous.card : null
    assertQuickPost(next)
  } else next.card = null
  return next
}

/** The moment of the cover; null when it is not a moment of a video. */
function coverMoment(cover: VideoCover): number | null {
  const atMs = (cover as { atMs?: unknown }).atMs
  return typeof atMs === 'number' && Number.isInteger(atMs) && atMs >= 0 && atMs <= COVER_MAX_AT_MS ? atMs : null
}

/**
 * The cover of the video as it is stored: the moment as given, the frame as the library holds it now (its bytes are what the approval binds), read again
 * like an attachment. Left out keeps the earlier draft's, null takes it off.
 */
async function coverOf(input: VideoCover | null | undefined, attachments: Attachment[], ctx: DraftInputContext): Promise<VideoCover | null | undefined> {
  if (input === undefined || input === null) return input
  const wrong = videoCoverProblem(attachments)
  if (wrong) throw new ApiError('invalid_input', wrong)
  const atMs = coverMoment(input)
  if (atMs === null) throw new ApiError('invalid_input', 'The moment of the cover is not a moment of the video.')
  const mediaId = (input as { picture?: { mediaId?: unknown } }).picture?.mediaId
  const item = typeof mediaId === 'string' ? ctx.media.store.get(mediaId) : null
  if (!item || item.productId !== ctx.productId) throw new ApiError('invalid_attachment', 'The cover of the video is not in this product\'s library. Choose the cover again.')
  if (!COVER_PICTURE_MIMES.includes(item.mime)) throw new ApiError('invalid_attachment', 'The cover of a video is a JPEG or PNG picture.')
  const [checked] = await validateAttachments([{ name: item.name, path: item.path, mime: item.mime, sha256: item.sha256 }])
  return { atMs, picture: { ...(checked as Attachment), mediaId: item.id } }
}

/**
 * A Reel goes only where the channel's connector publishes one (`takesReel`): anywhere else the video would go out in another form than the one
 * approved. Asked wherever a draft is stored for a channel.
 */
export function assertVideoAsFits(platform: string, takesReel: boolean, content: Pick<DraftContent, 'videoAs'>): void {
  if (content.videoAs && !takesReel) throw new ApiError('invalid_input', `The application does not publish a Reel on this ${platformLabel(platform)} channel: choose “Video post”.`)
}

/**
 * A topic goes only where the platform's composer has a field for it (Threads): anywhere else nothing would type it, and the post would go out
 * without a part of what was approved. Asked wherever a draft is stored for a channel.
 */
export function assertTopicFits(platform: string, content: Pick<DraftContent, 'topicTag'>): void {
  if (content.topicTag && !hasTopicField(platform)) throw new ApiError('invalid_input', `${platformLabel(platform)} has no topic field: take the topic off the post.`)
}

/**
 * A quick post (picture post) belongs only to the picture platforms (Instagram, Threads, Facebook — DEC-038, DEC-046, Q-008, DEC-095).
 * Older or explicit article drafts on those platforms stay allowed.
 */
export function assertQuickPlatformFits(platform: string, content: Pick<DraftContent, 'postType'>): void {
  if (content.postType === 'quick' && !QUICK_PLATFORMS.includes(platform)) {
    throw new ApiError('invalid_input', `${platformLabel(platform)} takes an article, not a picture post (picture posts are for Instagram, Threads and Facebook).`)
  }
}

/**
 * Instagram Stories, custom picture alt text and people tags go only through an Instagram API channel (`takesInstagramMedia`):
 * anywhere else nothing would send them and the post would differ from what was approved (DEC-097).
 */
export function assertInstagramMediaFits(
  platform: string,
  takesIgMedia: boolean,
  content: Pick<DraftContent, 'postForm' | 'altText' | 'userTags'>
): void {
  if (hasInstagramMediaOptions(content) && !takesIgMedia) {
    throw new ApiError('invalid_input', `The application publishes Instagram Stories, alt text and people tags only through an Instagram API channel, not on this ${platformLabel(platform)} channel.`)
  }
}
