// What a channel that is a Facebook Page can do with the token of its account: whether the token is of this very Page, and what was tried with it.
import { keyPlaceMismatch } from '../../shared/key-place'
import type { Capability, CapabilityKey, CapabilityStatus } from '../../shared/types'
import { COMMENT_FIELDS, POST_FIELDS, refusal } from './answers'
import type { GraphAnswer, GraphApi, GraphComment, GraphList, GraphPage, GraphPost } from './api'
import { pageAddress, pageOf, sameName } from './page-address'

type Say = (key: CapabilityKey, status: CapabilityStatus, detail: string) => Capability

const OFFERED: CapabilityKey[] = ['read_posts', 'read_comments', 'detect_changes', 'publish_post', 'publish_reply', 'verify_send', 'metrics']

/** Capabilities as they were found at one moment. */
export const foundAt = (checkedAt: string): Say => (key, status, detail) => ({ key, status, detail, checkedAt })

/** What a Page's API has no place for: said, not left out, so the channel's card shows it. */
const notOffered = (say: Say): Capability[] => [
  say('membership', 'unavailable', 'A Page is not joined: the token is its own.'),
  say('read_inbox', 'unavailable', 'Comments arrive as comments of the Page\'s posts.')
]

/** Nothing works until the owner does what `detail` says. */
export const needsUser = (say: Say, detail: string): Capability[] => OFFERED.map((key) => say(key, 'needs_user', detail)).concat(notOffered(say))

/** Why the Page of the token is not, or may not be, the Page the channel's address names; null when it is the same. */
export function pageDoubt(channelUrl: string, page: GraphPage): string | null {
  const name = page.name ?? page.id
  // The channel's address says which Page was meant (its short name is the platform's own form of it, "@name").
  const wanted = pageOf(channelUrl) ?? ''
  const byNumber = /^\d+$/.test(wanted)
  const same = byNumber ? wanted === page.id : page.username !== undefined && sameName(wanted, page.username)
  if (same) return null
  const own = pageAddress(page)
  // A newer Page has two numbers: the one in its address (profile.php?id=…) and the one Facebook's API knows it by, and the API cannot look up
  // the first. A different number is therefore no proof of another Page; only the owner can say, by taking the Page's own address.
  if (byNumber) {
    return `Facebook names the Page of this token “${name}” (${own}) and cannot say whether ${channelUrl} is the same Page: a newer Page has two numbers, and Facebook gives only one of them. If it is the same Page, press “Use the account's address” beside the channel's address.`
  }
  return keyPlaceMismatch({ platformLabel: 'Facebook', noun: 'Page', name: `“${name}”`, own, address: channelUrl })
}

/** What reading the comments of the newest post showed; `comments` is null when the Page has no post to try it on. */
function commentsRead(comments: GraphAnswer<GraphList<GraphComment>> | null): [CapabilityStatus, string] {
  if (!comments) return ['needs_check', 'The Page has no post yet, so reading comments was not tried.']
  if (!comments.ok) return ['needs_user', refusal(comments)]
  return ['verified', 'Comments under the Page\'s posts are read from Facebook. The name of a commenter needs the permission pages_read_user_content.']
}

/** Reads one post of the Page and its comments, and says what works. */
export async function tryPage(api: GraphApi, page: GraphPage, say: Say): Promise<Capability[]> {
  const name = page.name ?? page.id
  const feed = await api.get<GraphList<GraphPost>>(`${page.id}/feed`, { fields: POST_FIELDS, limit: '1' })
  const newest = feed.ok ? feed.result.data?.[0] : undefined
  const comments = newest ? await api.get<GraphList<GraphComment>>(`${newest.id}/comments`, { fields: COMMENT_FIELDS, filter: 'stream', limit: '1' }) : null
  const reads: [CapabilityStatus, string] = feed.ok ? ['verified', `The posts of the Page “${name}” are read from Facebook.`] : ['needs_user', refusal(feed)]
  const talks = feed.ok ? commentsRead(comments) : reads
  return [
    say('read_posts', ...reads),
    say('read_comments', ...talks),
    say('detect_changes', ...reads),
    say('publish_post', 'verified', `Posts go out as the Page “${name}”: words, a link, photos, or one video (Facebook publishes a video once it has processed it, which can take minutes; a post with a video and a time goes out from this application at that time, with this Mac on; the video goes out as a Reel when you choose “Reel” on the post). A post with a time a quarter of an hour or more ahead is given to Facebook, which publishes it at that time even with this Mac off. It needs the permission pages_manage_posts. Until the app is published (“Go live”), only the people of the app see them.`),
    say('publish_reply', 'verified', 'A reply goes under the comment or the post, as the Page. It needs the permission pages_manage_engagement.'),
    say('verify_send', 'verified', 'Facebook returns the post or the comment it made.'),
    say('metrics', 'verified', 'The number of followers; under each post, reactions, comments and views. Facebook gives views only with the permission read_insights, and only for a Page with 100 or more likes.'),
    ...notOffered(say)
  ]
}
