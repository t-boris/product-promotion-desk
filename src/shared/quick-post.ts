// The quick post (REQ-001..REQ-003, DEC-038, DEC-045, DEC-046): one picture or one video plus a short caption for Instagram, Threads or Facebook.
// One pure module for what every layer must agree on: which channels make a quick post, what the template card is made of, where its
// headline comes from and how a quick post is named where a title would be. The core stores and validates these, the composer edits them.

import { characterCount } from './post-format'

// ───────────────────────────── the post type follows the channel ─────────────────────────────

/** `article`: the long form (title, Markdown text, pictures in the text); `quick`: one picture or one video and a short caption. */
export type PostType = 'article' | 'quick'

/** The platforms whose posts are one picture or one video and a caption (DEC-038). Every other platform takes the article form. */
export const QUICK_PLATFORMS: readonly string[] = ['instagram', 'threads', 'facebook']

/** The post type a channel of this platform makes. */
export const postTypeOfPlatform = (platform: string): PostType => (QUICK_PLATFORMS.includes(platform) ? 'quick' : 'article')

/**
 * Channels of the two kinds are never chosen together (DEC-041). `chosen` is the platforms already ticked; the answer is the reason the
 * channel of `platform` cannot be ticked now, or null when it can.
 */
export const mixedKindReason = (platform: string, chosen: readonly string[]): string | null => mixedKindReasonOfType(postTypeOfPlatform(platform), chosen.map(postTypeOfPlatform))

/**
 * The same rule when the kinds are known and not read from the platforms: a draft saved as an article on a Facebook channel (before there was a
 * picture post) is an article still, and the channels of the other kind are refused for it, not the ones of its channel's platform.
 */
export function mixedKindReasonOfType(kind: PostType, chosen: readonly PostType[]): string | null {
  if (chosen.length === 0 || chosen.every((k) => k === kind)) return null
  return kind === 'quick'
    ? 'A picture post and an article cannot go together. Untick the article channels to choose this one.'
    : 'An article and a picture post cannot go together. Untick the picture channels (Instagram, Threads, Facebook) to choose this one.'
}

// ───────────────────────────── the template card ─────────────────────────────

/** The shape of the card picture, with the pixels it is drawn at. `portrait` is 4:5 and `wide` is 1.91:1, the two ends of what Instagram takes. */
export const CARD_SHAPES = ['square', 'portrait', 'wide'] as const
export type CardShape = (typeof CARD_SHAPES)[number]
export const CARD_PIXELS: Record<CardShape, { width: number; height: number }> = {
  square: { width: 1080, height: 1080 },
  portrait: { width: 1080, height: 1350 },
  wide: { width: 1080, height: 566 }
}

/** How the headline sits on the card. */
export const CARD_STYLES = ['bold', 'quote', 'minimal'] as const
export type CardStyle = (typeof CARD_STYLES)[number]

/** The named colour of the card's background (the card renderer maps a name to a gradient). */
export const CARD_COLOURS = ['indigo', 'sunset', 'ocean', 'forest', 'berry', 'graphite'] as const
export type CardColour = (typeof CARD_COLOURS)[number]

export const CARD_HEADLINE_MAX = 140

/**
 * A carousel is several cards of one look, swiped one after another: a slide is a card with a headline and a short text under it. The limits are
 * what a slide can show at a size a phone still reads; a post has at least two slides (one is a card) and at most ten (what every picture platform takes).
 */
export const CAROUSEL_MIN_SLIDES = 2
export const CAROUSEL_MAX_SLIDES = 10
export const SLIDE_HEADLINE_MAX = 80
export const SLIDE_TEXT_MAX = 200

export interface CardSlide {
  headline: string
  /** The short text under the headline; '' when the slide is its headline alone. */
  text: string
}

/**
 * What the card is made of; kept in the draft (DEC-046) so a saved card can be changed and drawn again (REQ-003).
 * `headlineEdited` is false while the headline follows the first line of the caption, and true once the owner edited the headline itself.
 * `slides`: the post is a carousel, and its pictures are these slides in order, all drawn in this card's style, colour and shape. The headline
 * of a carousel's card is its first slide's, so everything that names a post by its card still does.
 */
export interface QuickCard {
  style: CardStyle
  colour: CardColour
  shape: CardShape
  headline: string
  headlineEdited: boolean
  slides?: CardSlide[]
}

export const DEFAULT_CARD: QuickCard = { style: 'bold', colour: 'indigo', shape: 'square', headline: '', headlineEdited: false }

const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === 'string' && (list as readonly string[]).includes(value)

