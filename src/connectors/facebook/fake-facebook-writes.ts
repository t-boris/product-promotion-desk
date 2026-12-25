// What the Graph API of the tests makes on a POST: posts, photos, videos and comments of the Page (its Reels are in fake-facebook-reels.ts).
import type { HttpResponse } from '../../core/ports'
import type { FakeFacebook } from './fake-facebook'
import { giveCover, makeReel } from './fake-facebook-reels'
import { no, ok, sourceOf, type FakeCall, type FakeComment } from './fake-facebook-shapes'

export function answerWrite(fake: FakeFacebook, call: FakeCall): HttpResponse {
  const { path, params } = call
  if (fake.refusesPlace && params.place !== undefined) return no(fake.refusesPlace.code, fake.refusesPlace.message)
  const made = madeOnPage(fake, call) ?? addedTo(fake, call)
  if (made) return made
  if (params.is_hidden === 'true' || params.is_hidden === 'false') return hideComment(fake, path, params.is_hidden === 'true')
  return no(100, `Unsupported post request: ${path}`)
}

/** What the Page publishes or uploads; null when the address is not one of the Page's own. */
function madeOnPage(fake: FakeFacebook, { path, params, files }: FakeCall): HttpResponse | null {
  switch (path) {
    case `${fake.page.id}/feed`:
      return makePost(fake, params)
    case `${fake.page.id}/video_reels`:
      return makeReel(fake, params)
    case `${fake.page.id}/videos`:
      return makeVideo(fake, params, files)
    case `${fake.page.id}/photos`:
      return makePhoto(fake, params, files)
    default:
      return null
  }
}

/** What is added to something already there: a cover to a Reel, a comment under a post or a comment. */
function addedTo(fake: FakeFacebook, call: FakeCall): HttpResponse | null {
  const reelId = /^(\d+)\/thumbnails$/.exec(call.path)?.[1]
  if (reelId !== undefined) return giveCover(fake, reelId, call)
  const id = /^(\d+(?:_\d+)?)\/comments$/.exec(call.path)?.[1]
  return id === undefined ? null : makeComment(fake, id, call.params.message ?? '')
}

/** A post for later: unpublished, with its time between 10 minutes and 30 days ahead; its photos must have been uploaded as temporary. */
const isForLater = (params: Record<string, string>): boolean => params.published === 'false'

function scheduleProblem(fake: FakeFacebook, params: Record<string, string>, withPhotos: boolean): string | null {
  if (!isForLater(params)) return params.scheduled_publish_time !== undefined ? '(#100) scheduled_publish_time needs published=false' : null
  const at = Number(params.scheduled_publish_time)
  if (!Number.isInteger(at)) return '(#100) An unpublished post needs scheduled_publish_time'
  if (at * 1000 < fake.nowMs + 10 * 60_000 || at * 1000 > fake.nowMs + 30 * 24 * 3_600_000) return '(#100) The specified scheduled publish time is invalid.'
  return withPhotos && params.unpublished_content_type !== 'SCHEDULED' ? '(#100) A scheduled post with photos needs unpublished_content_type' : null
}

/** Attaches uploaded photos to a post: each may be used once. Why one cannot be, or null. */
function usePhotos(fake: FakeFacebook, attached: string[], later: boolean): string | null {
  for (const media of attached) {
    const id = (JSON.parse(media) as { media_fbid: string }).media_fbid
    const photo = fake.unpublishedPhotos.get(id)
    if (!photo) return `(#100) Invalid parameter: no unpublished photo ${id}`
    if (later && !photo.temporary) return '(#100) A photo of a scheduled post must be uploaded with temporary=true'
    fake.unpublishedPhotos.delete(id)
  }
  return null
}

function makePost(fake: FakeFacebook, params: Record<string, string>): HttpResponse {
  const attached = Object.entries(params).filter(([name]) => name.startsWith('attached_media[')).map(([, media]) => media)
  const later = isForLater(params)
  const problem = scheduleProblem(fake, params, attached.length > 0) ?? usePhotos(fake, attached, later)
  if (problem !== null) return no(100, problem)
  if (!params.message && !params.link && attached.length === 0) return no(100, '(#100) Either link or message must be supplied')
  const post = fake.newPost(params.message ?? '', fake.page, { photos: attached.length, link: params.link ?? null, place: params.place ?? null })
  if (later) {
    post.published = false
    post.scheduledFor = Number(params.scheduled_publish_time)
  }
  return ok({ id: post.id })
}

function makeVideo(fake: FakeFacebook, params: Record<string, string>, files: string[]): HttpResponse {
  const source = sourceOf(files)
  if (source === undefined) return no(100, '(#100) A video needs a file or an address')
  const videoId = fake.newId()
  fake.videos.set(videoId, source)
  const post = fake.newPost(params.description ?? '', fake.page)
  if (fake.videoLooks > 0) fake.processing.set(post.id, fake.videoLooks)
  // The answer names the video, never the post.
  return ok({ id: videoId })
}

function makePhoto(fake: FakeFacebook, params: Record<string, string>, files: string[]): HttpResponse {
  if (sourceOf(files) === undefined) return no(100, '(#100) A photo needs a file or an address')
  const photoId = fake.newId()
  const temporary = params.temporary === 'true'
  if (params.published === 'false') {
    fake.unpublishedPhotos.set(photoId, { temporary })
    return ok({ id: photoId })
  }
  if (temporary) return no(100, '(#100) A temporary photo must be unpublished')
  return ok({ id: photoId, post_id: fake.newPost(params.caption ?? '', fake.page, { photos: 1, place: params.place ?? null }).id })
}

/** The Page writes under a post, or under a comment. */
function makeComment(fake: FakeFacebook, id: string, message: string): HttpResponse {
  const post = fake.posts.find((p) => p.id === id)
  const parent = fake.comments.find((c) => c.id === id)
  const postId = post?.id ?? parent?.postId
  if (postId === undefined) return no(100, `Unsupported post request. Object with ID '${id}' does not exist`)
  const made: FakeComment = {
    id: `${postId.split('_')[1]}_${fake.newId()}`,
    postId,
    parentId: parent ? parent.id : null,
    message,
    created: fake.nowMs,
    fromId: fake.page.id,
    fromName: fake.page.name
  }
  fake.comments.push(made)
  return ok({ id: made.id })
}

function hideComment(fake: FakeFacebook, id: string, hidden: boolean): HttpResponse {
  const comment = fake.comments.find((c) => c.id === id)
  if (!comment) return no(100, `Unsupported post request. Object with ID '${id}' does not exist`)
  if (comment.fromId === fake.page.id) return no(200, '(#200) A Page cannot hide its own comment')
  comment.hidden = hidden
  return ok({ success: true })
}

/** A post is taken away for good. */
export function answerDelete(fake: FakeFacebook, id: string): HttpResponse {
  const at = fake.posts.findIndex((p) => p.id === id)
  if (at < 0) return no(100, `Unsupported delete request. Object with ID '${id}' does not exist`)
  if (fake.refusesDelete) return no(200, '(#200) This app may not delete the post')
  fake.posts.splice(at, 1)
  return ok({ success: true })
}
