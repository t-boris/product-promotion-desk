// What the Instagram of the tests does with a POST: containers, the posts made of them, comments and their hiding.
import { HttpNoAnswerError } from '../../core/net/http'
import type { HttpResponse } from '../../core/ports'
import type { FakeInstagram } from './fake-instagram'
import { findComment, ok, refused, type FakeCall, type FakeComment, type FakeContainer, type FakeMedia } from './fake-instagram-shapes'

type Body = Record<string, unknown>

export function answerWrite(fake: FakeInstagram, { first, second, body }: FakeCall): HttpResponse {
  if (second === undefined && typeof body.hide === 'boolean') return hideComment(fake, first, body.hide)
  if (fake.isAccount(first)) {
    if (second === 'media') return makeContainer(fake, body)
    if (second === 'media_publish') return publishContainer(fake, body)
  }
  const post = fake.media.find((m) => m.id === first)
  if (post && second === 'comments') return say(fake, body.message, post.comments, 'first')
  const found = findComment(fake.media, first)
  // A reply to a reply is put under the comment the reply stands under.
  if (found && second === 'replies') return say(fake, body.message, found.top.replies, 'last')
  return refused(400, 100, `Unsupported post request. Object with ID '${first}' does not exist`)
}

/** The prepared failure of a request that makes nothing public yet: only one without a status of its own, which is meant for the last step. */
function failureBeforeLastStep(fake: FakeInstagram): HttpResponse | null {
  const failure = fake.failNext
  if (!failure || failure === 'lost' || failure.status !== undefined) return null
  fake.failNext = null
  return refused(400, failure.code, failure.message, failure.userMessage)
}

/** A step that shows something to readers, with the prepared failure: refused before it is done, or done and its answer lost. */
function lastStep(fake: FakeInstagram, act: () => HttpResponse): HttpResponse {
  const failure = fake.failNext
  fake.failNext = null
  if (failure && failure !== 'lost') return refused(failure.status ?? 400, failure.code, failure.message, failure.userMessage)
  const answer = act()
  if (failure === 'lost') throw new HttpNoAnswerError('the connection was lost')
  return answer
}

function hideComment(fake: FakeInstagram, id: string, hide: boolean): HttpResponse {
  const found = findComment(fake.media, id)
  if (!found) return refused(400, 100, 'The comment does not exist')
  const failure = failureBeforeLastStep(fake)
  if (failure) return failure
  // The account's own comments are always shown, whatever is asked.
  if (found.comment.username !== fake.profile.username) found.comment.hidden = hide
  return ok({ success: true })
}

/** Meta's page names location_id for a picture, a reel and a carousel, "not supported on images or videos in carousels", and not for a Story. */
function placeRefusal(fake: FakeInstagram, body: Body): HttpResponse | null {
  if (body.location_id === undefined) return null
  if (body.is_carousel_item === true || body.media_type === 'STORIES') return refused(400, 100, 'location_id is not supported on carousel items or Stories')
  return fake.refusesLocation ? refused(400, fake.refusesLocation.code, fake.refusesLocation.message, fake.refusesLocation.userMessage) : null
}

function carouselProblem(fake: FakeInstagram, body: Body): string | null {
  const children = String(body.children ?? '').split(',').filter(Boolean)
  if (children.length < 2 || children.length > 20) return 'A carousel takes 2 to 20 children'
  if (children.some((id) => fake.containers.find((c) => c.id === id)?.body.is_carousel_item !== true)) return 'A child is not a carousel item'
  return body.alt_text !== undefined || body.user_tags !== undefined ? 'alt_text and user_tags belong on image containers, not CAROUSEL parent' : null
}

function storyProblem(body: Body): string | null {
  const hasImage = typeof body.image_url === 'string'
  const hasVideo = typeof body.video_url === 'string'
  if (hasImage === hasVideo) return 'STORIES requires either image_url or video_url'
  const extra = ['caption', 'alt_text', 'user_tags', 'share_to_feed'].some((name) => body[name] !== undefined)
  return extra ? 'STORIES does not accept caption, alt_text, user_tags, or share_to_feed' : null
}

function pictureProblem(body: Body): string | null {
  if (typeof body.image_url !== 'string') return 'The parameter image_url is required'
  if (body.alt_text !== undefined && (typeof body.alt_text !== 'string' || [...body.alt_text].length > 1000)) return 'alt_text must be a string up to 1000 characters'
  return body.user_tags !== undefined && !Array.isArray(body.user_tags) ? 'user_tags must be an array' : null
}

