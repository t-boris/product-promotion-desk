// What the quick-post composer holds while the owner works (REQ-002, REQ-003): the caption, the card, the picture the owner chose instead of the
// card, and what each of them becomes in a draft. Pure, so every rule of the form (when the headline follows the caption, when the picture is a
// card, what a save sends, what stops it) is tested without the screen.

import type { DraftInput } from '../../../../../shared/api'
import { normalizeAltText } from '../../../../../shared/instagram-media'
import { characterCount } from '../../../../../shared/post-format'
import { CARD_HEADLINE_MAX, CAROUSEL_MAX_SLIDES, CAROUSEL_MIN_SLIDES, cardHeadline, DEFAULT_CARD, SLIDE_HEADLINE_MAX, SLIDE_TEXT_MAX, type CardColour, type CardShape, type CardSlide, type CardStyle, type QuickCard } from '../../../../../shared/quick-post'
import { isVideoMime, type Attachment, type Draft, type InstagramPostForm, type InstagramUserTag, type VideoAs, type VideoCover } from '../../../../../shared/types'

/**
 * `card`: the app draws the picture from the headline (the default). `picture`: the owner's own, an AI illustration, a file or a library picture.
 * `video`: one video instead of a picture (a Reel on Instagram, a video post or a Reel on Facebook, a video post on Threads).
 * `carousel`: several cards of one look, swiped one after another: the app draws each slide from its headline and its short text.
 */
export type PictureSource = 'card' | 'picture' | 'video' | 'carousel'

export interface QuickForm {
  caption: string
  /** Style, colour, shape and the headline the owner typed. What is drawn is `drawnCard`: the headline follows the caption until the owner edits it. */
  card: QuickCard
  source: PictureSource
  /** The picture of the library the owner chose. Kept when the owner goes back to the card, so changing their mind loses nothing. */
  picture: Attachment | null
  /** The video of the library the owner chose; kept the same way while another source is shown. */
  video: Attachment | null
  /**
   * The slides of the carousel, in order; kept the same way while another source is shown. Empty until the owner first opens "Carousel" (it then
   * starts with two) or the AI fills them. They share the card's style, colour and shape.
   */
  slides: CardSlide[]
  /** How a Facebook Page publishes the video through its API: null is the usual video post, `reel` a Reel (DEC-092). Sent only with the video. */
  videoAs: VideoAs | null
  /** The cover of the video: the frame the owner chose and its moment; null: each site's own choice. It belongs to the video, and goes with it. */
  videoCover: VideoCover | null
  /** A link a saved draft carries. The composer has no field for it (a link goes in the caption), so a saved one stays as it was. */
  link: string | null
  /**
   * What the AI's helps work with and the post does not keep (REQ-004): the angle the owner chose from the trends, and the description an illustration
   * is made from. They live in the form so that switching to an article and back loses neither, and they are no part of what is saved or of what is
   * changed: only the owner's words, the card and the picture are.
   */
  angle: string
  illustrationWish: string
  /** Instagram API options (DEC-097): Story vs Feed post, picture alt text, and people tags (shown on single-channel Instagram API posts). */
  postForm: InstagramPostForm | null
  altText: string
  userTags: InstagramUserTag[]
}

export const emptyQuickForm = (): QuickForm => ({
  caption: '',
  card: { ...DEFAULT_CARD },
  source: 'card',
  picture: null,
  video: null,
  slides: [],
  videoAs: null,
  videoCover: null,
  link: null,
  angle: '',
  illustrationWish: '',
  postForm: null,
  altText: '',
  userTags: []
})

/**
 * A saved quick post as the form: its card parameters when the picture is a card, its slides when it is a carousel, its video when it has one, its
 * picture otherwise. A draft that is not a quick post (or none) gives the empty form, so the form never shows an article's title as a caption.
 */
