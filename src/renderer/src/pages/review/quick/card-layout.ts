// Where the headline goes on the template card (REQ-003, DEC-045): the wrapping of the words into lines, the largest type that still fits the
// card, and where each line sits, for each style. One pure module that takes `measure(text, font)`, so it is tested without a canvas; the
// drawing (`draw-card.ts`) and the canvas (`card-canvas.ts`) only follow what this decides, so the live preview and the PNG that is saved can
// never differ.

import { CARD_PIXELS, type CardShape, type CardStyle } from '../../../../../shared/quick-post'

/** The width in pixels of a text set in a CSS font. The canvas supplies the real one; a test supplies a plain rule. */
export type Measure = (text: string, font: string) => number

/** System fonts only: nothing is downloaded, and the card is the same on every Mac. */
const SANS = "system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif"
const SERIF = "ui-serif, Georgia, 'Times New Roman', serif"

interface StyleSpec {
  family: string
  weight: number
  italic: boolean
  align: 'left' | 'center'
  /** Where the block of lines sits in the room it has. */
  anchor: 'middle' | 'bottom'
  /** The largest and the smallest type, in pixels (every card is 1080 wide). */
  maxFont: number
  minFont: number
  lineHeight: number
  /** Sideways margin as a share of the card's width. */
  margin: number
  /** Room kept above the lines for the mark of the style (the quotation mark), as a share of the card's height (at most `MARK_SPACE_MAX` pixels). */
  markSpace: number
}

const MARK_SPACE_MAX = 110

export const STYLE_SPECS: Record<CardStyle, StyleSpec> = {
  bold: { family: SANS, weight: 800, italic: false, align: 'left', anchor: 'middle', maxFont: 150, minFont: 40, lineHeight: 1.08, margin: 0.09, markSpace: 0 },
  quote: { family: SERIF, weight: 600, italic: true, align: 'center', anchor: 'middle', maxFont: 96, minFont: 36, lineHeight: 1.25, margin: 0.12, markSpace: 0.14 },
  minimal: { family: SANS, weight: 500, italic: false, align: 'left', anchor: 'bottom', maxFont: 84, minFont: 32, lineHeight: 1.2, margin: 0.09, markSpace: 0 }
}

export const fontOf = (style: CardStyle, size: number): string => {
  const spec = STYLE_SPECS[style]
  return `${spec.italic ? 'italic ' : ''}${spec.weight} ${size}px ${spec.family}`
}

/** One line of the headline: its words and where it is drawn (the middle of the line, so the text sits the same in every font). */
export interface CardLine {
  text: string
  x: number
  y: number
}

export interface CardLayout {
  width: number
  height: number
  style: CardStyle
  font: string
  fontSize: number
  lineHeight: number
  align: 'left' | 'center'
  lines: CardLine[]
  /** The headline did not fit even at the smallest type and its end was cut. */
  truncated: boolean
  /** The big quotation mark of the quote style. */
  mark: { text: string; x: number; y: number; font: string } | null
  /** The short bar above the lines of the minimal style. */
  rule: { x: number; y: number; width: number; height: number } | null
  /** The short text under the headline (a slide of a carousel); null for a card that is its headline alone. */
  body: CardBody | null
  /** The small "2 / 4" of a slide, in the bottom margin where no line of the card reaches; null for a card that is not a slide. */
  counter: { text: string; x: number; y: number; font: string } | null
}

/** The lines of the short text of a slide, set smaller and lighter than the headline they stand under. */
export interface CardBody {
  font: string
  fontSize: number
  lineHeight: number
  lines: CardLine[]
  /** The text did not fit under the headline even at the smallest type and its end was cut. */
  truncated: boolean
}

/** What a slide of a carousel adds to a card: a short text under the headline, and its place among the slides ("2 / 4"). */
export interface SlideExtras {
  text?: string
  counter?: string
}

/** The text of a slide is half the headline's size, within what a phone still reads on a picture 1080 wide. */
const BODY_SHARE = 0.5
const BODY_MIN = 30
const BODY_MAX = 46
const BODY_LINE = 1.32
/** The room between the headline and the text under it, in the text's own size. */
const BODY_GAP = 0.9
const COUNTER_SIZE = 28

const bodySizeOf = (headlineSize: number): number => Math.max(BODY_MIN, Math.min(BODY_MAX, Math.round(headlineSize * BODY_SHARE)))

/** The text of a slide is set upright and regular in the style's own family: it is read, the headline is seen. */
export const bodyFontOf = (style: CardStyle, size: number): string => `400 ${size}px ${STYLE_SPECS[style].family}`
export const counterFont = `600 ${COUNTER_SIZE}px ${SANS}`

const ELLIPSIS = '…'
const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim()

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null

/**
 * The letters of a text as a person sees them: an emoji made of several code points (a family, a flag, a skin tone) or a letter with a combining
 * mark is one, so a break or a cut never falls inside it. Without `Intl.Segmenter` it falls back to code points.
 */
