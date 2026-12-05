// The carousel of cards as every layer agrees on it: what the slides of a card may be, the words they put on the pictures, and what each
// platform does with several pictures (the one table of the platforms, read before the post is saved and at the approval).

import { describe, expect, it } from 'vitest'
import { PLATFORM_FORMS, carouselRule, renderForPlatform, type PostContent } from './post-format'
import { CAROUSEL_MAX_SLIDES, CAROUSEL_MIN_SLIDES, SLIDE_HEADLINE_MAX, SLIDE_TEXT_MAX, cardWords, parseQuickCard, parseSlides, type QuickCard } from './quick-post'
import type { Attachment } from './types'

const LOOK = { style: 'bold', colour: 'indigo', shape: 'square', headline: 'First', headlineEdited: true } as const
const slide = (headline: string, text = '') => ({ headline, text })

describe('the slides a card may hold', () => {
  it('takes two to ten slides, each with a headline, each tidied to one line', () => {
    expect([CAROUSEL_MIN_SLIDES, CAROUSEL_MAX_SLIDES]).toEqual([2, 10])
    expect(parseSlides([slide(' First \n slide '), slide('Second', ' with   text ')])).toEqual([slide('First slide'), slide('Second', 'with text')])
    expect(parseSlides(Array.from({ length: 10 }, (_, i) => slide(`Slide ${i + 1}`)))).toHaveLength(10)
    expect(parseSlides([slide('Only one')])).toBeNull()
    expect(parseSlides(Array.from({ length: 11 }, (_, i) => slide(`Slide ${i + 1}`)))).toBeNull()
    expect(parseSlides('slides')).toBeNull()
  })

  it('refuses a slide without a headline, one over a limit, and one that is not words', () => {
    expect(parseSlides([slide('  ', 'text'), slide('Second')])).toBeNull()
    expect(parseSlides([slide('h'.repeat(SLIDE_HEADLINE_MAX)), slide('Second', 't'.repeat(SLIDE_TEXT_MAX))])).toHaveLength(2)
    expect(parseSlides([slide('h'.repeat(SLIDE_HEADLINE_MAX + 1)), slide('Second')])).toBeNull()
    expect(parseSlides([slide('First', 't'.repeat(SLIDE_TEXT_MAX + 1)), slide('Second')])).toBeNull()
    expect(parseSlides([{ headline: 'First' }, slide('Second')])).toBeNull()
    expect(parseSlides([null, slide('Second')])).toBeNull()
    // An emoji is one character, as in every limit.
    expect(parseSlides([slide('😀'.repeat(SLIDE_HEADLINE_MAX)), slide('Second')])).toHaveLength(2)
  })

  it('reads a card with slides as a carousel, a card without them as the one card it always was, and refuses a card whose slides are wrong', () => {
    expect(parseQuickCard({ ...LOOK })).toEqual({ ...LOOK })
    expect(parseQuickCard({ ...LOOK })).not.toHaveProperty('slides')
    expect(parseQuickCard({ ...LOOK, slides: [slide('First'), slide('Second', 'Text')] })).toEqual({ ...LOOK, slides: [slide('First'), slide('Second', 'Text')] })
    expect(parseQuickCard({ ...LOOK, slides: [slide('First')] })).toBeNull()
    expect(parseQuickCard({ ...LOOK, slides: null })).toEqual({ ...LOOK })
  })

  it('gives every word of the slides to the check of the post, and the one headline of a card', () => {
    const card: QuickCard = { ...LOOK, slides: [slide('First', 'Its text'), slide('Second')] }
    expect(cardWords(card, 'The caption')).toBe('First\nIts text\nSecond')
    expect(cardWords({ ...LOOK }, 'The caption')).toBe('First')
    expect(cardWords({ ...LOOK, headline: '', headlineEdited: false }, 'The caption\nmore')).toBe('The caption')
  })
})

describe('what each platform does with a carousel', () => {
  it('says a swipe where the platform swipes, and a set of photos where it lays them out together', () => {
    expect(carouselRule('instagram', 4)).toEqual({ fits: true, line: 'Instagram shows the 4 slides as a carousel: one at a time, the reader swipes (up to 10).' })
    expect(carouselRule('threads', 2)).toEqual({ fits: true, line: 'Threads shows the 2 slides as a carousel: one at a time, the reader swipes (up to 10).' })
    expect(carouselRule('facebook', 4)).toEqual({ fits: true, line: 'Facebook shows the 4 slides together as a set of photos, not as a swipe: the reader opens them one by one (up to 10).' })
    expect(carouselRule('x', 4).line).toBe('X shows the 4 slides together as a set of photos, not as a swipe: the reader opens them one by one (up to 4).')
    expect(carouselRule('linkedin', 9).fits).toBe(true)
    // A platform whose layout the table does not state is not given one.
    expect(carouselRule('pinterest', 3)).toEqual({ fits: true, line: 'Pinterest takes the 3 slides as 3 pictures of one post (up to 5).' })
  })

  it('refuses more slides than the platform takes, and says how many to remove', () => {
    expect(carouselRule('x', 5)).toEqual({ fits: false, line: 'X takes at most 4 pictures in a post; this carousel has 5. Remove a slide.' })
    expect(carouselRule('linkedin', 10).fits).toBe(false)
    expect(carouselRule('x', 10).line).toBe('X takes at most 4 pictures in a post; this carousel has 10. Remove 6 slides.')
    expect(carouselRule('instagram', 10).fits).toBe(true)
  })

  it('refuses the carousel in words where a post takes one picture or none: the first slide is never sent in its place', () => {
    expect(carouselRule('tiktok', 3)).toEqual({ fits: false, line: 'TikTok takes no pictures with a post: a carousel cannot go there.' })
    expect(carouselRule('youtube', 2).fits).toBe(false)
    const table = PLATFORM_FORMS as Record<string, (typeof PLATFORM_FORMS)[string]>
    table.onepic = { ...PLATFORM_FORMS.facebook, maxPictures: 1 }
    try {
      expect(carouselRule('onepic', 3)).toEqual({ fits: false, line: 'This site takes one picture with a post: a carousel cannot go there. Untick it, or choose one card instead.' })
    } finally {
      delete table.onepic
    }
  })

  it('says under the preview what the platform makes of a quick post with several pictures, and nothing new for one picture', () => {
    const pictures = (count: number): Attachment[] => Array.from({ length: count }, (_, i) => ({ name: `slide-${i + 1}.png`, path: `slide:${i + 1}`, mime: 'image/png', sha256: '' }))
    const post = (count: number): PostContent => ({ title: null, text: 'Caption', link: null, attachments: pictures(count), markup: 'legacy', postType: 'quick' })
    expect(renderForPlatform(post(3), 'facebook').notes).toContain(carouselRule('facebook', 3).line)
    expect(renderForPlatform(post(3), 'instagram').notes).toContain(carouselRule('instagram', 3).line)
    expect(renderForPlatform(post(3), 'instagram').attachments).toHaveLength(3)
    expect(renderForPlatform(post(1), 'facebook').notes).toEqual([])
    // Over the limit it is a problem, said once, by the rule every post is judged by.
    const over = renderForPlatform(post(11), 'instagram')
    expect(over.problems).toEqual(['Instagram takes at most 10 pictures; this post has 11.'])
    expect(over.notes).toEqual([])
  })
})
