// The card of a quick post: how its headline is wrapped, cut and limited, how the card is laid out, its colours, and how it is drawn, without a canvas.

import { describe, expect, it } from 'vitest'
import { CARD_HEADLINE_MAX, CARD_PIXELS, CARD_COLOURS, CARD_SHAPES, CARD_STYLES, DEFAULT_CARD } from '../shared/quick-post'
import { HEADLINE_TOO_LONG, clampHeadline, emptyQuickForm, quickReason, withCaption, withHeadline } from '../renderer/src/pages/review/quick/quick-form'
import { CARD_PALETTES, contrastRatio, leastContrast } from '../renderer/src/pages/review/quick/card-colours'
import { STYLE_SPECS, fontOf, layoutCard, withEllipsis, wrapLines, type Measure } from '../renderer/src/pages/review/quick/card-layout'
import { drawCard, type CardContext, type CardGradient } from '../renderer/src/pages/review/quick/draw-card'

// ───────────────────────────── the card: layout ─────────────────────────────

/** A plain rule for the width of a text: every letter is half as wide as the type is high, so a layout can be checked without a canvas. */
const fake: Measure = (text, font) => {
  const size = Number(/(\d+)px/.exec(font)?.[1] ?? 10)
  return Array.from(text).length * size * 0.5
}

describe('wrapping the headline', () => {
  const font = '40px sans-serif'
  it('breaks lines between words, none wider than the box, and loses no word', () => {
    const text = 'Mercury is in retrograde so be kind to your phone and to yourself'
    const lines = wrapLines(text, 400, font, fake)
    expect(lines.length).toBeGreaterThan(1)
    for (const line of lines) expect(fake(line, font)).toBeLessThanOrEqual(400)
    expect(lines.join(' ')).toBe(text)
  })

  it('breaks a word wider than a line by letter, and never splits a letter made of several code points', () => {
    const lines = wrapLines('Supercalifragilisticexpialidocious 😀😀😀😀', 200, font, fake)
    for (const line of lines) expect(fake(line, font)).toBeLessThanOrEqual(200)
    expect(lines.join('').replace(/ /g, '')).toBe('Supercalifragilisticexpialidocious😀😀😀😀')
  })

  it('collapses blank space and gives no lines for no words', () => {
    expect(wrapLines('  a   b\n c ', 1000, font, fake)).toEqual(['a b c'])
    expect(wrapLines('   ', 1000, font, fake)).toEqual([])
  })
})

describe('laying out the card', () => {
  it('uses the whole card of its shape, and the largest type for a short headline', () => {
    for (const shape of CARD_SHAPES) {
      const layout = layoutCard('Hi', 'bold', shape, fake)
      expect(layout).toMatchObject({ width: CARD_PIXELS[shape].width, height: CARD_PIXELS[shape].height, fontSize: STYLE_SPECS.bold.maxFont, truncated: false })
    }
  })

  it('shrinks the type as the headline grows, never below the smallest, and keeps every line on the card', () => {
    const sizes = [10, 40, 80, 140].map((n) => layoutCard('word '.repeat(n).trim(), 'bold', 'square', fake).fontSize)
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeLessThanOrEqual(sizes[i - 1])
    expect(sizes[0]).toBeGreaterThan(sizes[3])
    for (const style of CARD_STYLES) {
      for (const shape of CARD_SHAPES) {
        const layout = layoutCard('The headline of a card that is somewhat long and wraps over a few lines, '.repeat(2), style, shape, fake)
        const spec = STYLE_SPECS[style]
        expect(layout.fontSize).toBeGreaterThanOrEqual(spec.minFont)
        for (const line of layout.lines) {
          expect(fake(line.text, layout.font)).toBeLessThanOrEqual(layout.width * (1 - 2 * spec.margin) + 0.001)
          expect(line.y - layout.lineHeight / 2).toBeGreaterThanOrEqual(0)
          expect(line.y + layout.lineHeight / 2).toBeLessThanOrEqual(layout.height)
        }
      }
    }
  })

  it('cuts the end with an ellipsis, and says so, when even the smallest type cannot hold the headline', () => {
    const long = Array.from({ length: 140 }, (_, i) => `w${i}`).join(' ')
    const layout = layoutCard(long, 'bold', 'wide', (text, font) => fake(text, font) * 2.4)
    expect(layout.truncated).toBe(true)
    expect(layout.lines.at(-1)?.text.endsWith('…')).toBe(true)
    expect(layout.fontSize).toBe(STYLE_SPECS.bold.minFont)
  })

  it('differs by style: bold sits left, quote sits in the middle with its mark, minimal sits low with its bar', () => {
    const bold = layoutCard('Hello there', 'bold', 'square', fake)
    const quote = layoutCard('Hello there', 'quote', 'square', fake)
    const minimal = layoutCard('Hello there', 'minimal', 'square', fake)
    expect(bold.align).toBe('left')
    expect(bold.mark).toBeNull()
    expect(bold.rule).toBeNull()
    expect(quote.align).toBe('center')
    expect(quote.lines[0].x).toBe(quote.width / 2)
    expect(quote.mark).not.toBeNull()
    expect(minimal.align).toBe('left')
    expect(minimal.rule).not.toBeNull()
    // The minimal headline sits in the lower half, the bold one around the middle.
    expect(minimal.lines[0].y).toBeGreaterThan(minimal.height / 2)
    expect(Math.abs(bold.lines[0].y - bold.height / 2)).toBeLessThan(bold.height * 0.2)
    // The bar sits above the lines it belongs to.
    expect(minimal.rule!.y).toBeLessThan(minimal.lines[0].y)
  })

  it('lays out an empty headline as no lines, and the same headline the same way every time', () => {
    expect(layoutCard('   ', 'bold', 'square', fake).lines).toEqual([])
    expect(layoutCard('', 'minimal', 'wide', fake).rule).toBeNull()
    expect(layoutCard('Same words', 'quote', 'portrait', fake)).toEqual(layoutCard('Same words', 'quote', 'portrait', fake))
  })

  it('sets the type in the system font stack with the weight of its style, and uses no font that has to be downloaded', () => {
    for (const style of CARD_STYLES) {
      const font = fontOf(style, 64)
      expect(font).toContain('64px')
      expect(font).toContain(String(STYLE_SPECS[style].weight))
      expect(font).toMatch(/system-ui|ui-serif/)
    }
  })
})

