// The carousel of cards in the post form (owner, 2026-12-05): its rules as pure functions (what a save sends, what a reopened draft shows, how a
// slide is laid out and drawn, what becomes of the AI's cut), and its screens rendered to markup: the source row, the strip with the editor, and
// the preview that goes through the slides. The renderer has no test runner of its own and effects do not run in a static render.

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { inRussian } from '../shared/i18n/markup-fixture'
import { carouselRule, type PostContent } from '../shared/post-format'
import { CARD_PIXELS, type CardSlide, type QuickCard } from '../shared/quick-post'
import type { Attachment, Draft } from '../shared/types'
import type * as Hooks from '../renderer/src/hooks'
import type { PostPreview as PostPreviewComponent } from '../renderer/src/pages/review/PostPreview'
import type { CarouselEditor as CarouselEditorComponent, carouselNotes as CarouselNotes } from '../renderer/src/pages/review/quick/CarouselEditor'
import type { PictureSlot as PictureSlotComponent } from '../renderer/src/pages/review/quick/PictureSlot'
import type { storeSlides as StoreSlides } from '../renderer/src/pages/review/quick/store-card'
import type { SlidesCut } from '../renderer/src/pages/review/quick/use-slides-cut'
import { captionArgs } from '../renderer/src/pages/review/quick/ai/caption-logic'
import { layoutCard, type Measure } from '../renderer/src/pages/review/quick/card-layout'
import { drawCard, type CardContext, type CardGradient } from '../renderer/src/pages/review/quick/draw-card'
import { slideCounter } from '../renderer/src/pages/review/quick/limits'
import { previewContent, slideAltText, slideWithin } from '../renderer/src/pages/review/quick/preview-model'
import {
  TOO_FEW_SLIDES,
  TOO_MANY_SLIDES,
  addSlide,
  canAddSlide,
  canRemoveSlide,
  cardAttachment,
  carouselCard,
  chooseCard,
  chooseCarousel,
  chooseFile,
  drawnSlides,
  emptyQuickForm,
  isCarousel,
  moveSlide,
  needsNewCard,
  quickDirty,
  quickFormOf,
  quickInput,
  quickQuestion,
  quickReason,
  removeSlide,
  selectedAfterMove,
  slideFileName,
  slidesToDraw,
  withCaption,
  withColour,
  withHeadline,
  withProposedSlides,
  withSlide,
  withSlides,
  type DrawnSlide,
  type QuickForm
} from '../renderer/src/pages/review/quick/quick-form'
import { CUT_LABEL, NO_CAPTION_TO_CUT, canUndoCut, cutBlockedReason, cutFate, heldNote } from '../renderer/src/pages/review/quick/slides-cut-logic'

vi.mock('../renderer/src/hooks', async (importOriginal) => {
  const real = await importOriginal<typeof Hooks>()
  return { ...real, useQuery: () => ({ data: undefined, error: null, loading: false, reload: () => undefined }) }
})

let PostPreview: typeof PostPreviewComponent
let CarouselEditor: typeof CarouselEditorComponent
let PictureSlot: typeof PictureSlotComponent
let carouselNotes: typeof CarouselNotes
let storeSlides: typeof StoreSlides
beforeAll(async () => {
  vi.stubGlobal('window', { ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} }, location: { search: '', hash: '' } })
  ;({ PostPreview } = await import('../renderer/src/pages/review/PostPreview'))
  ;({ CarouselEditor, carouselNotes } = await import('../renderer/src/pages/review/quick/CarouselEditor'))
  ;({ PictureSlot } = await import('../renderer/src/pages/review/quick/PictureSlot'))
  ;({ storeSlides } = await import('../renderer/src/pages/review/quick/store-card'))
})

const SLIDES: CardSlide[] = [
  { headline: 'Three facts make a chart', text: 'Your birth date, time and place.' },
  { headline: 'The date', text: 'It sets where the Sun was.' },
  { headline: 'The time', text: '' }
]
const CAPTION = 'A chart is built from three facts.'
const carousel = (slides: readonly CardSlide[] = SLIDES): QuickForm => withSlides(chooseCarousel(withCaption(emptyQuickForm(), CAPTION)), slides)
const stored = (n: number): Attachment => ({ name: `slide-${n}.png`, path: `/media/slide-${n}.png`, mime: 'image/png', sha256: `sha-${n}`, mediaId: `m${n}` })
const savedOf = (form: QuickForm): Draft => {
  const input = quickInput(form, form.slides.map((_, i) => stored(i + 1)))
  return { ...input, postType: 'quick', card: input.card ?? null, attachments: input.attachments ?? [] } as unknown as Draft
}