export function quickFormOf(draft: Draft | null): QuickForm {
  if (!draft || draft.postType !== 'quick') return emptyQuickForm()
  const first = draft.attachments[0] ?? null
  const video = first && isVideoMime(first.mime) ? first : null
  const picture = draft.card || video ? null : first
  // A carousel keeps its look in the card and its slides beside it: the card's own headline is free again for the owner's one card.
  const slides = draft.card?.slides
  const card: QuickCard = draft.card ? (slides ? { style: draft.card.style, colour: draft.card.colour, shape: draft.card.shape, headline: '', headlineEdited: false } : { ...draft.card }) : { ...DEFAULT_CARD }
  return {
    caption: draft.text,
    card,
    source: slides ? 'carousel' : draft.card ? 'card' : video ? 'video' : picture ? 'picture' : 'card',
    picture,
    video,
    slides: slides ? slides.map((slide) => ({ ...slide })) : [],
    videoAs: video ? (draft.videoAs ?? null) : null,
    videoCover: video ? (draft.videoCover ?? null) : null,
    link: draft.link,
    angle: '',
    illustrationWish: '',
    postForm: draft.postForm ?? null,
    altText: draft.altText ?? '',
    userTags: draft.userTags ?? []
  }
}

/** True when the picture of the post is the card the app draws. */
export const isCardPicture = (form: QuickForm): boolean => form.source === 'card'

/** True when the pictures of the post are the slides the app draws. */
export const isCarousel = (form: Pick<QuickForm, 'source'>): boolean => form.source === 'carousel'

/** The card as it is drawn: the owner's headline once they edited it, otherwise the first line of the caption. */
export const drawnCard = (form: QuickForm): QuickCard => ({ ...form.card, headline: cardHeadline(form.card, form.caption) })

// ───────────────────────────── changes ─────────────────────────────

export const withCaption = (form: QuickForm, caption: string): QuickForm => ({ ...form, caption })

/**
 * A picture or a video of the session's material as the post's own, when the form was opened from a session of the Studio. Only into a form the
 * owner has not given a picture or a video yet: what they chose is never replaced.
 */
export function withMaterial(form: QuickForm, file: Attachment): QuickForm {
  if (form.picture !== null || form.video !== null) return form
  return isVideoMime(file.mime) ? { ...form, source: 'video', video: file } : { ...form, source: 'picture', picture: file }
}

export const withAngle = (form: QuickForm, angle: string): QuickForm => ({ ...form, angle })
export const withIllustrationWish = (form: QuickForm, illustrationWish: string): QuickForm => ({ ...form, illustrationWish })

/** The most a headline holds, counted like every limit (an emoji is one character): what the core refuses to store beyond. */
export const clampHeadline = (headline: string): string => [...headline].slice(0, CARD_HEADLINE_MAX).join('')

/**
 * The owner typed in the headline field: from now on the headline is theirs and never follows the caption again. The field stops at the limit
 * the core stores (a longer one was drawn and added to the library before the core refused the draft, and left a picture nobody uses).
 */
export const withHeadline = (form: QuickForm, headline: string): QuickForm => ({ ...form, card: { ...form.card, headline: clampHeadline(headline), headlineEdited: true } })

/** Takes the headline from the caption again, as it was before the owner edited it. */
export const followCaption = (form: QuickForm): QuickForm => ({ ...form, card: { ...form.card, headline: '', headlineEdited: false } })

export const withStyle = (form: QuickForm, style: CardStyle): QuickForm => ({ ...form, card: { ...form.card, style } })
export const withColour = (form: QuickForm, colour: CardColour): QuickForm => ({ ...form, card: { ...form.card, colour } })
export const withShape = (form: QuickForm, shape: CardShape): QuickForm => ({ ...form, card: { ...form.card, shape } })

/** Style, colour and shape together, any of them: what a help that proposes a look sets in one change. */
export const withLook = (form: QuickForm, look: { style?: CardStyle; colour?: CardColour; shape?: CardShape }): QuickForm => ({
  ...form,
  card: { ...form.card, style: look.style ?? form.card.style, colour: look.colour ?? form.card.colour, shape: look.shape ?? form.card.shape }
})

/**
 * What the picture is, in the words the helps know (`QuickPictureSource`): the card the app draws; a picture the owner chose, made or pasted (the AI cannot
 * change it); no picture yet, where the AI can propose the description of one to make; a video the owner chose; or nothing chosen in the Video tab yet.
 * Pure, so the mapping is tested once.
 */
export function pictureSourceOf(form: Pick<QuickForm, 'source' | 'picture' | 'video'>): 'card' | 'illustration' | 'file' | 'video' | 'none' {
  if (form.source === 'card') return 'card'
  // The slides are the owner's own pictures as far as a help is concerned: none of them proposes a slide (the carousel has its own cut).
  if (form.source === 'carousel') return 'file'
  // The Video tab with no video yet shows nothing: the AI is told that, never that a video was chosen.
  if (form.source === 'video') return form.video ? 'video' : 'none'
  return form.picture ? 'file' : 'illustration'
}

