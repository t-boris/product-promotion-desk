// A post of words or photos and a reply, sent to a Page through the Graph API. A post with a video goes on to video.ts.
import { isVideoMime } from '../../shared/types'
import { reelProblem } from '../../shared/video-as'
import type { PublishOutcome, PublishRequest } from '../../core/ports'
import { located, placePlan, type PlacePlan } from '../place'
import { externalIdOf, parseExternalId, refusal } from './answers'
import type { GraphAnswer, GraphApi } from './api'
import { addressOf } from './published'
import { asFile, failed, noAnswer, notAccepted, withPlace, type Outgoing, type Sent } from './sending'
import { sendReel, sendVideo } from './video'

/** Facebook's answer to a request that publishes: a photo's own number comes beside the number of its post. */
interface Made {
  id?: string
  post_id?: string
}

/**
 * The request that publishes, or that gives the post to Facebook's schedule (`kept`), with the post's place (`plan`) when it has one. No answer
 * to it, or an error of Facebook's own side, leaves it unknown whether Facebook made it.
 */
async function lastStep(api: GraphApi, send: (place: Record<string, string>) => Promise<GraphAnswer<Made>>, kept = false, plan: PlacePlan | null = null): Promise<PublishOutcome> {
  const { sent, location } = await withPlace(send, plan)
  return located(await answered(api, sent, kept), location)
}

async function answered(api: GraphApi, sent: Sent<Made>, kept: boolean): Promise<PublishOutcome> {
  if ('lost' in sent) return noAnswer(sent.lost, 'it was published')
  if (!sent.answer.ok) return notAccepted(sent.answer, 'it was published')
  const id = sent.answer.result.post_id ?? sent.answer.result.id
  if (!id) return { status: 'unknown', error: 'Facebook accepted it and returned no id, so it is not known whether it was published.' }
  if (kept) return { status: 'scheduled', externalId: externalIdOf(id) }
  return { status: 'confirmed', url: await addressOf(api, id), externalId: externalIdOf(id) }
}

/** A post for Facebook's own schedule is made unpublished, with its time in seconds; Facebook publishes it then by itself. */
const forLater = (publishAt: string | undefined): Record<string, string> =>
  publishAt === undefined ? {} : { published: 'false', scheduled_publish_time: String(Math.floor(Date.parse(publishAt) / 1000)) }

/** Why a Page takes no such post through its API; null when it does. Asked before anything is sent. */
function postProblem(request: PublishRequest, words: string): string | null {
  const files = request.attachments
  const hasVideo = files.some((file) => isVideoMime(file.mime))
  const asReel = request.videoAs === 'reel'
  if ((hasVideo || asReel) && request.publishAt !== undefined) return 'A post with a video is not given to Facebook\'s own schedule.'
  if (asReel) return reelProblem(files)
  if (hasVideo && files.length > 1) return 'A post to a Page through its API holds photos or one video, not both and not two videos.'
  return files.length === 0 && !words ? 'The post is empty.' : null
}

export async function sendPost(post: Outgoing): Promise<PublishOutcome> {
  const { request, words } = post
  const problem = postProblem(request, words)
  if (problem) return failed(`${problem} Nothing was sent.`)
  const files = request.attachments
  const video = files.find((file) => isVideoMime(file.mime))
  if (video) return request.videoAs === 'reel' ? sendReel(post, video) : sendVideo(post, video)
  if (files.length === 0) return sendWords(post)
  return files.length === 1 && request.publishAt === undefined ? sendPhoto(post) : sendPhotos(post)
}

// The post's place (DEC-004) goes on the request that publishes: the post itself, or the one photo.

function sendWords({ api, page, request, words }: Outgoing): Promise<PublishOutcome> {
  const form = { message: words, ...(request.link ? { link: request.link } : {}), ...forLater(request.publishAt) }
  return lastStep(api, (place) => api.post(`${page.id}/feed`, { ...form, ...place }), request.publishAt !== undefined, placePlan(request))
}

function sendPhoto({ api, page, request, words }: Outgoing): Promise<PublishOutcome> {
  const form = { source: asFile(request.attachments[0] as PublishRequest['attachments'][number]), ...(words ? { caption: words } : {}) }
  return lastStep(api, (place) => api.post(`${page.id}/photos`, { ...form, ...place }), false, placePlan(request))
}

/** Several photos, or any photo of a kept post: each is uploaded unpublished, then one post names them all. A photo that fails leaves nothing published. */
async function sendPhotos({ api, page, request, words }: Outgoing): Promise<PublishOutcome> {
  const kept = request.publishAt !== undefined
  const form: Record<string, string> = { ...(words ? { message: words } : {}), ...forLater(request.publishAt) }
  for (const [index, file] of request.attachments.entries()) {
    // A photo of a post that goes out later is marked so that Facebook keeps it until then.
    const photo = await api.post<{ id?: string }>(`${page.id}/photos`, { source: asFile(file), published: 'false', ...(kept ? { temporary: 'true' } : {}) })
    if (!photo.ok) return failed(`${refusal(photo)} Nothing was published.`)
    if (!photo.result.id) return failed('Facebook took a photo and returned no id for it. Nothing was published.')
    form[`attached_media[${index}]`] = JSON.stringify({ media_fbid: photo.result.id })
  }
  if (kept) form.unpublished_content_type = 'SCHEDULED'
  return lastStep(api, (place) => api.post(`${page.id}/feed`, { ...form, ...place }), kept, placePlan(request))
}

export async function sendReply(api: GraphApi, request: PublishRequest, words: string): Promise<PublishOutcome> {
  if (request.videoAs === 'reel') return failed('A reply is not a Reel: only a post is. Nothing was sent.')
  if (request.attachments.length > 0) return failed('A reply through the Page\'s API carries words only. Take the picture off, or answer on Facebook yourself. Nothing was sent.')
  if (!words) return failed('The reply is empty. Nothing was sent.')
  const parent = parseExternalId(request.parentExternalId)
  if (!parent) return failed('The comment or the post this reply answers was not read through the Page\'s API, so it cannot be answered there. Nothing was sent.')
  // A reply never carries a place, whatever the request says.
  return lastStep(api, () => api.post(`${parent}/comments`, { message: words }))
}