describe('the carousel in the form', () => {
  it('starts with two slides, the first carrying the headline the card shows, and keeps its slides while another source is shown', () => {
    const card = withHeadline(withCaption(emptyQuickForm(), CAPTION), 'My headline')
    const started = chooseCarousel(card)
    expect(isCarousel(started)).toBe(true)
    expect(started.slides).toEqual([{ headline: 'My headline', text: '' }, { headline: '', text: '' }])
    // A card that follows the caption gives the caption's first line.
    expect(chooseCarousel(withCaption(emptyQuickForm(), 'First line\nmore')).slides[0].headline).toBe('First line')
    const filled = withSlides(started, SLIDES)
    const away = chooseCard(filled)
    expect(away.source).toBe('card')
    expect(away.slides).toEqual(SLIDES)
    expect(chooseCarousel(away).slides).toEqual(SLIDES)
    expect(chooseCarousel(chooseFile(filled, { name: 'p.png', path: '/p.png', mime: 'image/png', sha256: 'p' })).slides).toEqual(SLIDES)
  })

  it('adds a slide after the one being written up to ten, and never removes below two', () => {
    let form = carousel(SLIDES.slice(0, 2))
    expect(canRemoveSlide(form)).toBe(false)
    expect(removeSlide(form, 0)).toBe(form)
    form = addSlide(form, 0)
    expect(form.slides.map((s) => s.headline)).toEqual(['Three facts make a chart', '', 'The date'])
    expect(removeSlide(form, 1).slides).toEqual(SLIDES.slice(0, 2))
    for (let n = form.slides.length; n < 10; n++) form = addSlide(form)
    expect(form.slides).toHaveLength(10)
    expect(canAddSlide(form)).toBe(false)
    expect(addSlide(form)).toBe(form)
  })

  it('moves a slide to another place, and the selection follows its slide', () => {
    const form = carousel()
    const names = (f: QuickForm): string[] => f.slides.map((s) => s.headline)
    expect(names(moveSlide(form, 0, 2))).toEqual(['The date', 'The time', 'Three facts make a chart'])
    expect(names(moveSlide(form, 2, 0))).toEqual(['The time', 'Three facts make a chart', 'The date'])
    expect(moveSlide(form, 0, 0)).toBe(form)
    expect(moveSlide(form, 0, 3)).toBe(form)
    expect(moveSlide(form, -1, 1)).toBe(form)
    expect(selectedAfterMove(0, 0, 2)).toBe(2)
    expect(selectedAfterMove(1, 0, 2)).toBe(0)
    expect(selectedAfterMove(1, 2, 0)).toBe(2)
    expect(selectedAfterMove(2, 0, 1)).toBe(2)
  })

  it('keeps a slide within what it shows: one line each, 80 and 200 characters, an emoji counted once', () => {
    const form = withSlide(carousel(), 0, { headline: `Two\nlines ${'x'.repeat(100)}`, text: '😀'.repeat(250) })
    expect(form.slides[0].headline.startsWith('Two lines ')).toBe(true)
    expect([...form.slides[0].headline]).toHaveLength(80)
    expect([...form.slides[0].text]).toHaveLength(200)
    expect(withSlide(form, 9, { headline: 'x' })).toBe(form)
    expect(slideCounter('😀😀', 80)).toEqual({ used: 2, full: false, label: '2 / 80 characters' })
    expect(slideCounter('x'.repeat(80), 80).full).toBe(true)
  })

  it('says in words why saving is stopped: no caption, a slide without a headline, too few or too many slides', () => {
    expect(quickReason(carousel())).toBeNull()
    expect(quickReason(withSlide(carousel(), 1, { headline: '  ' }))).toBe('Slide 2 has no headline. Write one, or remove the slide.')
    expect(quickReason({ ...carousel(), slides: SLIDES.slice(0, 1) })).toBe(TOO_FEW_SLIDES)
    expect(quickReason({ ...carousel(), slides: Array.from({ length: 11 }, () => SLIDES[0]) })).toBe(TOO_MANY_SLIDES)
    expect(quickReason({ ...carousel(), slides: [{ headline: 'h'.repeat(81), text: '' }, SLIDES[1]] })).toMatch(/^Slide 1 is too long/)
    // Slides left under another source never stop a save of that source.
    expect(quickReason(chooseCard(withSlide(carousel(), 1, { headline: '' })))).toBeNull()
  })
})

