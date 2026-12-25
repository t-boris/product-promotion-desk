// What each platform's form of a post shows and holds: its limits, the pictures and videos it takes, and where a link goes. One table for the
// screen, the checks before approval and the words the AI is given.

import { isVideoMime, type Attachment } from './types'

export interface PlatformForm {
  /** What the platform shows: `markdown` (Reddit) or plain text only. */
  format: 'markdown' | 'plain'
  /** Whether the platform has a title above the text. */
  hasTitle: boolean
  titleLimit: number | null
  textLimit: number | null
  /** How many characters the platform's API takes as the words under a picture or a video, when that is less than `textLimit` (Telegram). */
  apiCaptionLimit?: number
  /** `none`: the platform takes a video, but this application's API connector of it carries none (a Facebook Page). */
  /** `public_address`: the platform's API takes a video only from an address on the internet, so it goes through the owner's place for files (Threads, DEC-081). */
  apiVideos?: 'none' | 'public_address'
  /** `public_address`: the same for a picture. */
  apiPictures?: 'public_address'
  /**
   * What the platform charges the owner's developer app, in US dollars, and the day of that price list (X): for a post made through its API,
   * for one with a link, for an answer to a reply, and for a post on each day its numbers are read.
   */
  apiPrice?: { post: number; withLink: number; reply: number; numbersADay: number; asOf: string }
  /** Through its API a post of the platform holds pictures or one video, never both (LinkedIn). */
  apiOneKind?: true
  /** `jpeg`: through its API the platform takes a picture only as a JPEG file (Instagram); the application sends a JPEG copy of a PNG by itself. */
  apiPictureKind?: 'jpeg'
  /** `required`: a post without a picture is refused by the platform (Instagram). A video can stand in for the picture where the platform takes one (`videos` is not `none`). */
  pictures: 'none' | 'optional' | 'required'
  maxPictures: number
  /**
   * What a post with several pictures becomes there. `swiped`: a carousel, one picture at a time, the reader swipes (Instagram, Threads).
   * `together`: one post that shows the pictures side by side as a set, and the reader opens them one by one (Facebook, X, LinkedIn, a Telegram
   * album). Left out: the platform takes several pictures and this application does not say how it lays them out.
   */
  severalPictures?: 'swiped' | 'together'
  /** `none`: the platform takes no video with a post; `required`: a post without a video is refused (TikTok, YouTube). */
  videos: 'none' | 'optional' | 'required'
  /** A post carries one video, and a video goes alone: pictures and a video are not mixed in one post. */
  maxVideos: number
  /**
   * Where a draft's link goes. `field`: the platform's form has a field for it (Reddit), and a site that is not listed is taken to have one.
   * `in_text`: no field, but a link in the text works: it is the last paragraph of the text. `in_bio`: no field, and a link in the text does
   * not work either (Instagram does not make a caption's link clickable): the address is not sent, the caption ends with "Link in bio" instead
   * and the link lives in the account's profile (DEC-036, changed by DEC-044).
   */
  link: 'field' | 'in_text' | 'in_bio'
  /** `field`: the composer has a field for one topic the post is filed under (Threads). Left out: the platform has none. */
  topic?: 'field'
}

const OTHER: PlatformForm = { format: 'plain', hasTitle: false, titleLimit: null, textLimit: null, pictures: 'optional', maxPictures: 10, videos: 'optional', maxVideos: 1, link: 'field' }

