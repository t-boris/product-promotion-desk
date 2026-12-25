// What a channel worked through the Instagram API can do, as its card says it: from what Instagram answered when it was tried.
import type { Capability, CapabilityKey, CapabilityStatus } from '../../shared/types'
import type { InstagramAnswer, InstagramComment, InstagramList, InstagramMedia } from './api'
import { MOST_COMMENTS } from './conversations'
import { MOST_FILES } from './post-form'
import { refusal } from './refusals'

type Finding = [status: CapabilityStatus, detail: string]
type MakeCapability = (key: CapabilityKey, ...finding: Finding) => Capability

const TRIED: CapabilityKey[] = ['read_posts', 'read_comments', 'detect_changes', 'publish_post', 'publish_reply', 'verify_send', 'metrics']

const checkedAtTime =
  (checkedAt: string): MakeCapability =>
  (key, status, detail) => ({ key, status, detail, checkedAt })

/** What the Instagram API has no place for here: said, not left out, so the channel's card shows it. */
function notOffered(cap: MakeCapability): Capability[] {
  return [cap('membership', 'unavailable', 'A profile is not joined: the token is its own.'), cap('read_inbox', 'unavailable', 'Comments arrive under the account\'s posts; direct messages are not read.')]
}

/** Nothing could be tried: the owner has something to do first. */
export function allNeedUser(checkedAt: string, detail: string): Capability[] {
  const cap = checkedAtTime(checkedAt)
  return TRIED.map((key) => cap(key, 'needs_user', detail)).concat(notOffered(cap))
}

/** What was asked of Instagram for the card. `talk`: the comments of the newest post, null when they were not asked. */
export interface Tried {
  /** How the account is named in the words. */
  name: string
  /** Whether the token is one of Unified Login, whose permissions have other names. */
  unified: boolean
  feed: InstagramAnswer<InstagramList<InstagramMedia>>
  talk: InstagramAnswer<InstagramList<InstagramComment>> | null
}

function readingComments({ feed, talk }: Tried, permission: string): Finding {
  if (!feed.ok) return ['needs_user', refusal(feed)]
  if (!talk) return ['needs_check', 'The account has no post yet, so reading comments was not tried.']
  if (!talk.ok) return ['needs_user', `${refusal(talk)} Reading comments needs the permission ${permission}.`]
  return ['verified', `Comments under the account's posts are read from Instagram: the ${MOST_COMMENTS} newest of each post, with their replies. It needs the permission ${permission}.`]
}

export function capabilitiesOf(checkedAt: string, tried: Tried): Capability[] {
  const { name, unified, feed } = tried
  const cap = checkedAtTime(checkedAt)
  const scope = (suffix: string): string => (unified ? `instagram_${suffix}` : `instagram_business_${suffix}`)
  const reads: Finding = !feed.ok ? ['needs_user', refusal(feed)] : ['verified', `The posts of ${name} are read from Instagram.`]
  return [
    cap('read_posts', ...reads),
    cap('read_comments', ...readingComments(tried, scope('manage_comments'))),
    cap('detect_changes', ...reads),
    cap(
      'publish_post',
      'verified',
      `Posts go out as ${name}: one picture, one video (a reel, shown in the feed as well), a 24-hour Story (one picture or video), or up to ${MOST_FILES} items in a carousel, with optional caption, picture alt text and people tags. Every file goes through your place for files (Settings): Instagram takes one only from an address on the internet, and a picture only as JPEG, so the application sends a JPEG copy of a PNG. It needs the permission ${scope('content_publish')}. Until the app is published in Meta's dashboard (“Go live”), only the people of the app may see what it posts.`
    ),
    cap('publish_reply', 'verified', `A reply goes under a comment, and a comment under the account's own post, as the account. It needs the permission ${scope('manage_comments')}.`),
    cap('verify_send', 'verified', 'Instagram returns the post or the comment it made.'),
    cap('metrics', 'verified', `The number of followers; under each post, likes and comments, and views with the permission ${scope('manage_insights')} (Instagram counts them with a delay of up to two days).`),
    ...notOffered(cap)
  ]
}
