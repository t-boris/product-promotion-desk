// Whether this application can send a post as it is: what the way it publishes (a connector, a platform's API, the AI browser) cannot carry,
// and what the send costs.

import { formOf, kindsOf, platformLabel } from './platform-forms'
import type { RenderedPost } from './post-format'
import { NUMBERS_WINDOW_MS } from './post-numbers'
import { isVideoMime } from './types'

/** How this application can publish, as far as it decides what a post may hold: the AI browser carries pictures to any platform, and only on a send the owner presses (DEC-031). */
export interface SendWays {
  aiBrowser: boolean
  /** The AI browser is chosen, and this send is one it never carries: one on an automatic rule's approval, or an automatic one the owner gave no time. */
  unattended?: boolean
  /**
   * The channel is one the application does not read (Instagram, Facebook, Threads...): no connector can post to it, so the AI browser is its
   * only way and needs no switch in the settings (DEC-035). Everything else about it is as for any AI-browser send.
   */
  noConnector?: boolean
  /** The channel works through its platform's own API (DEC-055): its connector carries every send, pictures and video included, and the AI browser is never used. */
  api?: boolean
  /** The channel's connector publishes a video as a Reel when the owner chooses so on the post (a Facebook Page through its API). */
  reels?: boolean
  /** The channel's connector gives the platform the cover the owner chose for a post's video (a moment of it, or the frame as a picture). */
  videoCover?: boolean
  /** The channel's connector supports Instagram API publishing options: Stories, picture alt text, and people tags (DEC-097). */
  instagramMedia?: boolean
  /** The owner's place for files on a public address is set up (DEC-081): a platform whose API takes a picture only from an address gets it from there. */
  publicFiles?: boolean
  /** The AI browser would carry this send, but the selected engine cannot work the browser: why, in words (only for a channel with no connector). */
  engineProblem?: string
}

const UNATTENDED_MESSAGE =
  'This is an automatic send, and the AI browser carries only what you send yourself, with a press or with a time you set: press Send on it, or use “Copy post” and publish it by hand. Nothing was sent.'

/**
 * Why a send to a channel that no connector can post to cannot go by the AI browser right now, when it is something other than the post that
 * stops it: the selected engine (it cannot work the browser), or a send that is scheduled or automatic (DEC-035). It is the
 * same for every kind of draft, an older one too: the form of the post is no part of it. Null when nothing stops it, and for a channel a
 * connector can post to.
 */
export function noConnectorProblem(ways: SendWays): string | null {
  if (!ways.noConnector || ways.aiBrowser) return null
  if (ways.engineProblem) return ways.engineProblem
  return ways.unattended ? UNATTENDED_MESSAGE : null
}

/** "$0.015", "$0.20": a price below a dollar as a price list writes it. */
const usd = (amount: number): string => '$' + amount.toFixed(3).replace(/(\.\d\d)0$/, '$1')

/**
 * What the platform charges the owner's developer app for this send, said before the approval; null when the send costs nothing (every platform
 * but X, and X in the browser). A post with an address in it costs more on X, so the line says which of the two prices this post has; an
 * answer to a reply has one price, with an address or without.
 */
export function sendPriceNote(platform: string, rendered: Pick<RenderedPost, 'text' | 'link'>, ways: SendWays, kind: 'post' | 'reply' = 'post'): string | null {
  const price = formOf(platform).apiPrice
  if (!ways.api || !price) return null
  const label = platformLabel(platform)
  if (kind === 'reply') return `${label} charges your developer app about ${usd(price.reply)} for this answer. This is ${label}'s price list of ${price.asOf}; today's prices are in its Developer Console.`
  const linked = Boolean(rendered.link) || /https?:\/\/\S+/i.test(rendered.text)
  const what = linked ? `about ${usd(price.withLink)} for this post, because it has a link (${usd(price.post)} without one)` : `about ${usd(price.post)} for this post (${usd(price.withLink)} if it had a link)`
  // The numbers under a sent post are read for a month, and the platform charges a post once for each day it is read.
  const days = Math.round(NUMBERS_WINDOW_MS / 86_400_000)
  const numbers = `about ${usd(price.numbersADay)} on each day its numbers are read: ${days} days after it goes out, about ${usd(price.numbersADay * days)}`
  return `${label} charges your developer app ${what}, and ${numbers}. This is ${label}'s price list of ${price.asOf}; today's prices are in its Developer Console.`
}