// ───────────────────────────── the card: colours and drawing ─────────────────────────────

describe('the colours of the card', () => {
  it('has a gradient for every name the contract allows, and none for another', () => {
    expect(Object.keys(CARD_PALETTES).sort()).toEqual([...CARD_COLOURS].sort())
  })

  it('keeps white ink readable on every stop of every gradient (WCAG AA for text, 4.5)', () => {
    for (const colour of CARD_COLOURS) expect(leastContrast(colour), colour).toBeGreaterThanOrEqual(4.5)
  })

  it('measures contrast the way WCAG does', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0)
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5)
  })
})

interface Call {
  op: string
  args: unknown[]
  fillStyle?: unknown
  font?: string
  alpha?: number
}

/** The part of a canvas that save() keeps and restore() brings back. */
type PenState = Pick<CardContext, 'fillStyle' | 'font' | 'textAlign' | 'textBaseline' | 'globalAlpha'>
const penState = ({ fillStyle, font, textAlign, textBaseline, globalAlpha }: PenState): PenState => ({ fillStyle, font, textAlign, textBaseline, globalAlpha })

/** A canvas stand-in that records what is drawn and with which state. */
function recorder(): { ctx: CardContext; calls: Call[]; gradients: { args: number[]; stops: [number, string][] }[] } {
  const calls: Call[] = []
  const gradients: { args: number[]; stops: [number, string][] }[] = []
  const kept: PenState[] = []
  const log = (op: string, ...args: unknown[]): void => void calls.push({ op, args, fillStyle: ctx.fillStyle, font: ctx.font, alpha: ctx.globalAlpha })
  const ctx: CardContext = {
    fillStyle: '',
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    createLinearGradient: (...args) => {
      const gradient: CardGradient & { stops: [number, string][] } = { stops: [], addColorStop(offset, colour) { this.stops.push([offset, colour]) } }
      gradients.push({ args, stops: gradient.stops })
      return gradient
    },
    fillRect: (...args) => log('fillRect', ...args),
    fillText: (...args) => log('fillText', ...args),
    beginPath: () => log('beginPath'),
    arc: (...args) => log('arc', ...args),
    fill: () => log('fill'),
    save: () => void kept.push(penState(ctx)),
    restore: () => void Object.assign(ctx, kept.pop())
  }
  return { ctx, calls, gradients }
}

