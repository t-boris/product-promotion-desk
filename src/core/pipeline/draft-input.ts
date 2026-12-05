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

export async function normalizeDraftInput(input: DraftInput, ctx: DraftInputContext): Promise<DraftContent> {
  const text = (input.text ?? '').trim()
  const title = (input.title ?? '').trim() || null
  const link = (input.link ?? '').trim() || null
  if (input.postType !== undefined && input.postType !== 'article' && input.postType !== 'quick') throw new ApiError('invalid_input', 'The post type must be "article" or "quick".')
  const postType: PostType | undefined = input.postType
  // A quick post is a caption and one picture or one video, with no title and no marks of its own: the caption is sent as it is written (DEC-046).
  const markup = postType === 'quick' ? 'legacy' : input.markup === 'markdown' ? 'markdown' : 'legacy'
  if (postType === 'quick' && title) throw new ApiError('invalid_input', 'A quick post has no title: the caption is the text.')
  if (input.card !== undefined && input.card !== null && postType !== 'quick') throw new ApiError('invalid_input', 'Card parameters belong to a quick post.')
  let card: QuickCard | null | undefined
  if (input.card === undefined) card = undefined
  else if (input.card === null) card = null
  else {
    card = parseQuickCard(input.card)
    if (!card) throw new ApiError('invalid_input', input.card.slides ? `The carousel is not valid: it has ${CAROUSEL_MIN_SLIDES} to ${CAROUSEL_MAX_SLIDES} slides, each with a headline of at most ${SLIDE_HEADLINE_MAX} characters and a text of at most ${SLIDE_TEXT_MAX}.` : 'The card parameters are not valid (style, colour, shape and a headline of at most 140 characters).')
  }
  if (text.length > MAX_TEXT_LENGTH) throw new ApiError('invalid_input', `The text is longer than ${MAX_TEXT_LENGTH} characters.`)
  if (title && title.length > MAX_TITLE_LENGTH) throw new ApiError('invalid_input', `The title is longer than ${MAX_TITLE_LENGTH} characters.`)
  if (link && !isHttpUrl(link)) throw new ApiError('invalid_input', 'The link must be a full http(s) address.')
  // Left out (undefined) keeps the earlier draft's flair; an empty one takes it off.
  const flair = input.flair === undefined ? undefined : (input.flair ?? '').trim().replace(/\s+/g, ' ') || null
  if (flair && flair.length > MAX_FLAIR_LENGTH) throw new ApiError('invalid_input', `The flair is longer than ${MAX_FLAIR_LENGTH} characters.`)
  // The same for the topic: left out keeps the earlier draft's, an empty one takes it off.
  const topicTag = input.topicTag === undefined ? undefined : cleanTopicTag(input.topicTag ?? '') || null
  const topicWrong = topicTag ? topicTagProblem(topicTag) : null
  if (topicWrong) throw new ApiError('invalid_input', topicWrong)
  // And for the form of the video: left out keeps the earlier draft's choice, null is the usual video post.
  if (input.videoAs !== undefined && input.videoAs !== null && input.videoAs !== 'reel') {
    throw new ApiError('invalid_input', 'The video form must be "reel" or empty.')
  }
  const videoAs = input.videoAs === undefined ? undefined : input.videoAs
  // Instagram API publishing options (DEC-097): Stories, picture alt text, and people tags.
  if (input.postForm !== undefined && input.postForm !== null && input.postForm !== 'story') {
    throw new ApiError('invalid_input', 'The Instagram post form must be "story" or empty.')
  }
  const postForm = input.postForm === undefined ? undefined : input.postForm
  const altText = input.altText === undefined ? undefined : normalizeAltText(input.altText)
  const altErr = altText ? altTextProblem(altText) : null
  if (altErr) throw new ApiError('invalid_input', altErr)
  let userTags: InstagramUserTag[] | undefined
  if (input.userTags !== undefined) {
    const parsed = parseInstagramUserTags(input.userTags)
    if (parsed.error) throw new ApiError('invalid_input', parsed.error)
    userTags = parsed.tags
  }
  if ((input.attachments?.length ?? 0) > ATTACHMENT_MAX_COUNT) throw new ApiError('invalid_attachment', `At most ${ATTACHMENT_MAX_COUNT} attachments are allowed.`)

  const kept: Attachment[] = []
  for (const attachment of input.attachments ?? []) {
    const item = attachment.mediaId ? ctx.media.store.get(attachment.mediaId) : null
    if (attachment.mediaId && (!item || item.productId !== ctx.productId)) throw new ApiError('invalid_attachment', `Attachment "${attachment.name || attachment.mediaId}": the picture is not in this product's library.`)
    const picture = item ?? (await ctx.media.addFile(ctx.productId, attachment.path, attachment.name || attachment.path.split('/').pop() || 'picture', 'picked', ''))
    if (attachment.mime && attachment.mime !== picture.mime) throw new ApiError('invalid_attachment', `Attachment "${attachment.name || picture.name}": declared type ${attachment.mime} does not match a ${picture.mime} file.`)
    if (kept.some((a) => a.mediaId === picture.id)) continue
    kept.push({ name: picture.name, path: picture.path, mime: picture.mime, sha256: picture.sha256, mediaId: picture.id })
  }
  // The file is read again here, so a picture that vanished or changed since it was added is refused now, not at the send.
  const checked = await validateAttachments(kept.map(({ mediaId: _id, ...rest }) => rest))
  const attachments = checked.map((a, i) => ({ ...a, mediaId: kept[i].mediaId }))

  if (!text && !title && !link && attachments.length === 0) throw new ApiError('invalid_input', 'The draft is empty: write some text or add a picture or a video.')
  if (markup === 'markdown') {
    for (const id of inlineMediaIds(text)) {
      if (!attachments.some((a) => a.mediaId === id)) throw new ApiError('invalid_input', 'A picture in the text is not one of the draft\'s pictures. Add it again from the library, or take it out of the text.')
    }
  }
  const content: DraftContent = { title, text, link, attachments: markup === 'markdown' ? orderAttachments(text, attachments) : attachments, markup }
  if (postType !== undefined) content.postType = postType
  if (card !== undefined) content.card = card
  if (flair !== undefined) content.flair = flair
  if (topicTag !== undefined) content.topicTag = topicTag
  if (videoAs !== undefined) content.videoAs = videoAs
  // The cover of the video: left out keeps the earlier draft's, null takes it off. The frame is a picture of this product's library, read again like an attachment.
  if (input.videoCover !== undefined) content.videoCover = input.videoCover === null ? null : await coverOf(input.videoCover, content.attachments, ctx)
  if (postForm !== undefined) content.postForm = postForm
  if (altText !== undefined) content.altText = altText
  if (userTags !== undefined) content.userTags = userTags
  const notReel = content.videoAs ? reelProblem(content.attachments) : null
  if (notReel) throw new ApiError('invalid_input', `${notReel} Leave only the video on the post, or choose “Video post”.`)
  const igIssues = hasInstagramMediaOptions(content) ? instagramMediaFitProblems(content) : []
  if (igIssues.length > 0) throw new ApiError('invalid_input', igIssues[0] as string)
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

/**
 * A draft that replaces another keeps its post type, card, flair and topic unless the caller says otherwise (editing never changes the type, DEC-046). The type
 * stored is always explicit; this only chooses it when the input did not.
 */
export function inheritPostType(
  content: DraftContent,
  previous: {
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
  } | null
): DraftContent {
  const postType = content.postType ?? previous?.postType ?? 'article'
  const next: DraftContent = { ...content, postType }
  // The flair belongs to the channel, not to the words: whoever rewrites the words (the AI's adaptation, an edit of the master) does not say it, and it stays.
  if (content.flair === undefined && previous?.flair) next.flair = previous.flair
  if (content.topicTag === undefined && previous?.topicTag) next.topicTag = previous.topicTag
  // The choice of a Reel stays with the post while the post is still one video: whoever rewrites the words does not say it.
  if (content.videoAs === undefined && previous?.videoAs && reelProblem(next.attachments) === null) next.videoAs = previous.videoAs
  // The cover stays with the video: whoever rewrites the words does not say it, and it stays while the post still carries that very video.
  if (content.videoCover === undefined && previous?.videoCover) {
    const video = coverVideoOf(next.attachments)
    const before = coverVideoOf(previous.attachments ?? [])
    if (video && before && video.sha256 === before.sha256) next.videoCover = previous.videoCover
  }
  // Instagram Story, alt text and people tags stay across word rewrites while the attachments still fit and nothing conflicts.
  if (content.postForm === undefined && previous?.postForm === 'story' && storyProblem(next.attachments) === null && !next.altText && (next.userTags?.length ?? 0) === 0) {
    next.postForm = previous.postForm
  }
  const hasPictures = kindsOf(next.attachments).pictures > 0
  if (next.postForm !== 'story' && hasPictures) {
    if (content.altText === undefined && previous?.altText) next.altText = previous.altText
    if (content.userTags === undefined && (previous?.userTags?.length ?? 0) > 0) next.userTags = previous?.userTags
  }
  if (postType === 'quick') {
    next.markup = 'legacy'
    // The card stays with a rewrite of the words while the post is still a picture; a video put in its place has no card.
    if (content.card === undefined) next.card = previous?.postType === 'quick' && kindsOf(next.attachments).videos === 0 ? previous.card : null
    assertQuickPost(next)
  } else next.card = null
  return next
}

/** The cover as it is stored: the moment as given, the frame as the library holds it now (its bytes are what the approval binds). */
async function coverOf(input: VideoCover, attachments: Attachment[], ctx: DraftInputContext): Promise<VideoCover> {
  const wrong = videoCoverProblem(attachments)
  if (wrong) throw new ApiError('invalid_input', wrong)
  const atMs = (input as { atMs?: unknown }).atMs
  if (typeof atMs !== 'number' || !Number.isInteger(atMs) || atMs < 0 || atMs > COVER_MAX_AT_MS) throw new ApiError('invalid_input', 'The moment of the cover is not a moment of the video.')
  const mediaId = (input as { picture?: { mediaId?: unknown } }).picture?.mediaId
  const item = typeof mediaId === 'string' ? ctx.media.store.get(mediaId) : null
  if (!item || item.productId !== ctx.productId) throw new ApiError('invalid_attachment', 'The cover of the video is not in this product\'s library. Choose the cover again.')
  if (!COVER_PICTURE_MIMES.includes(item.mime)) throw new ApiError('invalid_attachment', 'The cover of a video is a JPEG or PNG picture.')
  const [checked] = await validateAttachments([{ name: item.name, path: item.path, mime: item.mime, sha256: item.sha256 }])
  return { atMs, picture: { ...(checked as Attachment), mediaId: item.id } }
}

/**
 * A topic goes only where the platform's composer has a field for it (Threads): anywhere else nothing would type it, and the post would go out
 * without a part of what was approved. Asked wherever a draft is stored for a channel.
 */
/**
 * A Reel goes only where the channel's connector publishes one (`takesReel`): anywhere else the video would go out in another form than the one
 * approved. Asked wherever a draft is stored for a channel.
 */
export function assertVideoAsFits(platform: string, takesReel: boolean, content: Pick<DraftContent, 'videoAs'>): void {
  if (content.videoAs && !takesReel) throw new ApiError('invalid_input', `The application does not publish a Reel on this ${platformLabel(platform)} channel: choose “Video post”.`)
}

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
