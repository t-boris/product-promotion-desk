// The containers of an Instagram post. Instagram makes a post in two requests: a container that holds it, then the request that publishes the
// container (publishing.ts). Nothing here publishes anything.
import type { LocationOutcome } from '../../shared/post-location'
import { asSent, sentence, type PlacePlan } from '../place'
import type { InstagramSession } from './accounts'
import type { InstagramAnswer, InstagramContainer } from './api'
import type { FittingPost } from './post-form'
import { refusal, tokenRefused, type Refusal } from './refusals'

/** A container of a picture is asked every five seconds for a minute; one with a video every ten seconds for five minutes, the longest Meta's page says to ask. */
const CONTAINER_LOOKS = 12
const CONTAINER_WAIT_MS = 5_000
const VIDEO_LOOKS = 30
const VIDEO_WAIT_MS = 10_000

/** A container that may be published, or why there is none. */
export type MadeContainer = { id: string } | { error: string }

/** A file of the post on its public address. */
export interface AddressedFile {
  url: string
  video: boolean
}

type ContainerBody = Record<string, unknown>

/** A refusal of a container the place may have caused: not one that would refuse anything (the token, a request to wait), nor an error of Instagram's own side. */
const mayBeThePlace = (answer: Refusal): boolean => answer.status < 500 && answer.status !== 429 && !tokenRefused(answer)

/** Why a container in this state never will be published; null for one that is ready or still prepared. */
function deadEnd(container: InstagramContainer): string | null {
  const status = container.status_code
  if (status === 'FINISHED' || status === 'IN_PROGRESS') return null
  if (status === 'ERROR' || status === 'EXPIRED') return `Instagram could not prepare the post (${container.status ?? status}). Nothing was published.`
  return `Instagram answered with a state of the post this application does not know (${String(status)}). Nothing was published.`
}

/** Makes the containers of one post, and knows what became of the post's place. */
export class PostContainers {
  /** What is said of the place with the outcome; changed when Instagram refuses it. */
  location: LocationOutcome | undefined

  constructor(
    private readonly session: InstagramSession,
    private readonly plan: PlacePlan | null
  ) {
    this.location = asSent(plan)
  }

  /** A container without a place: an item of a carousel, or a Story. */
  async make(body: ContainerBody, video: boolean): Promise<MadeContainer> {
    return this.prepared(await this.ask(body), video)
  }

  /** The container that is published, which carries the post's place when its id is known. */
  async makePlaced(body: ContainerBody, video: boolean): Promise<MadeContainer> {
    const { plan } = this
    if (!plan?.id) return this.make(body, video)
    const container = await this.ask({ ...body, location_id: plan.id })
    if (container.ok || !mayBeThePlace(container)) return this.prepared(container, video)
    // Refused with the place: the same container is made once more without it, and the place is said not attached in Instagram's words
    // (DEC-001). Nothing goes out twice: a container is published only by the request that publishes it.
    this.location = { attached: false, place: plan.place, reason: `Instagram refused the post with this place: ${sentence(container.message)}` }
    return this.make(body, video)
  }

  private ask(body: ContainerBody): Promise<InstagramAnswer<{ id?: string }>> {
    return this.session.api.post<{ id?: string }>(`${this.session.profile.accountId}/media`, body)
  }

  private async prepared(container: InstagramAnswer<{ id?: string }>, video: boolean): Promise<MadeContainer> {
    if (!container.ok) return { error: `${refusal(container)} Nothing was sent.` }
    if (!container.result.id) return { error: 'Instagram took the post and returned no id for it. Nothing was published.' }
    const problem = await this.whenReady(container.result.id, video)
    return problem === null ? { id: container.result.id } : { error: problem }
  }

  /**
   * Waits until Instagram says the container may be published; null when it may, the reason in words when it never will. Nothing is published either way.
   * A wait that runs out names the container and what Instagram last said of it, so the cause can be looked up and asked of Meta.
   */
  private async whenReady(containerId: string, video: boolean): Promise<string | null> {
    const { ctx, api } = this.session
    const looks = video ? VIDEO_LOOKS : CONTAINER_LOOKS
    let said = 'IN_PROGRESS'
    for (let look = 0; look < looks; look += 1) {
      const state = await api.get<InstagramContainer>(containerId, { fields: 'status_code,status' })
      if (!state.ok) return `${refusal(state)} Nothing was published.`
      if (state.result.status_code === 'FINISHED') return null
      const problem = deadEnd(state.result)
      if (problem) return problem
      said = state.result.status ? `IN_PROGRESS, ${state.result.status}` : 'IN_PROGRESS'
      await ctx.pause(video ? VIDEO_WAIT_MS : CONTAINER_WAIT_MS)
    }
    return `Instagram was still preparing the post after ${video ? 'five minutes' : 'a minute'} (container ${containerId}: ${said}). Nothing was published; send it again.`
  }
}

const storyContainer = (containers: PostContainers, file: AddressedFile): Promise<MadeContainer> =>
  containers.make({ media_type: 'STORIES', ...(file.video ? { video_url: file.url } : { image_url: file.url }) }, file.video)

/** One video is a reel; `share_to_feed` keeps it in the profile's feed as well, where a post is expected. */
const singleContainer = (containers: PostContainers, post: FittingPost, file: AddressedFile): Promise<MadeContainer> =>
  file.video
    ? containers.makePlaced({ media_type: 'REELS', video_url: file.url, share_to_feed: true, ...post.cover, ...post.caption }, true)
    : containers.makePlaced({ image_url: file.url, ...post.caption, ...post.altText, ...post.userTags }, false)

/** Several files: each is a container of its own, and one more container names them all. One that fails leaves nothing published. */
async function carouselContainer(containers: PostContainers, post: FittingPost, files: AddressedFile[]): Promise<MadeContainer> {
  const children: string[] = []
  // The people are tagged once, on the first picture.
  const firstPicture = files.find((file) => !file.video)
  for (const file of files) {
    const item = file.video
      ? await containers.make({ media_type: 'VIDEO', video_url: file.url, is_carousel_item: true }, true)
      : await containers.make({ image_url: file.url, is_carousel_item: true, ...post.altText, ...(file === firstPicture ? post.userTags : {}) }, false)
    if ('error' in item) return item
    children.push(item.id)
  }
  return containers.makePlaced({ media_type: 'CAROUSEL', children: children.join(','), ...post.caption }, files.some((file) => file.video))
}

/** The container that holds the whole post, ready to be published. `files`: the post's files in their order, at least one. */
export function wholePost(containers: PostContainers, post: FittingPost, files: AddressedFile[]): Promise<MadeContainer> {
  const first = files[0] as AddressedFile
  if (post.story) return storyContainer(containers, first)
  return files.length === 1 ? singleContainer(containers, post, first) : carouselContainer(containers, post, files)
}
