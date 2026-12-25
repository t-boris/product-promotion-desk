// A video sent to a Page through the Graph API: as a post with the video, or as a Reel. Facebook publishes either once it has processed it, so what
// became of it is looked at for some minutes.
import { statSync } from 'node:fs'
import { noteProblem } from '../../shared/problems'
import { HttpNoAnswerError } from '../../core/net/http'
import type { ConnectorContext, PublishOutcome, PublishRequest } from '../../core/ports'
import { asSent, located, placePlan } from '../place'
import { externalIdOf, refusal } from './answers'
import type { GraphAnswer, GraphApi, GraphPage, GraphPhase, GraphVideoStatus } from './api'
import { addressOf } from './published'
import { asFile, failed, noAnswer, notAccepted, withPlace, type Outgoing } from './sending'

/** Meta's page for a video on a Page (`POST /{page-id}/videos`) names no place among its parameters; its Reels guide does name one. */
const VIDEO_TAKES_NO_PLACE = 'Facebook takes no place with a video through its API.'

/** How long the request that carries a video may take, and how the post Facebook makes of it is then looked for: every few seconds, for three minutes. */
const VIDEO_TIMEOUT_MS = 30 * 60_000
const VIDEO_LOOK_MS = 5_000
const VIDEO_LOOKS = 36
/** A Reel is asked about every five seconds for five minutes after Facebook was told to publish it. */
const REEL_LOOKS = 60

type MediaFile = { name: string; path: string; mime: string }

/** Looks every few seconds until a look says what became of the video; null when none did. */
async function lookRepeatedly(ctx: ConnectorContext, looks: number, look: () => Promise<PublishOutcome | null>): Promise<PublishOutcome | null> {
  for (let turn = 0; turn < looks; turn += 1) {
    await ctx.pause(VIDEO_LOOK_MS)
    try {
      const outcome = await look()
      if (outcome) return outcome
    } catch (error) {
      // A look that failed is followed by the next one: the video is with Facebook either way.
      noteProblem('facebook', 'A look at the video failed and is repeated', error)
    }
  }
  return null
}

/** A post with one video. A video goes without a place. */
export async function sendVideo(post: Outgoing, video: MediaFile): Promise<PublishOutcome> {
  return located(await uploadVideoPost(post, video), asSent(placePlan(post.request, VIDEO_TAKES_NO_PLACE)))
}

/**
 * One video with the post's words, in one request. Facebook answers with the number of the video, not of the post: it makes the post once it
 * has processed the video, and none of its pages says how the one number leads to the other. So the post is looked for where the application
 * looks for any post whose answer was lost: among the Page's posts, by its words and its time. A post that
 * has not appeared within three minutes is left as "not known", and is looked for again like every such send.
 */
async function uploadVideoPost({ ctx, api, page, request, words, find }: Outgoing, video: MediaFile): Promise<PublishOutcome> {
  // The cover the owner chose goes with the video as its picture (`thumb`); with none, Facebook chooses a frame itself.
  const form = { source: asFile(video), ...(request.videoCover ? { thumb: asFile(request.videoCover.picture) } : {}), ...(words ? { description: words } : {}) }
  const attempt: PublishRequest = { ...request, attemptedAt: request.attemptedAt ?? ctx.clock.now().toISOString() }
  let answer: GraphAnswer<{ id?: string }>
  try {
    answer = await api.post<{ id?: string }>(`${page.id}/videos`, form, VIDEO_TIMEOUT_MS)
  } catch (error) {
    if (error instanceof HttpNoAnswerError) return noAnswer(error.message, 'it took the video')
    throw error
  }
  if (!answer.ok) return notAccepted(answer, 'it took the video')
  if (!answer.result.id) return { status: 'unknown', error: 'Facebook accepted the video and returned no id, so it is not known whether it will be published.' }
  const seen = await lookRepeatedly(ctx, VIDEO_LOOKS, async () => {
    const made = await find(attempt)
    return made ? { status: 'confirmed', url: made.url, externalId: made.externalId } : null
  })
  return seen ?? { status: 'unknown', error: 'Facebook took the video, and the post is not on the Page yet: it publishes a video once it has processed it. The application looks for it again; you can also look at the Page and say whether it is there.' }
}

/**
 * One video as a Reel, by Facebook's guide "Reels Publishing API": the upload is started on the Page, the file goes whole to Facebook's upload
 * host under the number Facebook gave, and the last request tells Facebook to publish it with the post's words as its description. Facebook
 * publishes a Reel once it has processed it, so its state is asked until it is published or Facebook names what is wrong with the video.
 * Whatever stops before the last request publishes nothing. The post's place goes with the last request, as the guide's "Tag a location" says.
 */
