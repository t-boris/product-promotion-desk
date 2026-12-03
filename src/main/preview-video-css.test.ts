// The rules of the stylesheets that keep a post's video in its frame in every sketch. There is no layout engine here: the layout was measured in a
// real browser (DEC-093); these tests keep the rules it was measured with, read by the stylesheet parser the theme tests use.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseRules, selectorsDeclaring } from './theme-css'

const css = (file: string) => parseRules(readFileSync(join(__dirname, '..', 'renderer', 'src', file), 'utf8'))
const review = css('pages/review/review.css')
const tile = css('pictures/video-tile.css')
/** The value `property` has in the rule whose selector list holds `selector`, or undefined. */
const valueOf = (rules: ReturnType<typeof parseRules>, selector: string, property: string) =>
  rules.filter((rule) => rule.selectors.includes(selector)).flatMap((rule) => rule.declarations).find(([name]) => name === property)?.[1]

describe('a video keeps its frame in every sketch', () => {
  it('lines up only the row of a short post, not the sketch around it (which carries the same class)', () => {
    const lining = selectorsDeclaring(review, (property) => property === 'align-items').filter((rule) => /\.pv-short(?![-\w])/.test(rule.selector))
    // As `.pv-short` alone, the sketch was lined up to the start and the row was as wide as its words: a video shrank to a short caption.
    expect(lining.map((rule) => rule.selector)).toEqual(['.pv > .pv-short'])
  })

  it('lets a chat album take the width of the message', () => {
    expect(valueOf(review, '.pv-bubble:has(> .pv-pictures:not(.pv-pictures-video))', 'align-self')).toBe('stretch')
  })

  it('asks a tall tile only where a row has no height of its own (Reddit\'s list)', () => {
    const tall = review.filter((rule) => rule.declarations.some(([name, value]) => name === 'min-height' && value === '160px')).flatMap((rule) => rule.selectors).filter((selector) => selector.includes('.video-tile'))
    expect(tall).toEqual(['.pv-pictures-reddit .pv-picture .video-tile'])
  })

  it('gives the post form\'s video slot the form\'s width, and lets a lone video frame keep its own size', () => {
    const quick = css('pages/review/quick/quick-post.css')
    expect(valueOf(quick, '.quick-composer .quick-chosen.quick-chosen-video', 'width')).toBe('100%')
    expect(valueOf(review, '.pv-pictures-video .pv-video .video-tile', 'min-height')).toBe('0')
    expect(valueOf(review, '.pv-pictures.pv-pictures-video', 'flex')).toBe('none')
  })

  it('shows a playing video whole, and light words on the black of a frame', () => {
    expect(valueOf(tile, '.playable-video video', 'object-fit')).toBe('contain')
    expect(valueOf(tile, '.playable-video.whole .video-tile', 'color')).toBe('rgb(255 255 255 / 85%)')
  })
})