describe('drawing the card', () => {
  it('fills the whole card with the gradient of its colour, from corner to corner', () => {
    for (const colour of CARD_COLOURS) {
      const layout = layoutCard('Hello', 'bold', 'portrait', fake)
      const { ctx, calls, gradients } = recorder()
      drawCard(ctx, layout, colour)
      expect(gradients[0].args).toEqual([0, 0, 1080, 1350])
      expect(gradients[0].stops.map(([, c]) => c)).toEqual([...CARD_PALETTES[colour].stops])
      expect(gradients[0].stops.map(([o]) => o)).toEqual([0, 0.5, 1])
      expect(calls[0]).toMatchObject({ op: 'fillRect', args: [0, 0, 1080, 1350] })
    }
  })

  it('writes every line of the headline where the layout put it, in the ink of the colour and the font of the layout', () => {
    const layout = layoutCard('Mercury is in retrograde so be kind to your phone and to yourself', 'bold', 'square', fake)
    const { ctx, calls } = recorder()
    drawCard(ctx, layout, 'ocean')
    const texts = calls.filter((c) => c.op === 'fillText')
    expect(texts.map((c) => c.args)).toEqual(layout.lines.map((l) => [l.text, l.x, l.y]))
    for (const t of texts) {
      expect(t.fillStyle).toBe(CARD_PALETTES.ocean.ink)
      expect(t.font).toBe(layout.font)
      expect(t.alpha).toBe(1)
    }
  })

  it('draws the mark of each style and nothing else: a circle for bold, a quiet quotation mark for quote, a bar for minimal', () => {
    const run = (style: 'bold' | 'quote' | 'minimal') => {
      const { ctx, calls } = recorder()
      drawCard(ctx, layoutCard('Hello there', style, 'square', fake), 'indigo')
      return calls
    }
    expect(run('bold').some((c) => c.op === 'arc')).toBe(true)
    expect(run('quote').some((c) => c.op === 'arc')).toBe(false)
    const mark = run('quote').find((c) => c.op === 'fillText' && c.args[0] === '“')
    expect(mark?.alpha).toBeLessThan(1)
    expect(run('minimal').filter((c) => c.op === 'fillRect')).toHaveLength(2)
    expect(run('bold').filter((c) => c.op === 'fillRect')).toHaveLength(1)
  })

  it('draws a card with no headline as a plain background', () => {
    const { ctx, calls } = recorder()
    drawCard(ctx, layoutCard('', 'bold', 'wide', fake), 'graphite')
    expect(calls.filter((c) => c.op === 'fillText')).toEqual([])
    expect(calls[0]).toMatchObject({ op: 'fillRect', args: [0, 0, 1080, 566] })
  })

  it('draws the same card identically each time, at the pixels of its shape', () => {
    const once = recorder()
    const twice = recorder()
    for (const r of [once, twice]) drawCard(r.ctx, layoutCard('Same', 'quote', 'wide', fake), 'berry')
    // The gradient is an object of its own each time; what is drawn with it is compared by its stops.
    const plain = (calls: Call[]) => calls.map((c) => ({ ...c, fillStyle: typeof c.fillStyle === 'object' ? 'gradient' : c.fillStyle }))
    expect(plain(once.calls)).toEqual(plain(twice.calls))
    expect(once.gradients).toEqual(twice.gradients)
    expect(DEFAULT_CARD.shape).toBe('square')
  })
})

// ───────────────────────────── a headline the core would refuse, and a letter made of many code points ─────────────────────────────

describe('a headline longer than the core stores', () => {
  const long = 'x'.repeat(CARD_HEADLINE_MAX + 40)

  it('is stopped in the field at the limit, counting an emoji as one character', () => {
    const typed = withHeadline(withCaption(emptyQuickForm(), 'Caption'), long)
    expect([...typed.card.headline]).toHaveLength(CARD_HEADLINE_MAX)
    expect(typed.card.headlineEdited).toBe(true)
    expect(clampHeadline('😀'.repeat(CARD_HEADLINE_MAX + 5))).toBe('😀'.repeat(CARD_HEADLINE_MAX))
    expect(clampHeadline('short')).toBe('short')
  })

  it('also blocks the save when a longer one reaches the form some other way, before anything is drawn or added to the library', () => {
    const form = { ...withCaption(emptyQuickForm(), 'Caption'), card: { ...DEFAULT_CARD, headline: long, headlineEdited: true } }
    expect(quickReason(form)).toBe(HEADLINE_TOO_LONG)
    const atTheLimit = { ...form, card: { ...form.card, headline: 'x'.repeat(CARD_HEADLINE_MAX) } }
    expect(quickReason(atTheLimit)).toBeNull()
    // The owner's own picture has no headline to refuse.
    expect(quickReason({ ...form, source: 'picture', picture: { name: 'a.png', path: '/a.png', mime: 'image/png', sha256: 'a', mediaId: 'm' } })).toBeNull()
  })
})

describe('breaking and cutting a headline never splits a letter the owner sees as one', () => {
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}'
  const font = '40px sans-serif'

  it('breaks a long word of emoji sequences between the sequences', () => {
    const lines = wrapLines(family.repeat(5), 200, font, fake)
    expect(lines.length).toBeGreaterThan(1)
    for (const line of lines) {
      expect(line.length % family.length).toBe(0)
      expect(line.startsWith('\u200D')).toBe(false)
    }
    expect(lines.join('')).toBe(family.repeat(5))
  })

  it('keeps a letter with its combining mark when it breaks a word', () => {
    const word = 'e\u0301'.repeat(30)
    const lines = wrapLines(word, 100, font, fake)
    for (const line of lines) expect(line.startsWith('\u0301')).toBe(false)
    expect(lines.join('')).toBe(word)
  })

  it('does not leave half a sequence before the ellipsis when the last line is cut', () => {
    // Three sequences are 420 wide at this type; 250 holds one of them and the ellipsis, not two (300) and not 11 of their 21 code points.
    const cut = withEllipsis(family.repeat(3), 250, font, fake)
    expect(cut).toBe(`${family}…`)
    const layout = layoutCard(`${family.repeat(60)}`, 'bold', 'wide', fake)
    expect(layout.truncated).toBe(true)
    const body = layout.lines[layout.lines.length - 1].text.slice(0, -1)
    expect(body.length % family.length).toBe(0)
  })
})