describe('what a save of a carousel sends', () => {
  it('one picture for each slide, in order, with the look and the slides in the card; the questions asked before count every slide', () => {
    const form = withColour(carousel(), 'ocean')
    const question = quickQuestion(form)
    expect(question.attachments).toEqual(slidesToDraw(form))
    expect(question.attachments!.map((a) => a.path)).toEqual(['slide:1', 'slide:2', 'slide:3'])
    expect(question).not.toHaveProperty('card')
    const pictures = [stored(1), stored(2), stored(3)]
    const input = quickInput(form, pictures)
    expect(input.attachments).toEqual(pictures)
    expect(input).toMatchObject({ postType: 'quick', title: null, markup: 'legacy', text: CAPTION, altText: null, userTags: [] })
    expect(input.card).toEqual({ style: form.card.style, colour: 'ocean', shape: form.card.shape, headline: 'Three facts make a chart', headlineEdited: true, slides: SLIDES })
    expect(carouselCard({ card: form.card, slides: [{ headline: '  Spaced   out ', text: ' t ' }, SLIDES[1]] }).slides![0]).toEqual({ headline: 'Spaced out', text: 't' })
  })

  it('draws and stores every slide, one after another, each with its number among the others', async () => {
    const drawn: { slide: DrawnSlide; number: number }[] = []
    const pictures = await storeSlides('p1', carousel(), async (_product, slide, number) => {
      drawn.push({ slide, number })
      return stored(number)
    })
    expect(pictures.map((p) => p.mediaId)).toEqual(['m1', 'm2', 'm3'])
    expect(drawn.map((d) => [d.number, d.slide.headline, d.slide.text, d.slide.counter])).toEqual([
      [1, 'Three facts make a chart', 'Your birth date, time and place.', '1 / 3'],
      [2, 'The date', 'It sets where the Sun was.', '2 / 3'],
      [3, 'The time', '', '3 / 3']
    ])
    expect(slideFileName(2, 'The date')).toMatch(/^slide-2.*\.png$/)
  })

  it('a saved carousel reopens as a carousel with its slides and its look, and is drawn again only when a slide would look different', () => {
    const form = withColour(carousel(), 'berry')
    const saved = savedOf(form)
    const reopened = quickFormOf(saved)
    expect(reopened.source).toBe('carousel')
    expect(reopened.slides).toEqual(SLIDES)
    expect(reopened.card).toMatchObject({ colour: 'berry', style: form.card.style, shape: form.card.shape })
    expect(quickDirty(reopened, saved)).toBe(false)
    expect(needsNewCard(reopened, saved)).toBe(false)
    expect(cardAttachment(reopened, saved)).toEqual(saved.attachments)
    // The caption alone changes no picture.
    expect(needsNewCard(withCaption(reopened, 'Other words'), saved)).toBe(false)
    expect(quickDirty(withCaption(reopened, 'Other words'), saved)).toBe(true)
    // A word, the order, the number of slides and the look each do: the number of a slide is a part of its picture.
    for (const changed of [withSlide(reopened, 2, { text: 'Now with text' }), moveSlide(reopened, 0, 1), addSlide(reopened), withColour(reopened, 'ocean')]) {
      expect(needsNewCard(changed, saved)).toBe(true)
      expect(cardAttachment(changed, saved)).toEqual(slidesToDraw(changed))
    }
    // A post saved with one card opens as the card it was.
    const card: QuickCard = { style: 'bold', colour: 'indigo', shape: 'square', headline: 'One', headlineEdited: true }
    expect(quickFormOf({ ...saved, card, attachments: [stored(1)] }).source).toBe('card')
  })
})

const fake: Measure = (text, font) => Array.from(text).length * Number(/(\d+)px/.exec(font)?.[1] ?? 10) * 0.5