/** The card makes the picture again (the default). */
export const chooseCard = (form: QuickForm): QuickForm => ({ ...form, source: 'card' })

// ───────────────────────────── the carousel ─────────────────────────────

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
  const first = form.slides[0] ?? { headline: clampSlideHeadline(drawnCard(form).headline), text: '' }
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

/** The owner's own picture makes the picture: an illustration, a file or a library picture. */
export const choosePicture = (form: QuickForm, picture: Attachment | null = form.picture): QuickForm => ({ ...form, source: 'picture', picture })

/** The picture is taken out; the card is not touched. */
export const withoutPicture = (form: QuickForm): QuickForm => ({ ...form, picture: null })

/** The video is taken out of the post ("Remove from the post"), and with it how it was to be published and its cover; the post stays on "Video", empty. */
export const withoutVideo = (form: QuickForm): QuickForm => ({ ...form, video: null, videoAs: null, videoCover: null })

const keyOf = (a: Attachment): string => a.mediaId ?? a.path

/** The file the post carries now, the card aside: the picture or the video of the source shown. */
const ownFile = (form: QuickForm): Attachment | null => (form.source === 'video' ? form.video : form.source === 'picture' ? form.picture : null)

/** A video makes the post instead of a picture: one the owner chose now, or the one chosen before. A different video is a new choice of its form too. */
export const chooseVideo = (form: QuickForm, video: Attachment | null = form.video): QuickForm => ({
  ...form,
  source: 'video',
  video,
  videoAs: video && form.video && keyOf(video) === keyOf(form.video) ? form.videoAs : null,
  // A cover is a frame of one video: another video has none yet.
  videoCover: video && form.video && keyOf(video) === keyOf(form.video) ? form.videoCover : null
})

/** The owner chose the cover of the video (a frame and its moment), or took the choice off (null). */
export const withVideoCover = (form: QuickForm, videoCover: VideoCover | null): QuickForm => ({ ...form, videoCover })

/** The owner chose how the video is published (a Facebook Page through its API): the usual video post (null) or a Reel. */
export const withVideoAs = (form: QuickForm, videoAs: VideoAs | null): QuickForm => ({ ...form, videoAs })

/** What a file the owner chose becomes: a video goes to the video, anything else is the picture. */
export const chooseFile = (form: QuickForm, file: Attachment): QuickForm => (isVideoMime(file.mime) ? chooseVideo(form, file) : choosePicture(form, file))

/**
 * Whether the owner chooses how the video goes out (a video post or a Reel): only for the video of a post to one channel (`channels`, the count ticked)
 * that publishes a Reel (`takesReel`: a Facebook Page through its API, DEC-092). With several channels ticked each goes out as its platform's video post,
 * and the form's choice is not sent. The composer, the new-post form and the review of a saved post all ask this one rule.
 */
export function reelChoice(takesReel: boolean, channels: number, form: Pick<QuickForm, 'source' | 'video'>): boolean {
  return takesReel && channels === 1 && form.source === 'video' && form.video !== null
}

/**
 * The form as it is shown in the preview, saved and compared with the saved draft: the choice of a Reel counts only where it is offered (`reelChoice`).
 * Hidden, it is kept in the form (ticking the one Page again shows it as it was) but nothing says or sends it, so the preview never promises a Reel the
 * save would not send, and a saved Reel on a channel that no longer publishes one is offered for saving without it.
 */
export const formAsSent = (form: QuickForm, reelShown: boolean): QuickForm => (reelShown || form.videoAs === null ? form : { ...form, videoAs: null })

/**
 * The form of a saved quick post as it is compared and saved in its review: its one channel publishes a Reel (`takesReel`) or not, and null while the
 * channel's answer has not come, when the saved choice is kept as it is (a saved Reel is not shown as changed, nor saved without it, in the meantime).
 */
export const reviewedForm = (form: QuickForm, takesReel: boolean | null): QuickForm => (takesReel === null ? form : formAsSent(form, reelChoice(takesReel, 1, form)))

