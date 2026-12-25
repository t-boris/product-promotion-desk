// What a Threads profile's token allows, asked from Threads and said on the channel's card.
import type { Capability, CapabilityKey, CapabilityStatus } from '../../shared/types'
import { nameOf } from './address'
import { POST_FIELDS, REPLY_FIELDS, type ThreadsAnswer, type ThreadsApi, type ThreadsList, type ThreadsMedia, type ThreadsProfile } from './api'
import { refusal } from './refusal'

type CapabilityMaker = (key: CapabilityKey, status: CapabilityStatus, detail: string) => Capability
type Finding = [CapabilityStatus, string]

export const capabilityAt =
  (checkedAt: string): CapabilityMaker =>
  (key, status, detail) => ({ key, status, detail, checkedAt })

/** The same answer for everything the token would allow: nothing could be tried. */
export function sameForAll(cap: CapabilityMaker, status: CapabilityStatus, detail: string): Capability[] {
  const keys: CapabilityKey[] = ['read_posts', 'read_comments', 'detect_changes', 'publish_post', 'publish_reply', 'verify_send', 'metrics']
  return keys.map((key) => cap(key, status, detail)).concat(notOffered(cap))
}

type Listed = ThreadsAnswer<ThreadsList<ThreadsMedia>>

/** `talk` is the answer about the newest post's replies; null when the profile has no post to ask about. */
function readingReplies(feed: Listed, talk: Listed | null): Finding {
  if (!feed.ok) return ['needs_user', refusal(feed)]
  if (!talk) return ['needs_check', 'The profile has no post yet, so reading replies was not tried.']
  if (!talk.ok) return ['needs_user', `${refusal(talk)} Reading replies needs the permission threads_read_replies.`]
  return ['verified', 'Replies under the profile\'s posts are read from Threads. It needs the permission threads_read_replies.']
}

/** Tries the readings on the profile's newest post. Nothing is published to find out. */
export async function assessProfile(api: ThreadsApi, profile: ThreadsProfile, cap: CapabilityMaker): Promise<Capability[]> {
  const name = nameOf(profile)
  const feed = await api.get<ThreadsList<ThreadsMedia>>(`${profile.id}/threads`, { fields: POST_FIELDS, limit: '1' })
  const newest = feed.ok ? (feed.result.data ?? [])[0] : undefined
  const talk = newest ? await api.get<ThreadsList<ThreadsMedia>>(`${newest.id}/conversation`, { fields: REPLY_FIELDS, reverse: 'false' }) : null
  const reads: Finding = feed.ok ? ['verified', `The posts of ${name} are read from Threads.`] : ['needs_user', refusal(feed)]
  return [
    cap('read_posts', ...reads),
    cap('read_comments', ...readingReplies(feed, talk)),
    cap('detect_changes', ...reads),
    cap('publish_post', 'verified', `Posts go out as ${name}: words, a link in the words, a topic. A picture or a video goes through your place for files (Settings): Threads takes one only from an address on the internet. It needs the permission threads_content_publish. Until the app is published in Meta's dashboard (“Go live”), only the people of the app may see what it posts.`),
    cap('publish_reply', 'verified', 'A reply goes under the post or the reply, as the profile. It needs the permission threads_manage_replies.'),
    cap('verify_send', 'verified', 'Threads returns the post or the reply it made.'),
    cap('metrics', 'verified', 'The number of followers; under each post, likes, replies and views. It needs the permission threads_manage_insights.'),
    ...notOffered(cap)
  ]
}

/** What the Threads API has no place for here: said, not left out, so the channel's card shows it. */
function notOffered(cap: CapabilityMaker): Capability[] {
  return [cap('membership', 'unavailable', 'A profile is not joined: the token is its own.'), cap('read_inbox', 'unavailable', 'Replies arrive as replies under the profile\'s posts.')]
}
