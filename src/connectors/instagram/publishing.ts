// The sending of a post or a reply through the Instagram API, and what is said of its outcome: published, not published, or not known.
import { HttpNoAnswerError } from '../../core/net/http'
import type { ConnectorContext, PublicFile, PublicFiles, PublishOutcome, PublishRequest } from '../../core/ports'
import { hasInstagramMediaOptions } from '../../shared/instagram-media'
import { noteProblem } from '../../shared/problems'
import { isVideoMime } from '../../shared/types'
import { located, type PlacePlan } from '../place'
import { profileAddress, type OwnProfile } from './accounts'
import type { InstagramAnswer, InstagramApi, InstagramMedia } from './api'
import { PostContainers, wholePost, type AddressedFile } from './containers'
import { commentIdOf, parseExternalId, postIdOf } from './ids'
import { MOST_PICTURE_BYTES, type FittingPost } from './post-form'
import { refusal } from './refusals'

/** What the request that publishes answers: the id, and sometimes that a part of the post did not attach. */
interface Published {
  id?: string
  config_issue?: string
}

/** What a post is sent with. `profile` asks whose token it is. */
export interface PostSending {
  ctx: ConnectorContext
  api: InstagramApi
  profile: () => Promise<OwnProfile>
  store: PublicFiles
  /** The post's place (DEC-004) goes on the container that is published: a picture's, a reel's, a carousel's own; never on a carousel's items. */
  plan: PlacePlan | null
}

export const failed = (error: string): PublishOutcome => ({ status: 'failed', error })

const wordsOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export async function sendPost({ ctx, api, profile: askProfile, store, plan }: PostSending, post: FittingPost): Promise<PublishOutcome> {
  // Every file put on its public address for this send; each is deleted when the send ends, whatever its end.
  const put: PublicFile[] = []
  try {
    const profile = await askProfile()
    const files: AddressedFile[] = []
    // Instagram takes a picture only as JPEG: one of another kind is put as a JPEG copy, the original untouched.
    for (const file of post.files) {
      const video = isVideoMime(file.mime)
      const onAddress = await store.put({ path: file.path, name: file.name, mime: file.mime }, video ? undefined : { jpegUnder: MOST_PICTURE_BYTES })
      put.push(onAddress)
      files.push({ url: onAddress.url, video })
    }
    const containers = new PostContainers({ ctx, api, profile }, plan)
    const whole = await wholePost(containers, post, files)
    if ('error' in whole) return failed(whole.error)
    const outcome = await lastStep(api, () => api.post<Published>(`${profile.accountId}/media_publish`, { creation_id: whole.id }), postIdOf, profileAddress(profile))
    return located(outcome, containers.location)
  } catch (error) {
    // Only the request that publishes can leave a doubt, and it is asked through `lastStep`: anything that fails here failed before it.
    if (error instanceof HttpNoAnswerError) return failed(`No answer came (${error.message}) before anything was published. Nothing was sent.`)
    return failed(`${wordsOf(error)} Nothing was sent.`)
  } finally {
    for (const file of put) await file.remove()
  }
}

/** A reply under a comment, or a comment under the account's own post: words only, and never a place, whatever the request says. */
export async function sendReply(api: InstagramApi, request: PublishRequest, words: string): Promise<PublishOutcome> {
  if (!words) return failed('The reply is empty. Nothing was sent.')
  if (request.attachments.length > 0) return failed('A comment on Instagram is words only: take the picture off the reply. Nothing was sent.')
  if (hasInstagramMediaOptions(request)) return failed('A comment on Instagram cannot use Story, alt text or people tags. Nothing was sent.')
  const parent = parseExternalId(request.parentExternalId)
  if (!parent) return failed('The post or the comment this answers was not read through the Instagram API, so it cannot be answered there. Nothing was sent.')
  const path = parent.kind === 'comment' ? `${parent.id}/replies` : `${parent.id}/comments`
  try {
    return await lastStep(api, () => api.post<Published>(path, { message: words }), commentIdOf, request.destination)
  } catch (error) {
    return failed(`${wordsOf(error)} Nothing was sent.`)
  }
}

/** The request that publishes. No answer to it, or an error of Instagram's own side, leaves it unknown whether Instagram made it. */
async function lastStep(api: InstagramApi, call: () => Promise<InstagramAnswer<Published>>, idOf: (id: string) => string, fallbackUrl: string): Promise<PublishOutcome> {
  let answer: InstagramAnswer<Published>
  try {
    answer = await call()
  } catch (error) {
    if (error instanceof HttpNoAnswerError) return { status: 'unknown', error: `Instagram did not answer (${error.message}), so it is not known whether it was published.` }
    throw error
  }
  if (!answer.ok) {
    if (answer.status >= 500) return { status: 'unknown', error: `Instagram answered with an error of its own (${answer.message}), so it is not known whether it was published.` }
    return failed(`${refusal(answer)} Nothing was sent.`)
  }
  const id = answer.result.id
  if (!id) return { status: 'unknown', error: 'Instagram accepted it and returned no id, so it is not known whether it was published.' }
  // Instagram may publish a post and say that its caption was not attached: the post is there, so it is not sent again; the owner must see it.
  if (answer.result.config_issue === 'CAPTION_NOT_ATTACHED') return { status: 'unknown', error: 'Instagram published the post and says its caption was not attached. Look at the post on Instagram: add the caption there, then say here that it is published.' }
  return { status: 'confirmed', url: idOf === postIdOf ? await addressOf(api, id, fallbackUrl) : fallbackUrl, externalId: idOf(id) }
}

/** The address Instagram gives the post; the profile's own address when Instagram does not say. */
async function addressOf(api: InstagramApi, id: string, fallback: string): Promise<string> {
  try {
    const made = await api.get<InstagramMedia>(id, { fields: 'permalink' })
    if (made.ok && made.result.permalink) return made.result.permalink
  } catch (error) {
    // Published all the same.
    noteProblem('instagram', 'The address of a published post could not be read', error)
  }
  return fallback
}