/**
 * A Reel was chosen for the video, the post still goes to Facebook, and the choice is not offered there now (another channel ticked, or the Page no
 * longer publishes a Reel): Facebook gets the video as a video post, and the owner is told so. Without Facebook the Reel was never theirs to lose.
 */
export const reelSetAside = (form: QuickForm, reelShown: boolean, platforms: readonly string[]): boolean =>
  form.source === 'video' && form.video !== null && form.videoAs === 'reel' && !reelShown && platforms.includes('facebook')

/** Said under the video when `reelSetAside`: why the Reel chosen before is not sent. */
export const REEL_SET_ASIDE = 'The Reel chosen before is not offered here: Facebook gets the video as a video post.'

/** The post is a picture (the card, the slides or the owner's own): alt text and people tags are a picture's, and a video post carries neither (as in the article editor). */
const isPicturePost = (form: Pick<QuickForm, 'source'>): boolean => form.source !== 'video'

// ───────────────────────────── what the form becomes ─────────────────────────────

/** Stands for the card that is drawn when the post is saved: the questions asked before that (where it fits, whether it can be saved) count it as the one picture. */
export const CARD_TO_DRAW: Attachment = { name: 'card.png', path: '', mime: 'image/png', sha256: '' }

/**
 * The draft this form makes. `drawn` is the picture of the card once it was drawn and stored (a save renders it first); without it the card is
 * `CARD_TO_DRAW`, which is enough to ask a question but is never saved. For a carousel `drawn` is the pictures of its slides, in order
 * (`slidesToDraw` stands for them until they are drawn).
 */
export function quickInput(form: QuickForm, drawn: Attachment | readonly Attachment[] = isCarousel(form) ? slidesToDraw(form) : CARD_TO_DRAW): DraftInput {
  const card = isCardPicture(form)
  const carousel = isCarousel(form)
  const own = ownFile(form)
  const pictures = Array.isArray(drawn) ? [...(drawn as readonly Attachment[])] : [drawn as Attachment]
  const attachments = card || carousel ? pictures : own ? [own] : []
  const isStory = form.postForm === 'story' && attachments.length === 1
  // Alt text and people tags set for a picture stay in the form but are not sent with a video: hidden there, they could only stop the save.
  const tagged = !isStory && isPicturePost(form)
  return {
    title: null,
    text: form.caption.trim(),
    link: form.link,
    attachments,
    markup: 'legacy',
    postType: 'quick',
    card: carousel ? carouselCard(form) : card ? drawnCard(form) : null,
    videoAs: form.source === 'video' && form.video ? form.videoAs : null,
    videoCover: form.source === 'video' && form.video ? form.videoCover : null,
    postForm: isStory ? 'story' : null,
    altText: tagged ? normalizeAltText(form.altText) : null,
    userTags: tagged ? form.userTags : []
  }
}

/**
 * What the channels are asked about the post: its words and its picture or video, never the card's colours (changing a colour does not change what fits
 * where), never the choice of a Reel, which is made for one Facebook Page after the channel is ticked, and never the cover of the video (no channel refuses one).
 */
export function quickQuestion(form: QuickForm): DraftInput {
  const { card: _card, videoAs: _videoAs, videoCover: _videoCover, ...question } = quickInput(form)
  return question
}

/**
 * The picture a saved quick post already has, while the card needs no new drawing (so nothing is drawn or stored until the owner saves); the stand-in
 * for the card to be drawn otherwise. Undefined for a picture of the owner's own (`quickInput` then uses it).
 */
export function cardAttachment(form: QuickForm, saved: Draft | null): Attachment | readonly Attachment[] | undefined {
  if (isCarousel(form)) return needsNewCard(form, saved) ? slidesToDraw(form) : saved?.attachments
  if (!isCardPicture(form)) return undefined
  return needsNewCard(form, saved) ? CARD_TO_DRAW : saved?.attachments[0]
}

/** What the picture of the card is made of: it changes when the picture would look different, and for nothing else. */
export const cardSignature = (card: QuickCard): string => JSON.stringify([card.style, card.colour, card.shape, card.headline])

