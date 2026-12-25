// How a post or a reply is made on Threads: a container that holds it, a wait until Threads has prepared it, then the request that publishes it.
import { noteProblem } from '../../shared/problems'
import { HttpNoAnswerError } from '../../core/net/http'
import type { ConnectorContext, PublicFile, PublishOutcome, PublishRequest } from '../../core/ports'
import { externalIdOf, parseExternalId, profileUrl } from './address'
import type { ThreadsAnswer, ThreadsApi, ThreadsContainer, ThreadsMedia, ThreadsProfile } from './api'
import { refusal } from './refusal'

/** How long Threads is asked about a container before the send gives up; nothing is published then. */
interface Patience {
  looks: number
  waitMs: number
  inWords: string
}

/** A container of words is ready at once; it is asked a few times all the same. */
const FOR_WORDS_AND_PICTURES: Patience = { looks: 12, waitMs: 5_000, inWords: 'a minute' }
/** A video takes Threads minutes to prepare: it is asked every ten seconds for five minutes, the longest Meta's page says to ask. */
const FOR_VIDEO: Patience = { looks: 30, waitMs: 10_000, inWords: 'five minutes' }
/** What Threads takes from an address: a JPEG or PNG picture, an MP4 or MOV video; at most 20 in one post. */
const TAKEN = new Set(['image/jpeg', 'image/png', 'video/mp4', 'video/quicktime'])
const MOST_FILES = 20

export const failed = (error: string): PublishOutcome => ({ status: 'failed', error })

/** Why this cannot go out through the API as it stands; null when it can. */
export function unfitToSend(request: PublishRequest, words: string): string | null {
  const files = request.attachments
  if (files.length === 0 && !words) return request.kind === 'reply' ? 'The reply is empty. Nothing was sent.' : 'The post is empty. Nothing was sent.'
  const unfit = files.find((file) => !TAKEN.has(file.mime))
  if (unfit) return `Threads takes a JPEG or PNG picture and an MP4 or MOV video through its API; “${unfit.name}” is neither. Nothing was sent.`
  if (files.length > MOST_FILES) return `Threads takes at most ${MOST_FILES} pictures and videos in one post; this one has ${files.length}. Nothing was sent.`
  return null
}

/** What says where it goes: under what it answers, or under its topic. Null when what it answers was not read through the API. */
export function whereItGoes(request: PublishRequest): Record<string, string> | null {
  if (request.kind === 'reply') {
    const parent = parseExternalId(request.parentExternalId)
    return parent ? { reply_to_id: parent } : null
  }
  return request.topicTag ? { topic_tag: request.topicTag } : {}
}

/** The profile one send goes out as, and what it is made with. */
export interface Sending {
  ctx: ConnectorContext
  api: ThreadsApi
  profile: ThreadsProfile
}

/** A file of the post that stands on a public address for the minutes of the send. */
export interface StandingFile {
  at: PublicFile
  video: boolean
}

type Container = { id: string } | { error: string }

const mediaOf = (file: StandingFile): Record<string, string> => (file.video ? { media_type: 'VIDEO', video_url: file.at.url } : { media_type: 'IMAGE', image_url: file.at.url })

async function prepare(sending: Sending, form: Record<string, string>, video: boolean): Promise<Container> {
  const container = await sending.api.post<{ id?: string }>(`${sending.profile.id}/threads`, form)
  if (!container.ok) return { error: `${refusal(container)} Nothing was sent.` }
  if (!container.result.id) return { error: 'Threads took the post and returned no id for it. Nothing was published.' }
  const problem = await whenReady(sending, container.result.id, video ? FOR_VIDEO : FOR_WORDS_AND_PICTURES)
  return problem === null ? { id: container.result.id } : { error: problem }
}