function videoProblem(body: Body): string | null {
  if (typeof body.video_url !== 'string') return 'The parameter video_url is required'
  return body.alt_text !== undefined || body.user_tags !== undefined ? 'alt_text and user_tags are only supported on image containers here' : null
}

/** What is wrong with the body of a container, by its kind; null when nothing is. */
function containerProblem(fake: FakeInstagram, body: Body): string | null {
  const kind = body.media_type
  if (kind === 'CAROUSEL') return carouselProblem(fake, body)
  if (kind === 'STORIES') return storyProblem(body)
  if (kind === undefined) return pictureProblem(body)
  if (kind === 'REELS' || (kind === 'VIDEO' && body.is_carousel_item === true)) return videoProblem(body)
  return `The media_type ${String(kind)} is not supported`
}

function fileOf({ image_url: image, video_url: video }: Body): FakeMedia['files'][number] | null {
  if (typeof image === 'string') return { kind: 'IMAGE', url: image }
  return typeof video === 'string' ? { kind: 'VIDEO', url: video } : null
}

function makeContainer(fake: FakeInstagram, body: Body): HttpResponse {
  const refusal = failureBeforeLastStep(fake) ?? placeRefusal(fake, body)
  if (refusal) return refusal
  const problem = containerProblem(fake, body)
  if (problem !== null) return refused(400, 100, problem)
  const file = fileOf(body)
  if (file && !fake.reads(file.url)) return refused(400, 9004, 'Only photo or video can be accepted as media type.', 'The media could not be fetched from this URI')
  const container: FakeContainer = { id: fake.newId(), body, status: 'FINISHED' }
  fake.containers.push(container)
  return ok({ id: container.id })
}

function kindOf({ media_type: type, video_url: video }: Body): FakeMedia['kind'] {
  if (type === 'CAROUSEL') return 'CAROUSEL_ALBUM'
  return type === 'REELS' || (type === 'STORIES' && typeof video === 'string') ? 'VIDEO' : 'IMAGE'
}

/** The post a container becomes. The files, the alt text and the tags of a carousel stand on its items. */
function postOf(fake: FakeInstagram, { body }: FakeContainer): FakeMedia {
  const holders =
    body.media_type === 'CAROUSEL' ? String(body.children).split(',').map((id) => (fake.containers.find((c) => c.id === id) as FakeContainer).body) : [body]
  const altText = holders.map((holder) => holder.alt_text).find((text) => typeof text === 'string')
  const userTags = holders.map((holder) => holder.user_tags).find((tags) => Array.isArray(tags))
  const story = body.media_type === 'STORIES'
  return {
    id: fake.newId(),
    caption: fake.losesCaption || typeof body.caption !== 'string' ? null : body.caption,
    kind: kindOf(body),
    ...(story ? { story: true } : {}),
    ...(altText !== undefined ? { altText } : {}),
    ...(userTags !== undefined ? { userTags: userTags as FakeMedia['userTags'] } : {}),
    ...(typeof body.location_id === 'string' ? { locationId: body.location_id } : {}),
    created: fake.nowMs,
    likes: 0,
    views: 0,
    files: holders.flatMap((holder) => fileOf(holder) ?? []),
    inFeed: !story && (body.media_type !== 'REELS' || body.share_to_feed === true),
    comments: []
  }
}

function publishContainer(fake: FakeInstagram, body: Body): HttpResponse {
  const container = fake.containers.find((c) => c.id === body.creation_id)
  if (!container) return refused(400, 100, 'The container does not exist')
  if (container.body.is_carousel_item === true) return refused(400, 100, 'A carousel item is not published by itself')
  return lastStep(fake, () => {
    const made = postOf(fake, container)
    fake.media.unshift(made)
    container.status = 'PUBLISHED'
    return ok({ id: made.id, ...(fake.losesCaption ? { config_issue: 'CAPTION_NOT_ATTACHED' } : {}) })
  })
}

/** The account writes a comment: the newest stands first under a post, and last among the replies of a comment. */
function say(fake: FakeInstagram, message: unknown, among: FakeComment[], place: 'first' | 'last'): HttpResponse {
  if (typeof message !== 'string' || message === '') return refused(400, 100, 'The parameter message is required')
  return lastStep(fake, () => {
    const made: FakeComment = { id: fake.newId(), text: message, username: fake.profile.username, created: fake.nowMs, replies: [] }
    if (place === 'first') among.unshift(made)
    else among.push(made)
    return ok({ id: made.id })
  })
}