/** The whole form as one string, to tell a changed form from the saved one. */
export function quickSignature(form: QuickForm): string {
  const isStory = form.postForm === 'story'
  // What is sent, and nothing that is not: alt text and people tags count only for a picture (`quickInput`).
  const tagged = !isStory && isPicturePost(form)
  return JSON.stringify([
    form.caption.trim(),
    form.link,
    form.source,
    form.source === 'card' ? [cardSignature(drawnCard(form)), form.card.headlineEdited] : form.source === 'carousel' ? drawnSlides(form).map(slideSignature) : (ownFile(form)?.mediaId ?? ownFile(form)?.path ?? null),
    form.source === 'video' && form.video ? form.videoAs : null,
    form.source === 'video' && form.video && form.videoCover ? [form.videoCover.atMs, form.videoCover.picture.mediaId ?? form.videoCover.picture.sha256] : null,
    isStory ? 'story' : null,
    tagged ? normalizeAltText(form.altText) : null,
    tagged ? form.userTags : []
  ])
}

/**
 * True when the owner changed something the saved draft does not have, or when what the form would draw is not the picture the draft has: the
 * caption of a saved card post can change without the owner (the group's "Adapt with AI" rewrites it), and then its headline, which follows the
 * caption, would no longer be on the card. Such a post is offered for saving, so the picture that is approved is the one that is shown.
 */
export const quickDirty = (form: QuickForm, saved: Draft | null): boolean =>
  quickSignature(form) !== quickSignature(quickFormOf(saved)) || (saved?.postType === 'quick' && needsNewCard(form, saved))

/**
 * True when saving must draw the card again: the picture is a card, and either the saved draft has no card or the card would look different
 * from the saved one. A changed caption alone does not draw it again when the headline is the owner's own.
 */
export function needsNewCard(form: QuickForm, saved: Draft | null): boolean {
  if (isCarousel(form)) {
    // The slides are drawn again unless the saved post is this very carousel: the same look, the same slides, a picture for each.
    const kept = saved?.postType === 'quick' ? saved.card?.slides : undefined
    if (!saved || !saved.card || !kept || saved.attachments.length !== kept.length) return true
    return JSON.stringify(drawnSlides(form).map(slideSignature)) !== JSON.stringify(drawnSlides({ card: saved.card, slides: kept }).map(slideSignature))
  }
  if (!isCardPicture(form)) return false
  if (!saved || saved.postType !== 'quick' || !saved.card || !saved.attachments[0]) return true
  return cardSignature(drawnCard(form)) !== cardSignature(saved.card)
}

// ───────────────────────────── what stops a save ─────────────────────────────

export const WRITE_A_CAPTION = 'Write a caption first.'
export const CHOOSE_A_PICTURE = 'Choose a picture, or go back to the card.'
export const CHOOSE_A_VIDEO = 'Choose a video, or go back to the card.'
export const WRITE_A_HEADLINE = 'Write a headline for the card, or choose a picture of your own.'
export const HEADLINE_TOO_LONG = `The headline is longer than ${CARD_HEADLINE_MAX} characters. Shorten it before saving.`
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

/**
 * Why the post cannot be saved yet, or null: nothing to say (no caption and no headline on the card), a card without a headline, or a picture or a
 * video that was not chosen. The platform's own limits are not here: a post over a limit is saved, and its version says what is wrong.
 */
export function quickReason(form: QuickForm): string | null {
  const caption = form.caption.trim()
  if (isCardPicture(form)) {
    if (caption === '' && drawnCard(form).headline.trim() === '') return WRITE_A_CAPTION
    if (drawnCard(form).headline.trim() === '') return WRITE_A_HEADLINE
    // Checked before anything is drawn or added to the library: the core refuses a card whose headline is longer than it stores.
    if (characterCount(drawnCard(form).headline) > CARD_HEADLINE_MAX) return HEADLINE_TOO_LONG
    return null
  }
  if (isCarousel(form)) return carouselReason(form)
  if (form.source === 'video') return form.video ? null : CHOOSE_A_VIDEO
  return form.picture ? null : CHOOSE_A_PICTURE
}

/** The name a slide's picture has in the library: "slide-", its number, and the first words of its headline. */
export const slideFileName = (number: number, headline: string): string => cardFileName(headline).replace(/^card/, `slide-${number}`)

/** The name the card's picture has in the library: "card-" and the first words of its headline, safe as a file name. */
export function cardFileName(headline: string): string {
  const words = headline
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter((w) => w !== '')
    .slice(0, 5)
  return `${['card', ...words].join('-')}.png`
}
