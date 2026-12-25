// The carousel of a quick post: the changes of its slides, the slides as they are drawn and stored, and what stops them from being saved. A part of the
// form of the composer (`quick-form.ts`, which hands all of it on), and pure like the rest of it.

import { characterCount } from '../../../../../shared/post-format'
import { CAROUSEL_MAX_SLIDES, CAROUSEL_MIN_SLIDES, cardHeadline, SLIDE_HEADLINE_MAX, SLIDE_TEXT_MAX, type CardColour, type CardShape, type CardSlide, type CardStyle, type QuickCard } from '../../../../../shared/quick-post'
import type { Attachment } from '../../../../../shared/types'
import type { QuickForm } from './quick-form'

const EMPTY_SLIDE: CardSlide = { headline: '', text: '' }

/** The most a slide's headline and text hold, counted like every limit (an emoji is one character): what the core refuses to store beyond. */
export const clampSlideHeadline = (headline: string): string => [...headline].slice(0, SLIDE_HEADLINE_MAX).join('')
export const clampSlideText = (text: string): string => [...text].slice(0, SLIDE_TEXT_MAX).join('')

/**
 * The slides make the pictures. The first time, the carousel starts with the fewest slides it can have, and the first of them carries the
 * headline the card shows now, so what the owner already has is not typed again.
 */
export function chooseCarousel(form: QuickForm): QuickForm {
  if (form.slides.length >= CAROUSEL_MIN_SLIDES) return { ...form, source: 'carousel' }
  const first = form.slides[0] ?? { headline: clampSlideHeadline(cardHeadline(form.card, form.caption)), text: '' }
  const slides = [first, ...form.slides.slice(1)]
  while (slides.length < CAROUSEL_MIN_SLIDES) slides.push({ ...EMPTY_SLIDE })
  return { ...form, source: 'carousel', slides }
}

/** The owner typed in a slide: its headline is one line, its text a short one, each within what a slide shows. */
export function withSlide(form: QuickForm, index: number, change: Partial<CardSlide>): QuickForm {
  if (index < 0 || index >= form.slides.length) return form
  const next = { ...form.slides[index], ...change }
  return { ...form, slides: form.slides.map((slide, at) => (at === index ? { headline: clampSlideHeadline(next.headline.replace(/[\r\n]+/g, ' ')), text: clampSlideText(next.text.replace(/[\r\n]+/g, ' ')) } : slide)) }
}

export const canAddSlide = (form: Pick<QuickForm, 'slides'>): boolean => form.slides.length < CAROUSEL_MAX_SLIDES
/** A carousel never goes below two slides: one slide is a card, and the owner has "Card" for that. */
export const canRemoveSlide = (form: Pick<QuickForm, 'slides'>): boolean => form.slides.length > CAROUSEL_MIN_SLIDES

/** A new empty slide after `after` (at the end when left out); nothing once the carousel is full. */
export function addSlide(form: QuickForm, after: number = form.slides.length - 1): QuickForm {
  if (!canAddSlide(form)) return form
  const at = Math.max(0, Math.min(form.slides.length, after + 1))
  return { ...form, slides: [...form.slides.slice(0, at), { ...EMPTY_SLIDE }, ...form.slides.slice(at)] }
}

/** The slide is taken out; nothing while the carousel has only two. */
export function removeSlide(form: QuickForm, index: number): QuickForm {
  if (!canRemoveSlide(form) || index < 0 || index >= form.slides.length) return form
  return { ...form, slides: form.slides.filter((_, at) => at !== index) }
}

/** The slide at `from` takes the place `to`, and the ones between move over: what a drag and the two arrow buttons both do. */
export function moveSlide(form: QuickForm, from: number, to: number): QuickForm {
  const last = form.slides.length - 1
  if (from === to || from < 0 || from > last || to < 0 || to > last) return form
  const slides = [...form.slides]
  const [moved] = slides.splice(from, 1)
  slides.splice(to, 0, moved)
  return { ...form, slides }
}

/** Where the slide the owner is on is after a move from `from` to `to`: the selection follows its slide. */
export function selectedAfterMove(selected: number, from: number, to: number): number {
  if (selected === from) return to
  if (from < selected && to >= selected) return selected - 1
  if (from > selected && to <= selected) return selected + 1
  return selected
}

/** The slides as given (the AI's cut, or an undo of it), each within the limits, no more than a carousel holds. */
export const withSlides = (form: QuickForm, slides: readonly CardSlide[]): QuickForm => ({
  ...form,
  slides: slides.slice(0, CAROUSEL_MAX_SLIDES).map((slide) => ({ headline: clampSlideHeadline(slide.headline), text: clampSlideText(slide.text) }))
})