describe('a slide is the card with a text and its number', () => {
  it('lays the text under the headline, smaller, inside the card, and the number in the bottom corner; a card without them is laid out as before', () => {
    for (const shape of ['square', 'portrait', 'wide'] as const) {
      const size = CARD_PIXELS[shape]
      const plain = layoutCard('Three facts make a chart', 'bold', shape, fake)
      expect(plain.body).toBeNull()
      expect(plain.counter).toBeNull()
      expect(layoutCard('Three facts make a chart', 'bold', shape, fake, {})).toEqual(plain)
      const slide = layoutCard('Three facts make a chart', 'bold', shape, fake, { text: 'Your birth date, your birth time and the place you were born in.', counter: '2 / 4' })
      const body = slide.body!
      expect(body.lines.length).toBeGreaterThan(0)
      expect(body.fontSize).toBeLessThan(slide.fontSize)
      const lastHeadline = slide.lines.at(-1)!
      expect(body.lines[0].y).toBeGreaterThan(lastHeadline.y)
      for (const line of body.lines) {
        expect(line.y).toBeLessThan(size.height)
        expect(fake(line.text, body.font)).toBeLessThanOrEqual(size.width)
      }
      expect(slide.counter).toMatchObject({ text: '2 / 4' })
      expect(slide.counter!.x).toBeLessThanOrEqual(size.width)
      expect(slide.counter!.y).toBeGreaterThan(body.lines.at(-1)!.y)
      expect(slide.counter!.y).toBeLessThan(size.height)
    }
  })

  it('keeps a long headline and a long text on the card: the text is cut with an ellipsis before the headline shrinks out of sight', () => {
    const wide: Measure = (text, font) => fake(text, font) * 2
    const slide = layoutCard('headline '.repeat(9).trim(), 'minimal', 'wide', wide, { text: 'word '.repeat(40).trim(), counter: '10 / 10' })
    const size = CARD_PIXELS.wide
    expect(slide.lines.length).toBeGreaterThan(0)
    expect(slide.lines[0].text.startsWith('headline')).toBe(true)
    const body = slide.body!
    expect(body.truncated).toBe(true)
    for (const line of [...slide.lines, ...body.lines]) {
      expect(line.y).toBeGreaterThan(0)
      expect(line.y).toBeLessThan(size.height)
    }
    // What is left of the text ends with an ellipsis, so the owner sees it was cut; with no room for a line of it, it is left out whole.
    if (body.lines.length > 0) expect(body.lines.at(-1)!.text.endsWith('…')).toBe(true)
    // A short text on the same card is shown whole.
    expect(layoutCard('The date', 'minimal', 'wide', fake, { text: 'It sets where the Sun was.' }).body).toMatchObject({ truncated: false })
  })

  it('draws the headline, then the text, then the number, with the one drawing the card has', () => {
    const texts: { text: string; font: string; align: string }[] = []
    const state = { fillStyle: '' as string | CardGradient, font: '', textAlign: 'left', textBaseline: 'alphabetic', globalAlpha: 1 }
    const saved: (typeof state)[] = []
    const ctx = {
      ...state,
      createLinearGradient: () => ({ addColorStop: () => undefined }),
      fillRect: () => undefined,
      fillText: (text: string) => void texts.push({ text, font: ctx.font, align: ctx.textAlign }),
      beginPath: () => undefined,
      arc: () => undefined,
      fill: () => undefined,
      save: () => void saved.push({ fillStyle: ctx.fillStyle as string | CardGradient, font: ctx.font, textAlign: ctx.textAlign, textBaseline: ctx.textBaseline, globalAlpha: ctx.globalAlpha }),
      restore: () => void Object.assign(ctx, saved.pop())
    } as unknown as CardContext
    const layout = layoutCard('The date', 'minimal', 'square', fake, { text: 'It sets where the Sun was.', counter: '2 / 3' })
    drawCard(ctx, layout, 'ocean')
    const order = texts.map((t) => t.text)
    expect(order.indexOf('The date')).toBeGreaterThanOrEqual(0)
    expect(order.indexOf(layout.body!.lines[0].text)).toBeGreaterThan(order.indexOf('The date'))
    expect(order.at(-1)).toBe('2 / 3')
    expect(texts.at(-1)).toMatchObject({ font: layout.counter!.font, align: 'right' })
    expect(texts.find((t) => t.text === layout.body!.lines[0].text)!.font).toBe(layout.body!.font)
  })
})

