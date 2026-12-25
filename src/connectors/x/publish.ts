// Making a post or an answer on X: what is checked before anything is sent, the upload of its files, and the post itself.
import { statSync } from 'node:fs'
import { isVideoMime, type Attachment } from '../../shared/types'
import { HttpNoAnswerError } from '../../core/net/http'
import type { ConnectorContext, PublishOutcome, PublishRequest } from '../../core/ports'
import type { XAnswer, XApi, XPost, XUpload } from './api'
import { addressOf, isId, parseExternalId, postIdOf } from './posts'
import { refusal, type Refusal } from './sign-in'

/** What a post made through the API takes, by X's pages. */
export const MOST_PICTURES = 4
const MOST_PICTURE_BYTES = 5 * 1024 * 1024
const PICTURES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const GIF = 'image/gif'
/** A video of a post, by X's reference: MP4 or MOV. It goes up in segments of 4 MB (X asks for 5 MB at most), and its processing is waited for up to ten minutes. */
const VIDEOS = new Set(['video/mp4', 'video/quicktime'])
const SEGMENT_BYTES = 4 * 1024 * 1024
const VIDEO_WAIT_MS = 10 * 60_000

/** X's rule for an answer made through its API (its pages on making posts, read 2026-11-28). */
export const REPLY_RULE = 'X lets an app answer only a post that names the account, as a reply to it does.'

export const failed = (error: string): PublishOutcome => ({ status: 'failed', error })

/** Why it cannot go on, in words for the owner. */
interface Problem {
  problem: string
}

/** A post or an answer that passed the checks made before X is asked for anything. */
export interface PostToMake {
  /** The id of the post this answers; null for a post. */
  parent: string | null
  text: string
  pictures: Attachment[]
  /** The one video, which stands in a post alone, with its size. */
  video: { file: Attachment; bytes: number } | null
}

const isGif = (file: Attachment): boolean => file.mime === GIF

/** Why X does not take these files in one post; null when it does. */
function mixProblem(files: Attachment[]): string | null {
  const unfit = files.find((file) => !isGif(file) && !PICTURES.has(file.mime) && !VIDEOS.has(file.mime))
  if (unfit) return `X takes a JPEG, PNG or WEBP picture, a GIF, or an MP4 or MOV video from this application; “${unfit.name}” is none of them. Nothing was sent.`
  if (files.length > 1 && files.some((file) => isVideoMime(file.mime))) return 'X takes one video in a post, with no picture beside it. Nothing was sent.'
  if (files.length > 1 && files.some(isGif)) return 'X takes one GIF in a post, with no other picture. Nothing was sent.'
  if (files.length > MOST_PICTURES) return `X takes at most ${MOST_PICTURES} pictures in a post; this one has ${files.length}. Nothing was sent.`
  return null
}

function sizeOf(file: Attachment, what: 'video' | 'picture'): { bytes: number } | Problem {
  try {
    return { bytes: statSync(file.path).size }
  } catch {
    return { problem: `The ${what} “${file.name}” could not be read from this Mac. Nothing was sent.` }
  }
}

function pictureProblem(file: Attachment): string | null {
  const size = sizeOf(file, 'picture')
  if ('problem' in size) return size.problem
  if (size.bytes > MOST_PICTURE_BYTES) return `X takes a picture up to 5 MB through its API; “${file.name}” is ${Math.ceil(size.bytes / (1024 * 1024))} MB. Nothing was sent.`
  return null
}

/** The files of a post, looked at on the disk: X is asked for nothing while one of them would be refused. */
function filesToSend(files: Attachment[]): Pick<PostToMake, 'pictures' | 'video'> | Problem {
  const mix = mixProblem(files)
  if (mix !== null) return { problem: mix }
  const video = files.find((file) => isVideoMime(file.mime))
  if (video) {
    const size = sizeOf(video, 'video')
    if ('problem' in size) return size
    if (size.bytes === 0) return { problem: `The video “${video.name}” is empty. Nothing was sent.` }
    return { pictures: [], video: { file: video, bytes: size.bytes } }
  }
  for (const file of files) {
    const problem = pictureProblem(file)
    if (problem !== null) return { problem }
  }
  return { pictures: files, video: null }
}

/** Checks the request without asking X for anything. */
export function postToMake(request: PublishRequest): PostToMake | Problem {
  const reply = request.kind === 'reply'
  const parent = reply ? parseExternalId(request.parentExternalId) : null
  if (reply && !parent) return { problem: 'The reply or the post this answers was not read through X\'s API, so it cannot be answered there. Nothing was sent.' }
  const text = request.text.trim()
  if (text === '' && request.attachments.length === 0) return { problem: `There is nothing to ${reply ? 'answer with' : 'post'}: no words and no picture. Nothing was sent.` }
  const files = filesToSend(request.attachments)
  return 'problem' in files ? files : { parent, text, ...files }
}