/** What the Reddit publisher refuses, said before the owner approves rather than after the send fails. */
function redditProblems(rendered: RenderedPost): string[] {
  const problems: string[] = []
  if (!rendered.title?.trim()) problems.push('A Reddit post needs a title.')
  if (rendered.link && rendered.text.trim()) problems.push('A Reddit post is a link or a text, not both: leave the link out, or the words (put the link in the words).')
  if (rendered.link && !/^https?:\/\//i.test(rendered.link)) problems.push('The link must start with http:// or https://.')
  return problems
}

/** Through its API a platform may take fewer words with a picture or a video than in a post of words alone. */
function apiCaptionProblem(platform: string, rendered: RenderedPost): string | null {
  const limit = formOf(platform).apiCaptionLimit
  const length = [...rendered.text].length
  if (limit === undefined || rendered.attachments.length === 0 || length <= limit) return null
  return `${platformLabel(platform)} takes at most ${limit.toLocaleString('en-US')} characters with a picture or a video; this post has ${length.toLocaleString('en-US')}. Shorten the words, or send them without the picture.`
}

/** A platform that takes a picture or a video only from an address on the internet gets it through the owner's place for files, once one is set up (DEC-081). */
function filePlaceProblem(platform: string, rendered: RenderedPost, ways: SendWays): string | null {
  const form = formOf(platform)
  const { pictures, videos } = kindsOf(rendered.attachments)
  const viaPlace = (form.apiPictures === 'public_address' && pictures > 0) || (form.apiVideos === 'public_address' && videos > 0)
  if (!viaPlace || ways.publicFiles) return null
  return `${platformLabel(platform)} takes a picture or a video through its API only from an address on the internet. Set up “A place for files” in Settings (a storage bucket of your own), or take it off the post, or publish the post on ${platformLabel(platform)} yourself.`
}

/** A picture that is neither a JPEG nor a PNG (of which the application makes a JPEG copy), where the API takes JPEG files only. */
function apiPictureKindProblem(platform: string, rendered: RenderedPost): string | null {
  if (formOf(platform).apiPictureKind !== 'jpeg') return null
  const other = rendered.attachments.find((a) => !isVideoMime(a.mime) && a.mime !== 'image/jpeg' && a.mime !== 'image/png')
  if (!other) return null
  return `${platformLabel(platform)} takes a picture through its API only as a JPEG file. The application makes one from a PNG by itself, and “${other.name}” is neither. Save it as JPEG or PNG and put that one on the post, or publish the post on ${platformLabel(platform)} yourself.`
}

/** What the platform's own API does not take of this post. */
function apiProblems(platform: string, rendered: RenderedPost, ways: SendWays): string[] {
  const form = formOf(platform)
  const label = platformLabel(platform)
  const { pictures, videos } = kindsOf(rendered.attachments)
  const problems = [
    apiCaptionProblem(platform, rendered),
    form.apiVideos === 'none' && videos > 0 ? `A video is not sent to ${label} through its API by this application. Take the video off, or publish it on ${label} yourself.` : null,
    filePlaceProblem(platform, rendered, ways),
    form.apiOneKind && videos > 0 && pictures > 0 ? `${label} takes pictures or one video in a post through its API, not both. Take one of them off, or publish the post on ${label} yourself.` : null,
    apiPictureKindProblem(platform, rendered)
  ]
  return problems.filter((problem) => problem !== null)
}

/** What Reddit's connector says of pictures it cannot carry: it posts one picture by itself, without words. */
function redditPictureProblem(rendered: RenderedPost): string | null {
  const count = rendered.attachments.length
  if (count > 1) return `From this application Reddit takes one picture as a post by itself; this post has ${count}. The AI browser can send more: choose it in the settings and press Send yourself.`
  if (!rendered.text.trim() && !rendered.link) return null
  return 'From this application Reddit takes a picture only as a post by itself, without text or a link. Choose the AI browser in the settings and press Send yourself, or use “Copy post” and publish it by hand, or post the words without the picture.'
}

/** What the connector cannot carry: a video anywhere; more than one picture, or a picture with words, on Reddit; any picture elsewhere. */
function connectorCannotCarry(platform: string, rendered: RenderedPost): boolean {
  if (platform !== 'reddit' || kindsOf(rendered.attachments).videos > 0) return true
  return rendered.attachments.length > 1 || rendered.text.trim() !== '' || rendered.link !== null
}

/** Why the pictures or the video of a post do not go out when neither the AI browser nor the platform's API carries this send. */
function attachmentProblem(platform: string, rendered: RenderedPost, ways: SendWays): string | null {
  const label = platformLabel(platform)
  // A video is carried by the AI browser only: no connector of this application uploads one.
  const hasVideo = kindsOf(rendered.attachments).videos > 0
  const things = hasVideo ? 'Videos' : 'Pictures'
  if (ways.noConnector) {
    // Said by `noConnectorProblem` when it is the engine or an unattended send; otherwise the AI browser is simply not there (a build without it).
    if (ways.engineProblem || ways.unattended) return null
    return `${things} go to ${label} only through the AI browser, on a send of your own (a press of Send, or a time you set). It is not available in this build: use “Copy post” and publish it by hand.`
  }
  // The AI browser is chosen, but this send is one it never carries: the owner presses Send, or publishes by hand.
  if (ways.unattended && connectorCannotCarry(platform, rendered)) return UNATTENDED_MESSAGE
  if (platform === 'reddit' && !hasVideo) return redditPictureProblem(rendered)
  return `${things} go to ${label} only through the AI browser, on a send of your own (a press of Send, or a time you set): choose it in the settings and send this by hand, or use “Copy post” and publish it by hand.`
}

/**
 * Why a markdown post cannot be sent from this application as it is, in words: what the platform cannot take (`problems` of the render) and
 * what the way the application publishes cannot carry. Through the connector a picture goes out only as a Reddit post by itself; through the
 * AI browser (`ways.aiBrowser`: chosen in the settings, the engine drives the account's own browser, and the owner presses Send) a picture
 * goes to any platform that takes one, and is limited by what the platform takes. The owner can always copy the post and publish it by hand.
 * Older drafts are not judged here: their connectors check them when they send.
 */
export function sendProblems(platform: string, rendered: RenderedPost, ways: SendWays = { aiBrowser: false }): string[] {
  const problems = [...rendered.problems]
  if (platform === 'reddit') problems.push(...redditProblems(rendered))
  // A channel no connector can post to has the AI browser as its only way: what stops it is said whatever the post holds (DEC-035).
  const stopped = noConnectorProblem(ways)
  if (stopped) problems.push(stopped)
  if (ways.api) problems.push(...apiProblems(platform, rendered, ways))
  else if (rendered.attachments.length > 0 && !ways.aiBrowser) {
    const notCarried = attachmentProblem(platform, rendered, ways)
    if (notCarried) problems.push(notCarried)
  }
  return problems
}