describe('"Cut the caption into slides with AI": what becomes of the answer', () => {
  const asked = { caption: CAPTION, slides: SLIDES.slice(0, 2) }
  it('is off in words without a caption', () => {
    expect(cutBlockedReason('  ')).toBe(NO_CAPTION_TO_CUT)
    expect(cutBlockedReason(CAPTION)).toBeNull()
  })

  it('goes in when nothing moved, and is held, never dropped, when the owner changed the slides or the caption or the post is being saved', () => {
    expect(cutFate(asked, { ...asked, locked: false })).toBe('apply')
    expect(cutFate(asked, { caption: CAPTION, slides: [{ ...SLIDES[0], text: 'typed meanwhile' }, SLIDES[1]], locked: false })).toBe('slides_changed')
    expect(cutFate(asked, { caption: `${CAPTION} More.`, slides: asked.slides, locked: false })).toBe('caption_changed')
    expect(cutFate(asked, { ...asked, locked: true })).toBe('locked')
    expect(heldNote('apply')).toBeNull()
    for (const fate of ['slides_changed', 'caption_changed', 'locked'] as const) expect(heldNote(fate)).toContain('They are kept here')
  })

  it('offers Undo only while the slides are still exactly the AI\'s, and Undo puts back what the owner had', () => {
    const before = carousel(SLIDES.slice(0, 2))
    const cut = withSlides(before, SLIDES)
    const applied = { slides: cut.slides, before: before.slides }
    expect(canUndoCut(cut.slides, applied)).toBe(true)
    expect(canUndoCut(withSlide(cut, 0, { headline: 'Mine now' }).slides, applied)).toBe(false)
    expect(canUndoCut(cut.slides, null)).toBe(false)
    expect(withSlides(cut, applied.before).slides).toEqual(SLIDES.slice(0, 2))
  })
})

describe('slides that arrive with a post written from an idea of the Studio', () => {
  it('make the post a carousel when it has no picture of its own, and wait under "Carousel" when a picture or a video was already chosen', () => {
    const empty = withCaption(emptyQuickForm(), CAPTION)
    const arrived = withProposedSlides(empty, SLIDES)
    expect(arrived.source).toBe('carousel')
    expect(arrived.slides).toEqual(SLIDES)
    const own = chooseFile(empty, { name: 'p.png', path: '/p.png', mime: 'image/png', sha256: 'p' })
    const kept = withProposedSlides(own, SLIDES)
    expect(kept.source).toBe('picture')
    expect(kept.slides).toEqual(SLIDES)
    expect(chooseCarousel(kept).slides).toEqual(SLIDES)
  })

  it('never write over slides the owner already wrote, and a single slide is not a carousel', () => {
    const mine = carousel(SLIDES.slice(0, 2))
    expect(withProposedSlides(mine, [SLIDES[2], SLIDES[1]])).toBe(mine)
    const empty = emptyQuickForm()
    expect(withProposedSlides(empty, SLIDES.slice(0, 1))).toBe(empty)
  })

  it('the form says it can show a carousel only when it asks for the whole post, and never with a video', () => {
    const post = { productId: 'p1', channelId: 'c1', platform: 'instagram', caption: '', angle: '', headline: '', video: false }
    expect(captionArgs({ ...post, propose: true }, '')).toMatchObject({ propose: true, carousel: true })
    expect(captionArgs(post, '')).not.toHaveProperty('carousel')
    expect(captionArgs({ ...post, video: true, propose: true }, '')).not.toHaveProperty('carousel')
    expect(captionArgs({ ...post, caption: 'Mine.', propose: true }, 'shorter')).not.toHaveProperty('carousel')
  })
})

describe('the channels and the carousel', () => {
  it('says for every ticked platform what it does with the slides, each platform once, from the one table of the platforms', () => {
    expect(carouselNotes(['instagram', 'facebook', 'instagram', 'threads'], 4)).toEqual([
      { platform: 'instagram', ...carouselRule('instagram', 4) },
      { platform: 'facebook', ...carouselRule('facebook', 4) },
      { platform: 'threads', ...carouselRule('threads', 4) }
    ])
    expect(carouselNotes([], 4)).toEqual([])
    expect(carouselNotes(['x'], 5)[0]).toMatchObject({ fits: false })
  })
})