/** Uploads the files of a post and gives their ids in order. Nothing is posted by it. It throws when X gave no answer. */
export async function uploadFiles(ctx: ConnectorContext, api: XApi, post: PostToMake): Promise<{ ids: string[] } | Problem> {
  if (post.video) {
    const put = await uploadVideo(ctx, api, post.video.file, post.video.bytes)
    return 'problem' in put ? { problem: `${put.problem} Nothing was sent.` } : { ids: [put.id] }
  }
  const ids: string[] = []
  for (const file of post.pictures) {
    const put = await api.upload({ path: file.path, name: file.name, mime: file.mime }, isGif(file) ? 'tweet_gif' : 'tweet_image')
    if (!put.ok) return { problem: `${refusal(put)} The picture “${file.name}” was not taken. Nothing was sent.` }
    const id = put.result.data?.id
    if (!id) return { problem: `X took the picture “${file.name}” and returned no id for it. Nothing was sent.` }
    ids.push(id)
  }
  return { ids }
}

/**
 * A video on its way to a post (X's chunked upload): started, sent in segments, closed, and waited for while X processes it, asking again
 * when X says to. Nothing is posted by any of it: a video that is uploaded and not attached is seen by nobody.
 */
async function uploadVideo(ctx: ConnectorContext, api: XApi, video: Attachment, bytes: number): Promise<{ id: string } | Problem> {
  const notTaken = `The video “${video.name}” was not taken.`
  const started = await api.startUpload(video.mime, bytes)
  if (!started.ok) return { problem: `${refusal(started)} ${notTaken}` }
  const id = started.result.data?.id
  if (!id) return { problem: `X started the upload of the video “${video.name}” and returned no id for it.` }
  for (let index = 0, start = 0; start < bytes; index += 1, start += SEGMENT_BYTES) {
    const sent = await api.appendUpload(id, index, { path: video.path, name: video.name, mime: video.mime, part: { start, end: Math.min(start + SEGMENT_BYTES, bytes) } })
    if (!sent.ok) return { problem: `${refusal(sent)} ${notTaken}` }
  }
  let state = await api.finishUpload(id)
  for (let waited = 0; ; ) {
    const processing = processingOf(state, video.name)
    if (processing === 'done') return { id }
    if ('problem' in processing) return processing
    if (waited >= VIDEO_WAIT_MS) return { problem: `X was still processing the video “${video.name}” after ten minutes.` }
    await ctx.pause(processing.askAgainMs)
    waited += processing.askAgainMs
    state = await api.uploadState(id)
  }
}

/** How far X is with a video it was sent. */
function processingOf(state: XAnswer<XUpload>, name: string): 'done' | { askAgainMs: number } | Problem {
  if (!state.ok) return { problem: `${refusal(state)} The video “${name}” was not taken.` }
  const processing = state.result.data?.processing_info
  if (!processing || processing.state === 'succeeded') return 'done'
  if (processing.state === 'failed') return { problem: `X could not process the video “${name}”.` }
  // X says when to ask again; never sooner than a second, never later than half a minute.
  return { askAgainMs: Math.min(Math.max(processing.check_after_secs ?? 1, 1), 30) * 1000 }
}

const whatOf = (post: PostToMake): 'answer' | 'post' => (post.parent ? 'answer' : 'post')

/** What an answer of X other than success means for the post. */
function refusedOutcome(answer: Refusal, post: PostToMake): PublishOutcome {
  if (answer.status >= 500) return { status: 'unknown', error: `X answered with an error of its own (${answer.message}), so it is not known whether the ${whatOf(post)} was made.` }
  // X refuses an answer to a post that does not name the account: said with X's rule, so the owner knows to answer on X.
  if (post.parent && answer.status === 403) return failed(`${refusal(answer)} ${REPLY_RULE} Answer this one on X. Nothing was sent.`)
  return failed(`${refusal(answer)} Nothing was sent.`)
}

/** The one request that publishes. A lost answer, or an error of X's own, leaves it unknown whether the post was made. */
export async function makePost(api: XApi, handle: string, post: PostToMake, mediaIds: string[]): Promise<PublishOutcome> {
  const what = whatOf(post)
  const body = { text: post.text, ...(mediaIds.length > 0 ? { media: { media_ids: mediaIds } } : {}), ...(post.parent ? { reply: { in_reply_to_tweet_id: post.parent } } : {}) }
  let answer: XAnswer<{ data?: XPost }>
  try {
    answer = await api.post<{ data?: XPost }>('tweets', body)
  } catch (error) {
    if (error instanceof HttpNoAnswerError) return { status: 'unknown', error: `X did not answer (${error.message}), so it is not known whether the ${what} was made.` }
    return failed(`${error instanceof Error ? error.message : String(error)} Nothing was sent.`)
  }
  if (!answer.ok) return refusedOutcome(answer, post)
  const id = answer.result.data?.id
  if (!isId(id)) return { status: 'unknown', error: `X accepted the ${what} and returned no id for it, so it is not known whether it was made.` }
  return { status: 'confirmed', url: addressOf(handle, id), externalId: postIdOf(id) }
}
