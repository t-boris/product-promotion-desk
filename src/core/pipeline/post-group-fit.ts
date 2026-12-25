// Whether a post fits a channel as it is, in words the owner reads: what the platform refuses, what stops the channel now, and what a platform takes.
// A rule, not the AI: the limits of a platform are facts.

import { channelDisplayName } from '../../shared/channel-name'
import { carouselRule, deadAddressNote, formOf, judgedForFit, kindsOf, platformLabel, renderForPlatform, type PostContent, type SendWays } from '../../shared/post-format'
import type { Channel, GroupChannelOption, Id } from '../../shared/types'
import type { Core } from '../core'
import { sendFitProblems, sendWays } from './send-ways'

const NOT_PUBLISHABLE = ['unavailable', 'restricted']
const BLOCKS_A_SEND = ['unavailable', 'restricted', 'needs_user']
/** A platform with a limit above this has none worth telling the AI (Reddit's 40,000 is not a limit a post is shortened for). */
export const WISH_LIMIT_MAX = 5000

/** Why the channel can never carry a post (its publishing is unavailable or restricted): the status, or null when it can. */
export function publishingBarred(channel: Channel): string | null {
  const publish = channel.capabilities.find((c) => c.key === 'publish_post')
  return publish && NOT_PUBLISHABLE.includes(publish.status) ? publish.status : null
}

/**
 * What the platform will refuse about this post as it is: for a post written in the editor, what the approval refuses (limits, pictures, the
 * ways to carry them); for an older one the approval checks nothing, but a text longer than the platform takes is still said.
 */
export function fitProblems(core: Core, platform: string, content: PostContent, ways: SendWays): string[] {
  if (judgedForFit(content)) return sendFitProblems(core, content, platform, ways)
  const rendered = renderForPlatform(content, platform)
  const limit = formOf(platform).textLimit
  return limit !== null && rendered.text.length > limit ? [`the text is longer than ${platformLabel(platform)} takes (${rendered.text.length} of ${limit} characters).`] : []
}

/** What stops a send on this channel now, whatever the post is. */
export function availabilityProblem(channel: Channel, accountStatus: string): string | null {
  if (channel.status === 'paused') return 'The channel is paused.'
  if (channel.status === 'setup') return 'The channel is not set up yet.'
  if (accountStatus !== 'ready') return 'The account is not signed in.'
  const publish = channel.capabilities.find((c) => c.key === 'publish_post')
  if (publish && BLOCKS_A_SEND.includes(publish.status)) return `Posting is ${publish.status} here${publish.detail ? `: ${publish.detail}` : ''}.`
  return null
}

/** Why a platform that must have a picture takes this post, or what the post lacks for it. */
function pictureNeed(label: string, pictures: number, carriesVideo: boolean): string {
  return carriesVideo ? `${label} takes it with its video.` : `${label} needs a picture, and this post has ${pictures === 1 ? 'one' : pictures}.`
}

const videosInWords = (videos: number): string => (videos === 1 ? 'one' : videos === 0 ? 'none' : String(videos))

/** What is said of a post that fits: how it is taken there. */
function fitReason(platform: string, text: string, content: PostContent): string {
  const form = formOf(platform)
  const label = platformLabel(platform)
  const { pictures, videos } = kindsOf(content.attachments)
  if (form.videos === 'required') return `${label} needs a video, and this post has ${videosInWords(videos)}.`
  // A carousel that fits is told as the platform shows it (a swipe, or photos laid out together): the same line the form and the preview say.
  if (content.postType === 'quick' && pictures > 1 && videos === 0) return carouselRule(platform, pictures).line
  if (form.pictures === 'required') return pictureNeed(label, pictures, videos > 0 && form.videos !== 'none')
  if (form.textLimit !== null && form.textLimit <= WISH_LIMIT_MAX) return `${text.length} of ${form.textLimit} characters.`
  return `${label} takes it as written.`
}

/** Whether the post fits the channel as it is, and the line that says so on the channel's row. */
function judge(core: Core, channel: Channel, accountStatus: string, own: PostContent): { fits: boolean; reason: string } {
  const rendered = renderForPlatform(own, channel.platform)
  const problems = fitProblems(core, channel.platform, own, sendWays(core, undefined, channel))
  const unavailable = availabilityProblem(channel, accountStatus)
  if (problems.length > 0 || unavailable !== null) return { fits: false, reason: unavailable ?? problems[0] ?? '' }
  // An address the platform will not open is what the owner must hear on that row, before what it takes.
  return { fits: true, reason: deadAddressNote(channel.platform, own.text) ?? fitReason(channel.platform, rendered.text, own) }
}

/** The row of one channel the post could go to. `own`: the post as this channel's version will be written, with its link. */
export function channelOption(core: Core, channel: Channel, own: PostContent, chosen: readonly Id[]): GroupChannelOption {
  const account = core.repos.account(channel.accountId)
  const { fits, reason } = judge(core, channel, account.status, own)
  return {
    channelId: channel.id,
    platform: channel.platform,
    target: channelDisplayName(channel),
    accountLabel: account.label,
    accountName: account.identity?.trim() || account.label,
    link: own.link,
    fits,
    reason,
    suggested: fits && !chosen.includes(channel.id)
  }
}
