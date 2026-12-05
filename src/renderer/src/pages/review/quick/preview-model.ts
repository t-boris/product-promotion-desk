// What the live preview of the composer shows (REQ-002): the post as the form holds it now, in the layout of one of the channels ticked. Pure;
// the sketches themselves are `PostPreview`, which reads this.

import type { PostContent } from '../../../../../shared/post-format'
import type { GroupChannelOption, Id } from '../../../../../shared/types'
import { drawnCard, isCardPicture, isCarousel, quickInput, type QuickForm } from './quick-form'

/** The platform the preview shows: the one the owner picked while it is still among the channels ticked, else the first of them. Null with nothing ticked. */
export function previewPlatformOf(picked: string | null, platforms: readonly string[]): string | null {
  if (picked !== null && platforms.includes(picked)) return picked
  return platforms[0] ?? null
}

/**
 * The post as the preview reads it. While the picture is the card it is not saved yet, so the preview gets the card to draw as a picture
 * without a library id (`live`); `PostPreview` draws that picture from the card as it is on the screen now.
 */
export function previewContent(form: QuickForm): { content: PostContent; live: boolean } {
  const input = quickInput(form)
  return {
    content: {
      title: null,
      text: input.text,
      link: input.link ?? null,
      attachments: input.attachments ?? [],
      markup: 'legacy',
      postType: 'quick',
      videoAs: input.videoAs ?? null,
      videoCover: input.videoCover ?? null,
      postForm: input.postForm ?? null,
      altText: input.altText ?? null,
      userTags: input.userTags ?? []
    },
    live: isCardPicture(form) || isCarousel(form)
  }
}

/** The name of a slide's picture for a screen reader: its place, and its headline. */
export const slideAltText = (slide: { headline: string }, number: number, of: number): string => (slide.headline.trim() === '' ? `Slide ${number} of ${of}, with no headline yet` : `Slide ${number} of ${of}: ${slide.headline.trim()}`)

/** The slide the preview and the editor are on, kept inside the slides there are (a slide removed at the end moves it back). */
export const slideWithin = (at: number, count: number): number => Math.max(0, Math.min(count - 1, at))

/** The headline the live card carries, for a name on the picture when it is described to a screen reader. */
export const cardAltText = (form: QuickForm): string => {
  const headline = drawnCard(form).headline.trim()
  return headline === '' ? 'The card, with no headline yet' : `The card: ${headline}`
}

/**
 * The platforms the preview offers: the ones the post goes to (the channels ticked) first, then the platforms of the product's other connected channels
 * of the same kind, each once. The others are only a look at how the post would read there: ticking a channel is what sends it somewhere.
 */
export function previewChoices(ticked: readonly string[], alsoConnected: readonly string[]): { platform: string; ticked: boolean }[] {
  const chosen = [...new Set(ticked)]
  const others = [...new Set(alsoConnected)].filter((p) => !chosen.includes(p))
  return [...chosen.map((platform) => ({ platform, ticked: true })), ...others.map((platform) => ({ platform, ticked: false }))]
}


/** Who a post is from on one platform, and the link it carries there. */
export interface PreviewVoice {
  /** As `PostAuthor` of the preview: the account's name, and the channel's address. */
  author: { name: string; target: string }
  link: string | null
}

/**
 * Who the post is from, and the link it carries, on each platform the preview can show: the first ticked channel of that platform, else the product's
 * first channel of it (a look only). Each channel's own account and its own link, as the core writes each version: the sketch of Threads never names
 * the account of the Facebook channel the form was opened on, nor carries that channel's tags. Empty until the channels are known.
 */
export function previewVoices(rows: readonly GroupChannelOption[] | undefined, chosen: readonly Id[], own?: { channelId: Id; platform: string }): Record<string, PreviewVoice> {
  const voices: Record<string, PreviewVoice> = {}
  if (!rows) return voices
  const ticked = chosen.map((id) => rows.find((row) => row.channelId === id)).filter((row): row is GroupChannelOption => row !== undefined)
  // The form's own channel, ticked but not among the answer's rows (it cannot post now): its platform shows the form's own author, never another channel's.
  const ownMissing = own !== undefined && chosen.includes(own.channelId) && !rows.some((row) => row.channelId === own.channelId) ? own.platform : null
  for (const row of [...ticked, ...rows]) {
    if (row.platform !== ownMissing && voices[row.platform] === undefined) voices[row.platform] = { author: { name: row.accountName, target: row.target }, link: row.link }
  }
  return voices
}
