import { useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import type { CardColour, CardShape, CardSlide, CardStyle } from '../../../../../shared/quick-post'
import type { Draft, Id } from '../../../../../shared/types'
import { useSendWays } from '../send-ways'
import { Badge, Hint } from '../../../ui'
import { PostInstagramOptions } from '../PostInstagramOptions'
import { PostPreview, type PostAuthor } from '../PostPreview'
import { PostVideoAs } from '../PostVideoAs'
import { CaptionField } from './CaptionField'
import type { StudioWrite } from './studio-write'
import { PictureSlot } from './PictureSlot'
import { previewChoices, previewContent, slideWithin, type PreviewVoice } from './preview-model'
import { useSlidesCut } from './use-slides-cut'
import { distinctPlatforms } from './kinds'
import { tightestLimit } from './limits'
import { drawnCard, followCaption, isCardPicture, isCarousel, withProposedSlides, withAngle, withCaption, withHeadline, withIllustrationWish, withLook, formAsSent, reelChoice, reelSetAside, REEL_SET_ASIDE, withVideoAs, type QuickForm } from './quick-form'
import { useLiveCard, useLiveSlides } from './use-live-card'
import './quick-post.css'

/**
 * What a help of the composer is given to work with (REQ-004): the post as it is, and a way to change the caption and the card. Nothing here saves
 * or sends anything: a help only proposes, and the owner presses to use it. The AI-help components in `quick/ai/` mount in the slots below with it.
 */
export interface QuickSlotContext {
  productId: Id
  /** The channel the post is for when it is one (the first ticked); its own style and languages steer a help. */
  channelId: Id | null
  /** The platform of each channel ticked, and the one whose form is the tightest: a help writes for that one so the caption fits them all. */
  platforms: readonly string[]
  platform: string | null
  form: QuickForm
  caption: string
  /** The headline the card shows now (the owner's, or the caption's first line). */
  headline: string
  /** The card is the picture (not an own picture). */
  cardPicture: boolean
  disabled: boolean
  /** The angle the owner chose from the trends, and the description an illustration is made from: what the helps share, kept with the form. */
  angle: string
  /** What the post is about, from the idea of the Studio the form was opened for; '' otherwise. */
  idea: string
  /** The session of the Studio the form was opened from, or null. */
  sessionId: Id | null
  /** Set when the form was opened from the Studio: the caption's help writes the whole post once by itself. */
  studio: StudioWrite | null
  illustrationWish: string
  setAngle: (angle: string) => void
  setIllustrationWish: (description: string) => void
  setCaption: (caption: string) => void
  /** Sets the card's headline as the owner's own; `null` makes it follow the caption again. `look` sets the style and the colour with it (one change, so one undo). */
  setHeadline: (headline: string | null, look?: { style?: CardStyle; colour?: CardColour }) => void
  setLook: (look: { style?: CardStyle; colour?: CardColour; shape?: CardShape }) => void
  /** Puts in the slides the AI gave with a post it wrote whole (its suggestion was a carousel); slides the owner wrote are never replaced by it. */
  setProposedSlides: (slides: readonly CardSlide[]) => void
  /** Any other change of the form, as a function of the form as it is then (a slow answer is applied to the form it finds, never to the one it was asked from). */
  update: Dispatch<SetStateAction<QuickForm>>
}

/**
 * The quick-post composer (REQ-002, REQ-003): one caption, one picture (the card the app draws, or the owner's own), one video or a carousel of cards, and the post as the chosen
 * channel shows it, live. It holds nothing of its own: the form is the parent's, so the new-post form and the review of a saved post use it the
 * same way, and what is saved is decided there.
 *
 * Slots for the AI's help (REQ-004), all optional and empty when nothing is mounted: `captionExtras` beside the caption's label, `pictureExtras`
 * under the picture, `thinkItThrough` below the preview and the picture (the marketer's read of the whole post, the trends).
 */
export function QuickComposer({
  productId,
  channelId = null,
  form,
  onChange,
  platforms,
  channelOn,
  lookAlso = [],
  author,
  voices,
  disabled,
  draft = null,
  autoFocus = false,
  idea = '',
  sessionId = null,
  studio = null,
  onCreateVideo,
  captionExtras,
  pictureExtras,
  thinkItThrough
}: {
  productId: Id
  channelId?: Id | null
  form: QuickForm
  onChange: Dispatch<SetStateAction<QuickForm>>
  /** The platform of each channel the post goes to, in the order they were ticked. */
  platforms: readonly string[]
  /** The platforms of the product's other connected channels of the same kind: the preview can look at the post as them too, nothing is sent there. */
  lookAlso?: readonly string[]
  /** Who speaks and where: the sketch names them. */
  author: PostAuthor
  /** For a post to several channels: each platform's own account and link (`previewVoices`), so each sketch names its own channel's. */
  voices?: Readonly<Record<string, PreviewVoice>>
  disabled: boolean
  /** The saved draft this form came from, when it is one: who wrote it is said above the fields. */
  draft?: Draft | null
  autoFocus?: boolean
  /** What the post is about when the form was opened for an idea of the Studio: the AI's helps are told it. */
  idea?: string
  /** The session of the Studio the form was opened from: the caption's help reads the text of its material. */
  sessionId?: Id | null
  /** Set when the form was opened from the Studio (`StudioWrite`). */
  studio?: StudioWrite | null
  /** Leaves for the Studio to make the post's video with the AI; offered where the form can be kept meanwhile (a new post). */
  onCreateVideo?: () => void
  /** The ticked channel that is on a platform: the AI help is asked about a channel of the platform it writes for (`channelOnPlatform`). */
  channelOn?: (platform: string | null) => Id | null
  captionExtras?: (context: QuickSlotContext) => ReactNode
  pictureExtras?: (context: QuickSlotContext) => ReactNode
  thinkItThrough?: (context: QuickSlotContext) => ReactNode
}) {
  const ways = useSendWays(channelId)
  const live = useLiveCard(form)
  // The carousel: its slides as pictures, the slide the owner is on (the editor and the preview show the same one), and the AI's cut of the caption.
  const liveSlides = useLiveSlides(form)
  const [slideAt, setSlideAt] = useState(0)
  const cut = useSlidesCut({ productId, form, onChange, disabled })
  const carousel = isCarousel(form)
  // The choice of a Reel is offered for one Facebook Page through its API; where it is not, the preview does not say it (`formAsSent`).
  const reelShown = reelChoice(ways?.reels === true, platforms.length, form)
  // Whether a Reel can be chosen here once there is a video: the video's notes say so before one is chosen too.
  const reelAvailable = ways?.reels === true && platforms.length === 1
  const { content } = previewContent(formAsSent(form, reelShown))
  const tight = tightestLimit(platforms).platform ?? platforms[0] ?? null
  const context: QuickSlotContext = {
    productId,
    channelId: channelOn?.(tight) ?? channelId,
    platforms,
    platform: tight,
    form,
    caption: form.caption,
    headline: drawnCard(form).headline,
    cardPicture: isCardPicture(form),
    disabled,
    angle: form.angle,
    idea,
    sessionId,
    studio,
    illustrationWish: form.illustrationWish,
    setAngle: (angle) => onChange((current) => withAngle(current, angle)),
    setIllustrationWish: (description) => onChange((current) => withIllustrationWish(current, description)),
    setCaption: (caption) => onChange((current) => withCaption(current, caption)),
    setHeadline: (headline, look) =>
      onChange((current) => {
        const headed = headline === null ? followCaption(current) : withHeadline(current, headline)
        return look ? withLook(headed, look) : headed
      }),
    setLook: (look) => onChange((current) => withLook(current, look)),
    setProposedSlides: (slides) => onChange((current) => withProposedSlides(current, slides)),
    update: onChange
  }
  return (
    <div className="quick-composer" data-testid="quick-composer" data-post-type="quick">
      {draft && (
        <div className="draft-meta">
          <Badge>{draft.author === 'ai' ? 'Prepared by the AI' : 'Written by you'}</Badge>
          {draft.rationale && <span data-testid="draft-rationale">Why: {draft.rationale}</span>}
        </div>
      )}
      <div className="quick-pair">
        <div className="quick-fields">
          <CaptionField value={form.caption} onChange={context.setCaption} platforms={platforms} disabled={disabled} autoFocus={autoFocus} extras={captionExtras?.(context)} />
          <PictureSlot productId={productId} form={form} onChange={onChange} platforms={platforms} live={live} liveSlides={liveSlides} slideAt={slideAt} onSlideAt={setSlideAt} cut={cut} disabled={disabled} reelOffered={reelAvailable} onCreateVideo={onCreateVideo} extras={pictureExtras?.(context)} />
          {reelShown && <PostVideoAs value={form.videoAs} onChange={(videoAs) => onChange((current) => withVideoAs(current, videoAs))} disabled={disabled} />}
          {/* Said only once the channel has answered, so a saved Reel is not called set aside while its channel is asked. */}
          {ways !== undefined && reelSetAside(form, reelShown, platforms) && <Hint data-testid="quick-reel-set-aside">{REEL_SET_ASIDE}</Hint>}
          {channelId && ways?.instagramMedia && platforms.length === 1 && platforms[0] === 'instagram' && (
            <PostInstagramOptions
              attachments={content.attachments}
              postForm={form.postForm}
              altText={form.altText}
              userTags={form.userTags}
              onChange={(patch) => onChange((current) => ({ ...current, ...patch }))}
              disabled={disabled}
            />
          )}
        </div>
        <div className="quick-side">
          {platforms.length > 0 && (
            <PostPreview
              content={content}
              channelPlatform={platforms[0]}
              platforms={previewChoices(platforms, lookAlso).map((c) => c.platform)}
              ticked={distinctPlatforms(platforms)}
              author={author}
              voices={voices}
              ways={ways}
              livePicture={live ?? undefined}
              liveSlides={carousel ? liveSlides : undefined}
              slideAt={carousel ? slideWithin(slideAt, form.slides.length) : undefined}
              onSlideAt={carousel ? setSlideAt : undefined}
              pictureShape={isCardPicture(form) || carousel ? form.card.shape : undefined}
            />
          )}
          {thinkItThrough?.(context)}
        </div>
      </div>
    </div>
  )
}