export async function sendReel({ ctx, api, page, request, words }: Outgoing, video: MediaFile): Promise<PublishOutcome> {
  const uploaded = await uploadReel(api, page, video)
  if ('problem' in uploaded) return failed(uploaded.problem)
  const { videoId } = uploaded
  const { sent, location } = await withPlace(
    (place) => api.post<{ success?: boolean }>(`${page.id}/video_reels`, { upload_phase: 'finish', video_id: videoId, video_state: 'PUBLISHED', ...(words ? { description: words } : {}), ...place }),
    placePlan(request)
  )
  if ('lost' in sent) return located(noAnswer(sent.lost, 'the Reel is published'), location)
  if (!sent.answer.ok) return located(notAccepted(sent.answer, 'the Reel is published'), location)
  if (sent.answer.result.success === false) return failed('Facebook did not accept the Reel for publishing. Nothing was sent.')
  const seen = await lookRepeatedly(ctx, REEL_LOOKS, () => lookAtReel(api, videoId, request.videoCover?.picture ?? null))
  return located(
    seen ?? { status: 'unknown', error: 'Facebook took the Reel and has not published it yet: it publishes a Reel once it has processed it. The application looks for it again; you can also look at the Page and say whether it is there.' },
    location
  )
}

/** Gives Facebook the file of a Reel. Nothing is published by it; `problem` says why Facebook does not have it. */
async function uploadReel(api: GraphApi, page: GraphPage, video: MediaFile): Promise<{ videoId: string } | { problem: string }> {
  let bytes: number
  try {
    bytes = statSync(video.path).size
  } catch {
    return { problem: `The video “${video.name}” could not be read from this Mac. Nothing was sent.` }
  }
  if (bytes === 0) return { problem: `The video “${video.name}” is empty. Nothing was sent.` }
  try {
    const started = await api.post<{ video_id?: string }>(`${page.id}/video_reels`, { upload_phase: 'start' })
    if (!started.ok) return { problem: `${refusal(started)} Nothing was sent.` }
    const videoId = started.result.video_id
    if (!videoId || !/^\d+$/.test(videoId)) return { problem: 'Facebook started the upload of the Reel and returned no number for it. Nothing was sent.' }
    const sent = await api.uploadReel(videoId, asFile(video), bytes, VIDEO_TIMEOUT_MS)
    if (!sent.ok) return { problem: `${refusal(sent)} The video “${video.name}” was not taken. Nothing was sent.` }
    if (sent.result.success !== true) return { problem: `Facebook did not say it took the video “${video.name}”. Nothing was sent.` }
    return { videoId }
  } catch (error) {
    if (error instanceof HttpNoAnswerError) return { problem: `No answer came from Facebook (${error.message}) before the Reel was published. Nothing was sent.` }
    throw error
  }
}

type ReelStatus = NonNullable<GraphVideoStatus['status']>

/** What Facebook says is wrong with the Reel, as a sentence; null when nothing is. */
function reelTrouble(status: ReelStatus): string | null {
  const phases = [status.processing_phase, status.publishing_phase, status.uploading_phase]
  const said = phases.map((phase) => phase?.error?.message ?? phase?.errors?.[0]?.message).find((message) => typeof message === 'string' && message !== '')
  const stopped = phases.some((phase) => phase?.status === 'error') || status.publishing_phase?.publish_status === 'error' || status.video_status === 'error'
  if (!said && !stopped) return null
  const detail = said ?? 'it gave no reason'
  return /[.!?]$/.test(detail) ? detail : `${detail}.`
}

function isOut(publishing: GraphPhase | undefined): boolean {
  if (publishing?.publish_status === 'published') return true
  return (publishing?.status === 'complete' || publishing?.status === 'completed') && publishing.publish_status !== 'draft'
}

/** One look at a Reel Facebook was told to publish: it is out, it failed, or (null) Facebook has not said yet. */
async function lookAtReel(api: GraphApi, videoId: string, cover: MediaFile | null): Promise<PublishOutcome | null> {
  const state = await api.get<GraphVideoStatus>(videoId, { fields: 'status' })
  if (!state.ok) return null
  const status = state.result.status ?? {}
  const trouble = reelTrouble(status)
  if (trouble) return failed(`Facebook did not publish the Reel: ${trouble} Nothing was published.`)
  if (!isOut(status.publishing_phase)) return null
  await coverOfReel(api, videoId, cover)
  return { status: 'confirmed', url: await addressOf(api, videoId), externalId: externalIdOf(videoId) }
}

/**
 * The cover of a Reel: its publishing takes none, so the owner's frame is added to the video's pictures as the preferred one once the Reel is
 * out (the `thumbnails` edge of the video). A Reel is out whether or not Facebook takes the picture: a refusal changes nothing of the send.
 */
async function coverOfReel(api: GraphApi, videoId: string, cover: MediaFile | null): Promise<void> {
  if (!cover) return
  try {
    await api.post(`${videoId}/thumbnails`, { source: asFile(cover), is_preferred: 'true' })
  } catch (error) {
    // The Reel is published; without the picture Facebook keeps the frame it chose itself.
    noteProblem('facebook', 'The Reel was published without the chosen cover', error)
  }
}