const live = (form: QuickForm) => drawnSlides(form).map((slide, index) => ({ url: `blob:slide-${index + 1}`, alt: slideAltText(slide, index + 1, form.slides.length) }))
const noCut: SlidesCut = { run: () => undefined, busy: false, error: null, blocked: null, reason: null, off: false, held: null, useHeld: () => undefined, undoable: false, undo: () => undefined }
const editor = (form: QuickForm, over: { selected?: number; cut?: SlidesCut; platforms?: string[]; disabled?: boolean } = {}): string =>
  renderToStaticMarkup(
    createElement(CarouselEditor, { form, onChange: () => undefined, platforms: over.platforms ?? ['instagram', 'facebook'], live: live(form), selected: over.selected ?? 1, onSelect: () => undefined, cut: over.cut ?? noCut, disabled: over.disabled ?? false })
  )
const tag = (html: string, testId: string): string => new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`).exec(html)?.[0] ?? ''

describe('the carousel on the screen', () => {
  it('shows the strip with every slide as it is drawn, the slide being written, its place, and the look all slides share', () => {
    const form = carousel()
    const html = editor(form)
    expect(html).toContain('data-slides="3"')
    for (const n of [1, 2, 3]) expect(html).toContain(`data-testid="quick-slide-${n}"`)
    expect(html).toContain('blob:slide-3')
    expect(tag(html, 'quick-slide-2')).toContain('aria-selected="true"')
    expect(tag(html, 'quick-slide-1')).toContain('aria-selected="false"')
    expect(tag(html, 'quick-slide-2')).toContain('draggable="true"')
    expect(html).toContain('Slide 2 of 3')
    expect(html).toContain('value="The date"')
    expect(html).toContain('It sets where the Sun was.</textarea>')
    expect(html).toContain('8 / 80 characters')
    expect(html).toContain('26 / 200 characters')
    expect(html).toContain('Look, shared by all slides')
    expect(html).toContain(CUT_LABEL)
    // What each ticked channel does with the slides is said before the save.
    expect(html).toContain(carouselRule('instagram', 3).line)
    expect(html).toContain(carouselRule('facebook', 3).line)
    // The owner's words are never translated; the application's are.
    const russian = inRussian(html)
    expect(russian).toContain('Слайд 2 из 3')
    expect(russian).toContain('The date')
    expect(russian).toContain('Разбить подпись на слайды с ИИ')
    expect(russian).toContain('Facebook показывает 3 слайда вместе')
    expect(russian).not.toContain('Look, shared')
  })

  it('turns off what cannot be done: moving the first slide left and the last right, removing below two, adding above ten', () => {
    const three = carousel()
    expect(tag(editor(three, { selected: 0 }), 'quick-slide-left')).toContain('disabled')
    expect(tag(editor(three, { selected: 0 }), 'quick-slide-right')).not.toContain('disabled')
    expect(tag(editor(three, { selected: 2 }), 'quick-slide-right')).toContain('disabled')
    expect(tag(editor(three), 'quick-slide-remove')).not.toContain('disabled')
    const two = editor(carousel(SLIDES.slice(0, 2)))
    expect(tag(two, 'quick-slide-remove')).toContain('disabled')
    expect(two).toContain('A carousel has at least 2 slides. For one picture choose “Card”.')
    const ten = editor({ ...carousel(), slides: Array.from({ length: 10 }, (_, i) => ({ headline: `Slide ${i + 1}`, text: '' })) })
    expect(tag(ten, 'quick-slide-add')).toContain('disabled')
    expect(tag(ten, 'quick-slide-add')).toContain('A carousel has at most 10 slides')
    // While the post is being saved nothing can be changed.
    expect(tag(editor(three, { disabled: true }), 'quick-slide-headline')).toContain('disabled')
  })

  it('shows the AI\'s cut in each state: working, failed with Try again, held with "Use the AI\'s slides", done with Undo, and off with why', () => {
    const form = carousel()
    const busy = editor(form, { cut: { ...noCut, busy: true, off: true } })
    expect(busy).toContain('Cutting…')
    expect(busy).toContain('data-testid="quick-slides-ai-busy"')
    const failed = editor(form, { cut: { ...noCut, error: 'The engine stopped answering.' } })
    expect(failed).toContain('The engine stopped answering.')
    expect(failed).toContain('data-testid="quick-slides-ai-retry"')
    const held = editor(form, { cut: { ...noCut, held: { note: heldNote('slides_changed')! } } })
    expect(held).toContain('data-testid="quick-slides-ai-use"')
    expect(held).toContain('They are kept here')
    expect(held).not.toContain('quick-slides-ai-undo"')
    const done = editor(form, { cut: { ...noCut, undoable: true } })
    expect(done).toContain('data-testid="quick-slides-ai-undo"')
    const off = editor(form, { cut: { ...noCut, off: true, reason: NO_CAPTION_TO_CUT } })
    expect(off).toContain(NO_CAPTION_TO_CUT)
    expect(tag(off, 'quick-slides-ai-button')).toContain('disabled')
    expect(inRussian(held)).toContain('Взять слайды ИИ')
  })

  it('refuses in red a channel that cannot take the slides', () => {
    const html = editor({ ...carousel(), slides: Array.from({ length: 5 }, (_, i) => ({ headline: `Slide ${i + 1}`, text: '' })) }, { platforms: ['x'], selected: 0 })
    expect(html).toContain('X takes at most 4 pictures in a post; this carousel has 5. Remove a slide.')
    expect(html).toContain('data-fits="false"')
  })

  it('offers "Carousel" as the fourth source beside the card, the own picture and the video', () => {
    const form = carousel()
    const html = renderToStaticMarkup(
      createElement(PictureSlot, { form, onChange: () => undefined, productId: 'p1', platforms: ['instagram'], live: null, liveSlides: live(form), slideAt: 0, onSlideAt: () => undefined, cut: noCut, disabled: false })
    )
    for (const source of ['card', 'picture', 'video', 'carousel']) expect(html).toContain(`data-testid="quick-source-${source}"`)
    expect(html).toContain('data-testid="quick-carousel"')
    expect(inRussian(html)).toContain('Карусель')
  })
})

describe('the preview of a carousel', () => {
  const sketch = (platform: string, at: number, form = carousel()): string => {
    const { content } = previewContent(form)
    return renderToStaticMarkup(createElement(PostPreview, { content: content as PostContent, channelPlatform: platform, platforms: [platform], author: { name: 'Vivaa', target: '@vivaa' }, liveSlides: live(form), slideAt: at, onSlideAt: () => undefined }))
  }

  it('shows one slide at a time with its place among the others, and the buttons to go through them', () => {
    const second = sketch('instagram', 1)
    expect(second).toContain('data-swipe="yes"')
    expect(second).toContain('data-slide="2"')
    expect(second).toContain('blob:slide-2')
    expect(second).not.toContain('blob:slide-1')
    expect(second).toContain('data-testid="preview-slide-count">2 / 3<')
    expect(tag(second, 'preview-slide-prev')).not.toContain('disabled')
    expect(tag(second, 'preview-slide-next')).not.toContain('disabled')
    expect(tag(sketch('instagram', 0), 'preview-slide-prev')).toContain('disabled')
    expect(tag(sketch('instagram', 2), 'preview-slide-next')).toContain('disabled')
    // A place past the end (a slide was removed) shows the last slide.
    expect(sketch('instagram', 7)).toContain('data-slide="3"')
    expect(slideWithin(7, 3)).toBe(2)
    expect(inRussian(second)).toContain('Следующий слайд')
  })

  it('says under the sketch what the platform makes of the slides', () => {
    expect(sketch('facebook', 0)).toContain(carouselRule('facebook', 3).line)
    expect(sketch('instagram', 0)).toContain(carouselRule('instagram', 3).line)
  })

  it('a post with one picture has no slides to go through', () => {
    const html = renderToStaticMarkup(createElement(PostPreview, { content: previewContent(withCaption(emptyQuickForm(), CAPTION)).content, channelPlatform: 'instagram', platforms: ['instagram'], author: { name: 'Vivaa', target: '@vivaa' }, livePicture: { url: 'blob:card', alt: 'Card' } }))
    expect(html).not.toContain('data-swipe')
    expect(html).not.toContain('preview-slide-count')
  })
})