const recordOf = (value: unknown): Record<string, unknown> | null => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null)

/** The look of a card as it may be stored: a known style, colour and shape; anything else is refused (null). */
function parseCardLook({ style, colour, shape }: Record<string, unknown>): Pick<QuickCard, 'style' | 'colour' | 'shape'> | null {
  return oneOf(CARD_STYLES, style) && oneOf(CARD_COLOURS, colour) && oneOf(CARD_SHAPES, shape) ? { style, colour, shape } : null
}

/** The card parameters as they may be stored: a known style, colour and shape and a headline of a sane length; anything else is refused (null). */
export function parseQuickCard(value: unknown): QuickCard | null {
  const v = recordOf(value)
  const look = v && parseCardLook(v)
  if (!look) return null
  if (typeof v.headline !== 'string' || typeof v.headlineEdited !== 'boolean') return null
  const headline = v.headline.replace(/\s+/g, ' ').trim()
  if (characterCount(headline) > CARD_HEADLINE_MAX) return null
  const card: QuickCard = { ...look, headline, headlineEdited: v.headlineEdited }
  if (v.slides === undefined || v.slides === null) return card
  const slides = parseSlides(v.slides)
  return slides ? { ...card, slides } : null
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** One slide as it may be stored: with a headline, within what a slide shows; anything else is refused (null). */
function parseSlide(value: unknown): CardSlide | null {
  const raw = recordOf(value)
  if (!raw || typeof raw.headline !== 'string' || typeof raw.text !== 'string') return null
  const slide = { headline: oneLine(raw.headline), text: oneLine(raw.text) }
  const fits = slide.headline !== '' && characterCount(slide.headline) <= SLIDE_HEADLINE_MAX && characterCount(slide.text) <= SLIDE_TEXT_MAX
  return fits ? slide : null
}

/** The slides of a carousel as they may be stored: two to ten, each with a headline, each within what a slide shows; anything else is refused (null). */
export function parseSlides(value: unknown): CardSlide[] | null {
  if (!Array.isArray(value) || value.length < CAROUSEL_MIN_SLIDES || value.length > CAROUSEL_MAX_SLIDES) return null
  const slides: CardSlide[] = []
  for (const item of value) {
    const slide = parseSlide(item)
    if (!slide) return null
    slides.push(slide)
  }
  return slides
}

/** Every word a card puts on its picture or pictures, one line each: what a check of the post's words reads besides the caption. */
export function cardWords(card: Pick<QuickCard, 'headline' | 'headlineEdited' | 'slides'>, caption: string): string {
  if (card.slides) return card.slides.flatMap((slide) => [slide.headline, slide.text]).filter((line) => line !== '').join('\n')
  return cardHeadline(card, caption)
}

/** The first line of the caption that has any words, trimmed and cut to what a card can show. This is the headline until the owner edits it. */
export function headlineFromCaption(caption: string): string {
  const line = caption.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).find((l) => l !== '') ?? ''
  const letters = [...line]
  return letters.length > CARD_HEADLINE_MAX ? `${letters.slice(0, CARD_HEADLINE_MAX - 1).join('').trimEnd()}…` : line
}

/** The headline the card shows now: the owner's own once they edited it, otherwise the first line of the caption. */
export const cardHeadline = (card: Pick<QuickCard, 'headline' | 'headlineEdited'>, caption: string): string => (card.headlineEdited ? card.headline : headlineFromCaption(caption))

// ───────────────────────────── naming a quick post ─────────────────────────────

const LABEL_WORDS = 8
/** A label is never longer than this, even for a caption with no spaces to cut at (a link, or text in a language written without them). */
const LABEL_CHARS = 80

/** The first words of a caption: the name of a quick post wherever a title would be shown (it has none). */
export function captionLabel(text: string, words = LABEL_WORDS): string {
  const parts = text.replace(/\s+/g, ' ').trim().split(' ').filter((w) => w !== '')
  if (parts.length === 0) return ''
  const label = parts.slice(0, words).join(' ')
  const letters = [...label]
  if (letters.length > LABEL_CHARS) return `${letters.slice(0, LABEL_CHARS).join('').trimEnd()}…`
  return parts.length > words ? `${label}…` : label
}

/** The name of a post for a list or a heading: by its type, never by guessing from an empty title. */
export function postLabel(draft: { postType: PostType; title: string | null; text: string }): string {
  if (draft.postType === 'quick') return captionLabel(draft.text)
  return draft.title?.trim() || captionLabel(draft.text, 12)
}
