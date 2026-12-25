// What the quick-post composer holds while the owner works (REQ-002, REQ-003): the caption, the card, the picture the owner chose instead of the
// card, and what each of them becomes in a draft. Pure, so every rule of the form (when the headline follows the caption, when the picture is a
// card, what a save sends, what stops it) is tested without the screen.

import type { DraftInput } from '../../../../../shared/api'
import { normalizeAltText } from '../../../../../shared/instagram-media'
import { characterCount } from '../../../../../shared/post-format'
import { CARD_HEADLINE_MAX, cardHeadline, DEFAULT_CARD, type CardColour, type CardShape, type CardSlide, type CardStyle, type QuickCard } from '../../../../../shared/quick-post'
import { isVideoMime, type Attachment, type Draft, type InstagramPostForm, type InstagramUserTag, type VideoAs, type VideoCover } from '../../../../../shared/types'
import { carouselCard, carouselReason, drawnSlides, slideSignature, slidesToDraw } from './carousel-form'

export {
  addSlide,
  canAddSlide,
  canRemoveSlide,
  carouselCard,
  carouselReason,
  chooseCarousel,
  clampSlideHeadline,
  clampSlideText,
  drawnSlides,
  moveSlide,
  removeSlide,
  selectedAfterMove,
  slideNeedsHeadline,
  slidesEmpty,
  slideSignature,
  slidesSignature,
  slidesToDraw,
  slideTooLong,
  TOO_FEW_SLIDES,
  TOO_MANY_SLIDES,
  withProposedSlides,
  withSlide,
  withSlides,
  type DrawnSlide
} from './carousel-form'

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

/** The look a saved post gives the form's card. A carousel keeps its look in the card and its slides beside it: the card's own headline is free again for the owner's one card. */
function savedLook(card: QuickCard | null | undefined): QuickCard {
  if (!card) return { ...DEFAULT_CARD }
  return card.slides ? { style: card.style, colour: card.colour, shape: card.shape, headline: '', headlineEdited: false } : { ...card }
}

/** What makes the picture of a saved post; a post with nothing to show is given the card again. */
function savedSource(card: QuickCard | null | undefined, first: Attachment | null): PictureSource {
  if (card) return card.slides ? 'carousel' : 'card'
  if (!first) return 'card'
  return isVideoMime(first.mime) ? 'video' : 'picture'
}

/** The video of a saved post, with how it is published and its cover; none of the three when the post has no video. */
function savedVideo(draft: Draft): Pick<QuickForm, 'video' | 'videoAs' | 'videoCover'> {
  const first = draft.attachments[0]
  if (!first || !isVideoMime(first.mime)) return { video: null, videoAs: null, videoCover: null }
  return { video: first, videoAs: draft.videoAs ?? null, videoCover: draft.videoCover ?? null }
}

/**
 * A saved quick post as the form: its card parameters when the picture is a card, its slides when it is a carousel, its video when it has one, its
 * picture otherwise. A draft that is not a quick post (or none) gives the empty form, so the form never shows an article's title as a caption.
 */
