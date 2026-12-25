// What the address of the Posts screen asks for: a new post from the Studio, the way back from a video, or one post to show. Each is answered
// once; the address then loses it, so that coming back to Posts does not do it again.

import { useEffect, useState } from 'react'
import { originOfAskedIdea, originOfSession, type PostOrigin, type StudioIdea, type StudioSessionDetail } from '../../../../shared/studio'
import type { Attachment, Channel, Id } from '../../../../shared/types'
import { useQuery, type Query } from '../../hooks'
import { postsCalendarAsked, postsHref, postsIdeaOf, postsPostOf, postsSessionOf, postsVideoOf } from '../../route'
import { keptPost, type KeptPost } from '../review/kept-post'
import { toAttachment } from '../review/PostEditorParts'
import { channelForVideo } from './post-channels'
import type { PostsData } from './usePostsData'
import type { Writing, WritingState } from './useWriting'

const forgetAsked = (): void => window.history.replaceState(null, '', postsHref())

function originFromSession(session: StudioSessionDetail | undefined, askedId: Id, productId: Id): PostOrigin | null {
  return session?.id === askedId && session.productId === productId ? originOfSession(session) : null
}

/** The idea with the session it was developed in; null until both answers are there (a session that could not be read does not hold the idea back). */
function originFromIdea(idea: StudioIdea | undefined, session: Query<StudioSessionDetail | null>, askedId: Id, productId: Id): PostOrigin | null {
  if (idea?.id !== askedId || idea.productId !== productId) return null
  return session.data !== undefined || session.error !== null ? originOfAskedIdea(idea, session.data ?? null) : null
}

/**
 * "Make a post" in the Studio lands here with the idea (or the session of the workbench) named in the address: the new-post form opens for
 * it, once. `asked` stays true until then.
 */
function useAskedOrigin(productId: Id, target: Channel | undefined, open: WritingState['open']): { asked: boolean; error: string | null } {
  const [askedIdea, setAskedIdea] = useState(() => postsIdeaOf(window.location.hash))
  const [askedSession, setAskedSession] = useState(() => postsSessionOf(window.location.hash))
  const ideaOnly = askedIdea !== null && askedSession === null
  const idea = useQuery('studio.ideas.get', { id: askedIdea ?? '' }, [], { skip: !ideaOnly })
  const session = useQuery('studio.sessions.get', { id: askedSession ?? '' }, [], { skip: askedSession === null })
  // An idea that was developed in the workbench brings its session with it: the post gets the session's material, its chosen angle and the angles
  // kept there, whichever of the two buttons was pressed. An idea nobody developed has none (the answer is null), and goes alone.
  const ideaSession = useQuery('studio.sessions.ofIdea', { ideaId: askedIdea ?? '' }, [], { skip: !ideaOnly })

  const originNow = (): PostOrigin | null => {
    if (askedSession !== null) return originFromSession(session.data, askedSession, productId)
    return askedIdea !== null ? originFromIdea(idea.data, ideaSession, askedIdea, productId) : null
  }
  const origin = originNow()
  const originKey = origin ? `${origin.ideaId}:${origin.sessionId}` : null
  useEffect(() => {
    if (!origin || !target) return
    open({ channelId: target.id, plannedAt: null, origin })
    setAskedIdea(null)
    setAskedSession(null)
    forgetAsked()
  }, [originKey, target?.id])

  const asked = askedIdea !== null || askedSession !== null
  return { asked, error: asked ? (askedSession !== null ? session.error : idea.error) : null }
}

/** The form and the video the address names; without them the post of the product that was left open, unless the address asks for something else. */
function askedVideoAtStart(productId: Id): { formKey: string | null; mediaId: Id | null } | null {
  const hash = window.location.hash
  const asked = postsVideoOf(hash)
  if (asked) return asked
  // Whichever way the owner comes back to Posts, what they wrote is still open; a link that asks for something else is answered first.
  const elsewhere = postsIdeaOf(hash) !== null || postsSessionOf(hash) !== null || postsPostOf(hash) !== null || postsCalendarAsked(hash)
  const left = elsewhere ? null : keptPost(productId)
  return left ? { formKey: left.key, mediaId: null } : null
}

/** The post as it was left, with the finished video when there is one; a video whose form is gone starts a new post on `freshId`. */
function writingWithVideo(kept: KeptPost | null, video: Attachment | null, freshId: Id): Writing {
  if (!kept) return { channelId: freshId, plannedAt: null, video: video ?? undefined }
  return { channelId: kept.channelId, plannedAt: kept.plannedAt, origin: kept.origin ?? undefined, kept, video: video ?? undefined }
}

/** Opens the post as it was left, a new post with the finished video, or both together; with neither there is nothing to open. */
function openLeftPost(kept: KeptPost | null, video: Attachment | null, freshId: Id, { open, setVideoPut }: Pick<WritingState, 'open' | 'setVideoPut'>): void {
  if (!kept && !video) return
  setVideoPut(kept !== null && video !== null)
  open(writingWithVideo(kept, video, freshId))
}

/**
 * A post left for the Studio, where its video is made, opens again as it was; the video's page also names the finished video, for that post or
 * a new one. The error is of reading that video.
 */
function useAskedVideo(productId: Id, channels: Channel[], target: Channel | undefined, writer: WritingState): string | null {
  const [asked, setAsked] = useState(() => askedVideoAtStart(productId))
  const mediaId = asked?.mediaId
  const media = useQuery('media.item', { id: mediaId ?? '' }, [], { skip: !mediaId })
  const reading = !!mediaId && media.data === undefined && !media.error
  useEffect(() => {
    if (!asked || !target || reading) return
    const kept = asked.formKey ? keptPost(productId, asked.formKey) : null
    const video = media.data?.productId === productId ? toAttachment(media.data) : null
    // The form is gone after a restart of the application: the video still starts a new post, on a channel that shows videos when there is one.
    openLeftPost(kept, video, channelForVideo(channels, target).id, writer)
    setAsked(null)
    forgetAsked()
  }, [asked, media.data, media.error, target?.id])
  return asked !== null ? media.error : null
}

/** An idea's "post made" link names the post: it is shown, wherever the filters were. */
function useAskedPost({ rows, complete }: Pick<PostsData, 'rows' | 'complete'>, show: (id: Id) => void): void {
  const [asked, setAsked] = useState(() => postsPostOf(window.location.hash))
  useEffect(() => {
    if (asked === null || !complete) return
    const row = rows.find((r) => r.id === asked || r.cards.some((card) => card.opportunity.id === asked))
    if (row) show(row.id)
    setAsked(null)
    forgetAsked()
  }, [asked, rows, complete])
}

/** Does what the address asks for, and says why it could not be read: the idea or the session first, else the video. */
export function useAskedPosts({ productId, data, target, writer, show }: { productId: Id; data: PostsData; /** The channel a new post goes to. */ target: Channel | undefined; writer: WritingState; show: (id: Id) => void }): string | null {
  const origin = useAskedOrigin(productId, target, writer.open)
  const videoError = useAskedVideo(productId, data.channels, target, writer)
  useAskedPost(data, show)
  return origin.asked ? origin.error : videoError
}