export const graphemes = (text: string): string[] => (segmenter ? Array.from(segmenter.segment(text), (part) => part.segment) : Array.from(text))

/**
 * The words of a text as lines no wider than `maxWidth`. A word is never split unless it alone is wider than a line; then it is broken by
 * letter (never inside a letter that is made of several code points: an emoji sequence, a letter with a mark).
 */
export function wrapLines(text: string, maxWidth: number, font: string, measure: Measure): string[] {
  const words = collapse(text).split(' ').filter((w) => w !== '')
  const lines: string[] = []
  let line = ''
  const push = (): void => {
    if (line !== '') lines.push(line)
    line = ''
  }
  for (const word of words) {
    const joined = line === '' ? word : `${line} ${word}`
    if (measure(joined, font) <= maxWidth) {
      line = joined
      continue
    }
    push()
    if (measure(word, font) <= maxWidth) {
      line = word
      continue
    }
    // A word wider than a line: break it by letter.
    for (const letter of graphemes(word)) {
      if (line !== '' && measure(line + letter, font) > maxWidth) push()
      line += letter
    }
  }
  push()
  return lines
}

/** The last line cut so that it, and the ellipsis after it, fits the width. */
export function withEllipsis(line: string, maxWidth: number, font: string, measure: Measure): string {
  const letters = graphemes(line)
  while (letters.length > 0 && measure(`${letters.join('').trimEnd()}${ELLIPSIS}`, font) > maxWidth) letters.pop()
  return `${letters.join('').trimEnd()}${ELLIPSIS}`
}

/** The room the words have on a card of one shape in one style. */
interface CardRoom {
  width: number
  height: number
  marginX: number
  marginY: number
  markSpace: number
  /** Where the box of the words begins, under the margin and the mark, and how wide and high it is. */
  top: number
  boxWidth: number
  boxHeight: number
}

function roomOf(spec: StyleSpec, shape: CardShape): CardRoom {
  const { width, height } = CARD_PIXELS[shape]
  const marginX = Math.round(width * spec.margin)
  // A wide card has little height to spare: its margin above and below is the smaller of the sideways one and a seventh of its height.
  const marginY = Math.min(marginX, Math.round(height / 7))
  const markSpace = Math.min(MARK_SPACE_MAX, Math.round(height * spec.markSpace))
  const top = marginY + markSpace
  return { width, height, marginX, marginY, markSpace, top, boxWidth: width - 2 * marginX, boxHeight: height - marginY - top }
}

/** The mark of a slide sits in the middle of the bottom margin, at the right edge of the words: no line of the card is set that low. */
function counterOf(counter: string | undefined, room: CardRoom): CardLayout['counter'] {
  const text = collapse(counter ?? '')
  return text === '' ? null : { text, x: room.width - room.marginX, y: room.height - Math.round(room.marginY / 2), font: counterFont }
}

/** What is set on a card: the headline, the text under it, and the style they are set in. */
interface CardWords {
  text: string
  under: string
  style: CardStyle
}

/** The headline and the text under it, broken into lines at one size of the headline. */
interface SetWords {
  size: number
  lineHeight: number
  lines: string[]
  bodySize: number
  bodyLineHeight: number
  bodyLines: string[]
  /** The room between the two; none when one of them is missing. */
  gap: number
}

const heightOf = (set: SetWords): number => set.lines.length * set.lineHeight + set.gap + set.bodyLines.length * set.bodyLineHeight

function setAt(size: number, { text, under, style }: CardWords, boxWidth: number, measure: Measure): SetWords {
  const lines = text === '' ? [] : wrapLines(text, boxWidth, fontOf(style, size), measure)
  const bodySize = bodySizeOf(size)
  const bodyLines = under === '' ? [] : wrapLines(under, boxWidth, bodyFontOf(style, bodySize), measure)
  const gap = lines.length > 0 && bodyLines.length > 0 ? Math.round(bodySize * BODY_GAP) : 0
  return { size, lineHeight: Math.round(size * STYLE_SPECS[style].lineHeight), lines, bodySize, bodyLineHeight: Math.round(bodySize * BODY_LINE), bodyLines, gap }
}

/** The words at the largest type at which they fit the box, or at the style's smallest when they fit at none. */
function largestFit(words: CardWords, room: CardRoom, measure: Measure): SetWords {
  const { maxFont, minFont } = STYLE_SPECS[words.style]
  let set = setAt(maxFont, words, room.boxWidth, measure)
  while (heightOf(set) > room.boxHeight && set.size > minFont) set = setAt(Math.max(minFont, set.size - 2), words, room.boxWidth, measure)
  return set
}

/** The first `most` lines, the last of them ending with the ellipsis; none when there is no room for a line. */
function firstLines(lines: string[], most: number, cut: (line: string) => string): string[] {
  const kept = lines.slice(0, most)
  if (most > 0) kept[most - 1] = cut(kept[most - 1])
  return kept
}