/** No slide holds a word yet: nothing of the owner's is there to write over. */
export const slidesEmpty = (form: Pick<QuickForm, 'slides'>): boolean => form.slides.every((slide) => slide.headline.trim() === '' && slide.text.trim() === '')

/** The slides as one string, to tell slides the owner changed from the ones a question was asked about. */
export const slidesSignature = (slides: readonly CardSlide[]): string => JSON.stringify(slides.map((slide) => [slide.headline, slide.text]))

/**
 * The slides the AI gave with a post it wrote whole from an idea of the Studio (its suggestion was a carousel). They go into slides that hold
 * nothing of the owner's, and the post shows them at once unless the owner (or the session's material) already gave it a picture or a video:
 * then they wait under "Carousel", one press away, and what was chosen is not replaced.
 */
export function withProposedSlides(form: QuickForm, slides: readonly CardSlide[]): QuickForm {
  if (!slidesEmpty(form) || slides.length < CAROUSEL_MIN_SLIDES) return form
  const filled = withSlides(form, slides)
  return form.source === 'card' && form.picture === null && form.video === null ? { ...filled, source: 'carousel' } : filled
}

/** A slide as it is drawn: the look all slides share, its own words, and its place among the others. */
export interface DrawnSlide {
  style: CardStyle
  colour: CardColour
  shape: CardShape
  headline: string
  text: string
  counter: string
}

const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** The slides as they are drawn and stored, in order. */
export const drawnSlides = (form: Pick<QuickForm, 'card' | 'slides'>): DrawnSlide[] =>
  form.slides.map((slide, index) => ({ style: form.card.style, colour: form.card.colour, shape: form.card.shape, headline: tidy(slide.headline), text: tidy(slide.text), counter: `${index + 1} / ${form.slides.length}` }))

/** What the picture of a slide is made of: it changes when the slide would look different (its number among the others is a part of the picture). */
export const slideSignature = (slide: DrawnSlide): string => JSON.stringify([slide.style, slide.colour, slide.shape, slide.headline, slide.text, slide.counter])

/** The card record a carousel is saved with: the look, the slides, and the first slide's headline as the card's own (it names the post where a card would). */
export function carouselCard(form: Pick<QuickForm, 'card' | 'slides'>): QuickCard {
  const slides = form.slides.map((slide) => ({ headline: tidy(slide.headline), text: tidy(slide.text) }))
  return { style: form.card.style, colour: form.card.colour, shape: form.card.shape, headline: slides[0]?.headline ?? '', headlineEdited: true, slides }
}

/** Stand for the slides that are drawn when the post is saved, one each, so the questions asked before that count every picture of the carousel. */
export const slidesToDraw = (form: Pick<QuickForm, 'slides'>): Attachment[] => form.slides.map((_, index) => ({ name: `slide-${index + 1}.png`, path: `slide:${index + 1}`, mime: 'image/png', sha256: '' }))

// ───────────────────────────── what stops a save ─────────────────────────────

export const TOO_FEW_SLIDES = `A carousel has at least ${CAROUSEL_MIN_SLIDES} slides. Add a slide, or choose one card.`
export const TOO_MANY_SLIDES = `A carousel has at most ${CAROUSEL_MAX_SLIDES} slides. Remove a slide before saving.`
export const slideNeedsHeadline = (number: number): string => `Slide ${number} has no headline. Write one, or remove the slide.`
export const slideTooLong = (number: number): string => `Slide ${number} is too long: a headline holds ${SLIDE_HEADLINE_MAX} characters and a text ${SLIDE_TEXT_MAX}. Shorten it before saving.`

/** Why the carousel cannot be saved as it is, or null: checked before anything is drawn or added to the library, by the rules the core stores by. */
export function carouselReason(form: Pick<QuickForm, 'slides'>): string | null {
  if (form.slides.length < CAROUSEL_MIN_SLIDES) return TOO_FEW_SLIDES
  if (form.slides.length > CAROUSEL_MAX_SLIDES) return TOO_MANY_SLIDES
  for (const [index, slide] of form.slides.entries()) {
    if (slide.headline.trim() === '') return slideNeedsHeadline(index + 1)
    if (characterCount(tidy(slide.headline)) > SLIDE_HEADLINE_MAX || characterCount(tidy(slide.text)) > SLIDE_TEXT_MAX) return slideTooLong(index + 1)
  }
  return null
}
