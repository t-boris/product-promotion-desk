import { useId, useState, type ReactNode } from 'react'
import { isVideoMime, type Attachment } from '../../../../../shared/types'
import { ViewableImage } from '../../../pictures/ViewableImage'
import { CARD_PICTURE_NAME, drawnPicture } from '../../../pictures/picture-viewer'
import { SegmentedControl } from '../../../ui'
import type { LivePicture } from '../PostPreview'
import type { SlidesCut } from './use-slides-cut'
import { CardControls } from './CardControls'
import { CarouselEditor } from './CarouselEditor'
import { OwnPicture } from './OwnPicture'
import { OwnVideo } from './OwnVideo'
import { isCardPicture, isCarousel, chooseCard, chooseCarousel, chooseFile, choosePicture, chooseVideo, withIllustrationWish, withoutPicture, withoutVideo, withVideoCover, type PictureSource, type QuickForm } from './quick-form'

/**
 * The one picture or video of a quick post. It is the card the app draws from the headline (the default: no AI engine is needed), a picture of the
 * owner's own (made by the AI, a file, pasted, dropped or from the library), or a video (a Reel on Instagram, a video post or a Reel on Facebook, a
 * video post on Threads), or a carousel of cards the app draws, swiped one after another. The card is shown here as it is now, at every change;
 * the sources keep what was set for each, so going back and forth loses nothing. `extras` is the place under the picture for the AI's help with
 * it (REQ-004); a video has none.
 */
export function PictureSlot({
  productId,
  form,
  onChange,
  platforms,
  live,
  liveSlides = [],
  slideAt = 0,
  onSlideAt = () => undefined,
  cut,
  disabled,
  reelOffered = false,
  onCreateVideo,
  extras
}: {
  productId: string
  form: QuickForm
  onChange: (change: (form: QuickForm) => QuickForm) => void
  platforms: readonly string[]
  /** The card as a picture, drawn from the form as it is now. */
  live: LivePicture | null
  /** The slides of the carousel as pictures, the slide being written, and the AI's cut of the caption: the composer holds them (the preview shows the same slide). */
  liveSlides?: readonly LivePicture[]
  slideAt?: number
  onSlideAt?: (index: number) => void
  cut?: SlidesCut
  disabled: boolean
  /** A Reel can be chosen for the video here (one Facebook Page through its API): the video's notes say so. */
  reelOffered?: boolean
  /** Leaves for the Studio to make the post's video with the AI. */
  onCreateVideo?: () => void
  extras?: ReactNode
}) {
  const id = useId()
  const card = isCardPicture(form)
  // What to say about a video taken under "Own picture": the post moves to "Video", which says it when it opens. A tab the owner opens starts clean.
  const [carried, setCarried] = useState<string[]>([])
  const source = (next: PictureSource): void => {
    setCarried([])
    onChange((current) => (next === 'card' ? chooseCard(current) : next === 'video' ? chooseVideo(current) : next === 'carousel' ? chooseCarousel(current) : choosePicture(current)))
  }
  // The same rule as what is sent (`quickInput`): a Story is chosen under the post for one Instagram channel through its API.
  const story = form.postForm === 'story'
  return (
    <section className="quick-picture" aria-labelledby={`${id}-title`} data-testid="quick-picture-slot" data-source={form.source}>
      <div className="quick-picture-head">
        <span className="field-label" id={`${id}-title`}>
          Picture or video
        </span>
        <SegmentedControl<PictureSource>
          label="What the post shows"
          name={`${id}-source`}
          options={[
            { value: 'card', label: 'Card' },
            { value: 'picture', label: 'Own picture' },
            { value: 'video', label: 'Video' },
            { value: 'carousel', label: 'Carousel' }
          ]}
          value={form.source}
          onChange={source}
          disabled={disabled}
          testIdPrefix="quick-source-"
        />
      </div>
      {card ? (
        <>
          <div className="quick-card-frame" data-shape={form.card.shape} data-testid="quick-card-frame">
            {live ? <ViewableImage src={live.url} alt={live.alt} picture={drawnPicture(live.url, CARD_PICTURE_NAME, live.alt)} data-testid="quick-card-picture" /> : <span className="muted small">The card is drawn when you save.</span>}
          </div>
          <CardControls form={form} onChange={onChange} disabled={disabled} />
          {extras}
        </>
      ) : isCarousel(form) ? (
        <CarouselEditor form={form} onChange={onChange} platforms={platforms} live={liveSlides} selected={slideAt} onSelect={onSlideAt} cut={cut} disabled={disabled} />
      ) : form.source === 'video' ? (
        <OwnVideo
          productId={productId}
          video={form.video}
          platforms={platforms}
          reelOffered={reelOffered}
          story={story}
          disabled={disabled}
          carried={carried}
          onChoose={(video: Attachment) => onChange((current) => chooseVideo(current, video))}
          onRemove={() => onChange(withoutVideo)}
          cover={form.videoCover}
          onCreate={onCreateVideo}
          onCover={(cover) => onChange((current) => withVideoCover(current, cover))}
        />
      ) : (
        // A video chosen or dropped here (the file dialog lists pictures and videos) becomes the post's video.
        <OwnPicture productId={productId} picture={form.picture} caption={form.caption} platforms={platforms} disabled={disabled} onChoose={(file: Attachment, told: string[]) => {
            setCarried(isVideoMime(file.mime) ? told : [])
            onChange((current) => chooseFile(current, file))
          }} onRemove={() => onChange(withoutPicture)} wish={form.illustrationWish} onWish={(wish) => onChange((current) => withIllustrationWish(current, wish))} extras={extras} />
      )}
    </section>
  )
}