export function quickFormOf(draft: Draft | null): QuickForm {
  if (!draft || draft.postType !== 'quick') return emptyQuickForm()
  const first = draft.attachments[0] ?? null
  const source = savedSource(draft.card, first)
  return {
    caption: draft.text,
    card: savedLook(draft.card),
    source,
    picture: source === 'picture' ? first : null,
    ...savedVideo(draft),
    slides: (draft.card?.slides ?? []).map((slide) => ({ ...slide })),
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

/** How the video is published and its cover, as they are sent: only with the video itself, and nothing while another source is shown. */
function sentVideo(form: QuickForm): Pick<QuickForm, 'videoAs' | 'videoCover'> {
  if (form.source !== 'video' || !form.video) return { videoAs: null, videoCover: null }
  return { videoAs: form.videoAs, videoCover: form.videoCover }
}

/**
 * The alt text and the people tags as they are sent. Set for a picture, they stay in the form but do not go with a video: hidden there, they could
 * only stop the save. A Story carries neither.
 */
function sentTags(form: QuickForm, isStory: boolean): { altText: string | null; userTags: InstagramUserTag[] } {
  if (isStory || !isPicturePost(form)) return { altText: null, userTags: [] }
  return { altText: normalizeAltText(form.altText), userTags: form.userTags }
}

/** The card record the draft is saved with; null for a picture or a video of the owner's own. */
function sentCard(form: QuickForm): QuickCard | null {
  if (isCarousel(form)) return carouselCard(form)
  return isCardPicture(form) ? drawnCard(form) : null
}

/** The files the draft carries: what was drawn for a card or a carousel, the owner's own file otherwise. */
function sentFiles(form: QuickForm, drawn: Attachment | readonly Attachment[]): Attachment[] {
  if (isCardPicture(form) || isCarousel(form)) return Array.isArray(drawn) ? [...(drawn as readonly Attachment[])] : [drawn as Attachment]
  const own = ownFile(form)
  return own ? [own] : []
}

/**
 * The draft this form makes. `drawn` is the picture of the card once it was drawn and stored (a save renders it first); without it the card is
 * `CARD_TO_DRAW`, which is enough to ask a question but is never saved. For a carousel `drawn` is the pictures of its slides, in order
 * (`slidesToDraw` stands for them until they are drawn).
 */
export function quickInput(form: QuickForm, drawn: Attachment | readonly Attachment[] = isCarousel(form) ? slidesToDraw(form) : CARD_TO_DRAW): DraftInput {
  const attachments = sentFiles(form, drawn)
  const isStory = form.postForm === 'story' && attachments.length === 1
  return {
    title: null,
    text: form.caption.trim(),
    link: form.link,
    attachments,
    markup: 'legacy',
    postType: 'quick',
    card: sentCard(form),
    ...sentVideo(form),
    postForm: isStory ? 'story' : null,
    ...sentTags(form, isStory)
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

/** What the picture or the video of the form is, to compare: how the card or the slides would look, or which file it is. */
function pictureSignature(form: QuickForm): unknown {
  if (isCardPicture(form)) return [cardSignature(drawnCard(form)), form.card.headlineEdited]
  if (isCarousel(form)) return drawnSlides(form).map(slideSignature)
  const own = ownFile(form)
  return own ? keyOf(own) : null
}

/** The whole form as one string, to tell a changed form from the saved one. */
export function quickSignature(form: QuickForm): string {
  const isStory = form.postForm === 'story'
  const { videoAs, videoCover } = sentVideo(form)
  // What is sent, and nothing that is not: alt text and people tags count only for a picture (`quickInput`).
  const { altText, userTags } = sentTags(form, isStory)
  return JSON.stringify([
    form.caption.trim(),
    form.link,
    form.source,
    pictureSignature(form),
    videoAs,
    videoCover ? [videoCover.atMs, videoCover.picture.mediaId ?? videoCover.picture.sha256] : null,
    isStory ? 'story' : null,
    altText,
    userTags
  ])
}

/**
 * True when the owner changed something the saved draft does not have, or when what the form would draw is not the picture the draft has: the
 * caption of a saved card post can change without the owner (the group's "Adapt with AI" rewrites it), and then its headline, which follows the
 * caption, would no longer be on the card. Such a post is offered for saving, so the picture that is approved is the one that is shown.
 */
export const quickDirty = (form: QuickForm, saved: Draft | null): boolean =>
  quickSignature(form) !== quickSignature(quickFormOf(saved)) || (saved?.postType === 'quick' && needsNewCard(form, saved))

/** The slides are drawn again unless the saved post is this very carousel: the same look, the same slides, a picture for each. */
function needsNewSlides(form: QuickForm, saved: Draft | null): boolean {
  if (!saved || saved.postType !== 'quick' || !saved.card?.slides) return true
  const kept = saved.card.slides
  if (saved.attachments.length !== kept.length) return true
  return JSON.stringify(drawnSlides(form).map(slideSignature)) !== JSON.stringify(drawnSlides({ card: saved.card, slides: kept }).map(slideSignature))
}

/**
 * True when saving must draw the card again: the picture is a card, and either the saved draft has no card or the card would look different
 * from the saved one. A changed caption alone does not draw it again when the headline is the owner's own.
 */
export function needsNewCard(form: QuickForm, saved: Draft | null): boolean {
  if (isCarousel(form)) return needsNewSlides(form, saved)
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