/**
 * The words cut to what the box holds. The headline keeps its lines as far as the card holds them; the text under it gets what room is left, and none
 * when there is not a line of it.
 */
function cutToFit(set: SetWords, style: CardStyle, room: CardRoom, measure: Measure): { set: SetWords; truncated: boolean; bodyTruncated: boolean } {
  if (heightOf(set) <= room.boxHeight) return { set, truncated: false, bodyTruncated: false }
  const most = Math.max(1, Math.floor(room.boxHeight / set.lineHeight))
  const truncated = set.lines.length > most
  const lines = truncated ? firstLines(set.lines, most, (line) => withEllipsis(line, room.boxWidth, fontOf(style, set.size), measure)) : set.lines
  const left = room.boxHeight - lines.length * set.lineHeight - set.gap
  const mostBody = Math.max(lines.length === 0 ? 1 : 0, Math.floor(left / set.bodyLineHeight))
  if (set.bodyLines.length <= mostBody) return { set: { ...set, lines }, truncated, bodyTruncated: false }
  const bodyLines = firstLines(set.bodyLines, mostBody, (line) => withEllipsis(line, room.boxWidth, bodyFontOf(style, set.bodySize), measure))
  return { set: { ...set, lines, bodyLines, gap: mostBody > 0 ? set.gap : 0 }, truncated, bodyTruncated: true }
}

/** The lines one under another from `top`, each placed by its middle. */
const placeLines = (lines: string[], x: number, top: number, lineHeight: number): CardLine[] => lines.map((text, index) => ({ text, x, y: Math.round(top + (index + 0.5) * lineHeight) }))

/**
 * Lays the headline out on a card of this shape in this style: the largest type (down to the style's smallest) at which the lines fit the card
 * in width and height; below that the end is cut with an ellipsis rather than drawn off the card. An empty headline has no lines.
 *
 * A slide of a carousel (`slide`) is the same card with a short text under the headline and a small "n / N" in the bottom margin. The text is
 * fitted with the headline: the type of both goes down together until they fit; at the smallest type the text is cut first (it is the lesser
 * of the two), and left out when the headline alone fills the card.
 */
export function layoutCard(headline: string, style: CardStyle, shape: CardShape, measure: Measure, slide: SlideExtras = {}): CardLayout {
  const spec = STYLE_SPECS[style]
  const room = roomOf(spec, shape)
  const { width, height } = room
  const base: CardLayout = { width, height, style, font: fontOf(style, spec.maxFont), fontSize: spec.maxFont, lineHeight: Math.round(spec.maxFont * spec.lineHeight), align: spec.align, lines: [], truncated: false, mark: null, rule: null, body: null, counter: counterOf(slide.counter, room) }
  const words: CardWords = { text: collapse(headline), under: collapse(slide.text ?? ''), style }
  if (words.text === '' && words.under === '') return withMarks(base, { ...room, top: height / 2 })

  const { set, truncated, bodyTruncated } = cutToFit(largestFit(words, room, measure), style, room, measure)
  const block = heightOf(set)
  const first = spec.anchor === 'bottom' ? height - room.marginY - block : room.top + (room.boxHeight - block) / 2
  const x = spec.align === 'center' ? width / 2 : room.marginX
  const bodyTop = first + set.lines.length * set.lineHeight + set.gap
  const body: CardBody | null =
    words.under === '' ? null : { font: bodyFontOf(style, set.bodySize), fontSize: set.bodySize, lineHeight: set.bodyLineHeight, lines: placeLines(set.bodyLines, x, bodyTop, set.bodyLineHeight), truncated: bodyTruncated }
  const placed: CardLayout = { ...base, font: fontOf(style, set.size), fontSize: set.size, lineHeight: set.lineHeight, lines: placeLines(set.lines, x, first, set.lineHeight), truncated, body }
  return withMarks(placed, { ...room, top: first })
}

/** The quotation mark is a little over twice the room it is given (a quotation mark fills the top of its box), so it stands above the lines and never over them. */
const MARK_SIZE_PER_SPACE = 2.6

/** The mark of the style, placed against the block of lines it belongs to: the quotation mark above a quote, the short bar above a minimal headline. */
function withMarks(layout: CardLayout, at: Pick<CardRoom, 'top' | 'marginX' | 'marginY' | 'markSpace'>): CardLayout {
  if (layout.style === 'quote') {
    const size = Math.round(at.markSpace * MARK_SIZE_PER_SPACE)
    return { ...layout, mark: { text: '\u201C', x: layout.width / 2, y: at.marginY + Math.round(at.markSpace * 0.6), font: `700 ${size}px ${SERIF}` } }
  }
  if (layout.style === 'minimal' && (layout.lines.length > 0 || (layout.body?.lines.length ?? 0) > 0)) return { ...layout, rule: { x: at.marginX, y: Math.max(at.marginY, Math.round(at.top - 40)), width: 96, height: 8 } }
  return layout
}