/** The container of the whole post, ready to be published. `rest` is its words and where it goes. */
export async function preparePost(sending: Sending, files: StandingFile[], rest: Record<string, string>): Promise<Container> {
  const [first] = files
  if (!first) return prepare(sending, { media_type: 'TEXT', ...rest }, false)
  if (files.length === 1) return prepare(sending, { ...mediaOf(first), ...rest }, first.video)
  // Several: each is a container of its own, and one more container names them all. One that fails leaves nothing published.
  const children: string[] = []
  for (const file of files) {
    const item = await prepare(sending, { ...mediaOf(file), is_carousel_item: 'true' }, file.video)
    if ('error' in item) return item
    children.push(item.id)
  }
  return prepare(sending, { media_type: 'CAROUSEL', children: children.join(','), ...rest }, files.some((file) => file.video))
}

/** One look at a container: whether the wait is over and with what problem, or what Threads says of it meanwhile. */
type Look = { over: true; problem: string | null } | { over: false; said: string }

function lookAt(state: ThreadsAnswer<ThreadsContainer>): Look {
  if (!state.ok) return { over: true, problem: `${refusal(state)} Nothing was published.` }
  const { status, error_message: message } = state.result
  if (status === 'FINISHED') return { over: true, problem: null }
  if (status === 'ERROR' || status === 'EXPIRED') return { over: true, problem: `Threads could not prepare the post (${message ?? status}). Nothing was published.` }
  if (status !== 'IN_PROGRESS') return { over: true, problem: `Threads answered with a state of the post this application does not know (${String(status)}). Nothing was published.` }
  return { over: false, said: message ? `IN_PROGRESS, ${message}` : 'IN_PROGRESS' }
}

/**
 * Waits until Threads says the container may be published; null when it may, the reason in words when it never will. Nothing is published either way.
 * A wait that runs out names the container and what Threads last said of it, so the cause can be looked up and asked of Meta.
 */
async function whenReady({ ctx, api }: Sending, containerId: string, patience: Patience): Promise<string | null> {
  let said = 'IN_PROGRESS'
  for (let count = 0; count < patience.looks; count += 1) {
    const look = lookAt(await api.get<ThreadsContainer>(containerId, { fields: 'status,error_message' }))
    if (look.over) return look.problem
    said = look.said
    await ctx.pause(patience.waitMs)
  }
  return `Threads was still preparing the post after ${patience.inWords} (container ${containerId}: ${said}). Nothing was published; send it again.`
}

/** The request that publishes. No answer to it, or an error of Threads' own side, leaves it unknown whether Threads made it. */
export async function publishContainer({ api, profile }: Sending, containerId: string): Promise<PublishOutcome> {
  let answer: ThreadsAnswer<{ id?: string }>
  try {
    answer = await api.post<{ id?: string }>(`${profile.id}/threads_publish`, { creation_id: containerId })
  } catch (error) {
    if (error instanceof HttpNoAnswerError) return { status: 'unknown', error: `Threads did not answer (${error.message}), so it is not known whether it was published.` }
    throw error
  }
  if (!answer.ok) {
    if (answer.status >= 500) return { status: 'unknown', error: `Threads answered with an error of its own (${answer.message}), so it is not known whether it was published.` }
    return failed(`${refusal(answer)} Nothing was sent.`)
  }
  const id = answer.result.id
  if (!id) return { status: 'unknown', error: 'Threads accepted it and returned no id, so it is not known whether it was published.' }
  return { status: 'confirmed', url: await addressOf(api, profile, id), externalId: externalIdOf(id) }
}

/** The address Threads gives the post or the reply; the profile's own address when Threads does not say. */
async function addressOf(api: ThreadsApi, profile: ThreadsProfile, id: string): Promise<string> {
  try {
    const made = await api.get<ThreadsMedia>(id, { fields: 'permalink' })
    if (made.ok && made.result.permalink) return made.result.permalink
  } catch (error) {
    // Published all the same.
    noteProblem('threads', 'The address of a published post could not be read', error)
  }
  return profileUrl(profile)
}