/** What each platform of the application shows and holds. Limits are the platforms' published ones; a site that is not listed has none. */
export const PLATFORM_FORMS: Record<string, PlatformForm> = {
  reddit: { format: 'markdown', hasTitle: true, titleLimit: 300, textLimit: 40_000, pictures: 'optional', maxPictures: 20, videos: 'optional', maxVideos: 1, link: 'field' },
  instagram: { format: 'plain', hasTitle: false, titleLimit: null, textLimit: 2_200, apiVideos: 'public_address', apiPictures: 'public_address', apiPictureKind: 'jpeg', pictures: 'required', maxPictures: 10, severalPictures: 'swiped', videos: 'optional', maxVideos: 1, link: 'in_bio' },
  facebook: { format: 'plain', hasTitle: false, titleLimit: null, textLimit: 63_206, apiOneKind: true, pictures: 'optional', maxPictures: 10, severalPictures: 'together', videos: 'optional', maxVideos: 1, link: 'in_text' },
  threads: { format: 'plain', hasTitle: false, titleLimit: null, textLimit: 500, apiVideos: 'public_address', apiPictures: 'public_address', pictures: 'optional', maxPictures: 10, severalPictures: 'swiped', videos: 'optional', maxVideos: 1, link: 'in_text', topic: 'field' },
  x: { format: 'plain', hasTitle: false, titleLimit: null, textLimit: 280, apiOneKind: true, apiPrice: { post: 0.015, withLink: 0.2, reply: 0.01, numbersADay: 0.001, asOf: '28 November 2026' }, pictures: 'optional', maxPictures: 4, severalPictures: 'together', videos: 'optional', maxVideos: 1, link: 'in_text' },
  linkedin: { format: 'plain', hasTitle: false, titleLimit: null, textLimit: 3_000, apiOneKind: true, pictures: 'optional', maxPictures: 9, severalPictures: 'together', videos: 'optional', maxVideos: 1, link: 'in_text' },
  telegram: { format: 'plain', hasTitle: false, titleLimit: null, textLimit: 4_096, apiCaptionLimit: 1_024, pictures: 'optional', maxPictures: 10, severalPictures: 'together', videos: 'optional', maxVideos: 1, link: 'in_text' },
  pinterest: { format: 'plain', hasTitle: true, titleLimit: 100, textLimit: 500, pictures: 'required', maxPictures: 5, videos: 'optional', maxVideos: 1, link: 'field' },
  tiktok: { format: 'plain', hasTitle: false, titleLimit: null, textLimit: 2_200, pictures: 'none', maxPictures: 0, videos: 'required', maxVideos: 1, link: 'field' },
  youtube: { format: 'plain', hasTitle: true, titleLimit: 100, textLimit: 5_000, pictures: 'none', maxPictures: 0, videos: 'required', maxVideos: 1, link: 'field' }
}

/** How many of the attachments are pictures and how many are videos (every other place that counted "pictures" counts through this). */
export function kindsOf(attachments: readonly Pick<Attachment, 'mime'>[]): { pictures: number; videos: number } {
  const videos = attachments.filter((a) => isVideoMime(a.mime)).length
  return { pictures: attachments.length - videos, videos }
}

export const formOf = (platform: string): PlatformForm => PLATFORM_FORMS[platform] ?? OTHER

/**
 * What a platform does with a carousel of `slides` pictures, said before the post is saved: whether it can go there at all, and what the slides
 * become. Read from the one table of the platforms, so the line the form shows and the refusal of the approval (`formProblems`) cannot disagree.
 * A platform that takes one picture, or none, refuses the carousel in words: only its first slide is never sent in its place.
 */
export function carouselRule(platform: string, slides: number): { fits: boolean; line: string } {
  const form = formOf(platform)
  const label = platformLabel(platform)
  if (form.pictures === 'none' || form.maxPictures === 0) return { fits: false, line: `${label} takes no pictures with a post: a carousel cannot go there.` }
  if (form.maxPictures === 1) return { fits: false, line: `${label} takes one picture with a post: a carousel cannot go there. Untick it, or choose one card instead.` }
  if (slides > form.maxPictures) return { fits: false, line: `${label} takes at most ${form.maxPictures} pictures in a post; this carousel has ${slides}. Remove ${slides - form.maxPictures === 1 ? 'a slide' : `${slides - form.maxPictures} slides`}.` }
  if (form.severalPictures === 'swiped') return { fits: true, line: `${label} shows the ${slides} slides as a carousel: one at a time, the reader swipes (up to ${form.maxPictures}).` }
  if (form.severalPictures === 'together') return { fits: true, line: `${label} shows the ${slides} slides together as a set of photos, not as a swipe: the reader opens them one by one (up to ${form.maxPictures}).` }
  return { fits: true, line: `${label} takes the ${slides} slides as ${slides} pictures of one post (up to ${form.maxPictures}).` }
}

const LABELS: Record<string, string> = { reddit: 'Reddit', instagram: 'Instagram', facebook: 'Facebook', threads: 'Threads', x: 'X', linkedin: 'LinkedIn', telegram: 'Telegram', pinterest: 'Pinterest', tiktok: 'TikTok', youtube: 'YouTube' }

/** The name of the platform for a sentence; a site that is not listed is "this site". */
export const platformLabel = (platform: string): string => LABELS[platform] ?? 'This site'
