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

interface PictureSlotProps {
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
}

const SOURCES: { value: PictureSource; label: string }[] = [
  { value: 'card', label: 'Card' },
  { value: 'picture', label: 'Own picture' },
  { value: 'video', label: 'Video' },
  { value: 'carousel', label: 'Carousel' }
]

/** What opening each source does to the form. */
const CHOOSE: Record<PictureSource, (form: QuickForm) => QuickForm> = {
  card: chooseCard,
  picture: (form) => choosePicture(form),
  video: (form) => chooseVideo(form),
  carousel: chooseCarousel
}

/** The card as it is now, with its controls. */
function DrawnCard({ form, onChange, live, disabled, extras }: Pick<PictureSlotProps, 'form' | 'onChange' | 'live' | 'disabled' | 'extras'>) {
  return (
    <>
      <div className="quick-card-frame" data-shape={form.card.shape} data-testid="quick-card-frame">
        {live ? <ViewableImage src={live.url} alt={live.alt} picture={drawnPicture(live.url, CARD_PICTURE_NAME, live.alt)} data-testid="quick-card-picture" /> : <span className="muted small">The card is drawn when you save.</span>}
      </div>
      <CardControls form={form} onChange={onChange} disabled={disabled} />
      {extras}
    </>
  )
}

/** `carried` is what to say about a video that was taken under "Own picture". */
type Carried = { carried: string[]; onCarried: (told: string[]) => void }

function PostVideo({ productId, form, onChange, platforms, disabled, reelOffered = false, onCreateVideo, carried }: PictureSlotProps & Pick<Carried, 'carried'>) {
  return (
    <OwnVideo
      productId={productId}
      video={form.video}
      platforms={platforms}
      reelOffered={reelOffered}
      // The same rule as what is sent (`quickInput`): a Story is chosen under the post for one Instagram channel through its API.
      story={form.postForm === 'story'}
      disabled={disabled}
      carried={carried}
      onChoose={(video: Attachment) => onChange((current) => chooseVideo(current, video))}
      onRemove={() => onChange(withoutVideo)}
      cover={form.videoCover}
      onCreate={onCreateVideo}
      onCover={(cover) => onChange((current) => withVideoCover(current, cover))}
    />
  )
}

/** A video chosen or dropped here (the file dialog lists pictures and videos) becomes the post's video. */
function PostPicture({ productId, form, onChange, platforms, disabled, extras, onCarried }: PictureSlotProps & Pick<Carried, 'onCarried'>) {
  const choose = (file: Attachment, told: string[]): void => {
    onCarried(isVideoMime(file.mime) ? told : [])
    onChange((current) => chooseFile(current, file))
  }
  return (
    <OwnPicture
      productId={productId}
      picture={form.picture}
      caption={form.caption}
      platforms={platforms}
      disabled={disabled}
      onChoose={choose}
      onRemove={() => onChange(withoutPicture)}
      wish={form.illustrationWish}
      onWish={(wish) => onChange((current) => withIllustrationWish(current, wish))}
      extras={extras}
    />
  )
}

/** The fields of the source the post shows now. */
function SourceFields(props: PictureSlotProps & Carried) {
  const { form, onChange, platforms, live, liveSlides = [], slideAt = 0, onSlideAt = () => undefined, cut, disabled, extras } = props
  if (isCardPicture(form)) return <DrawnCard form={form} onChange={onChange} live={live} disabled={disabled} extras={extras} />
  if (isCarousel(form)) return <CarouselEditor form={form} onChange={onChange} platforms={platforms} live={liveSlides} selected={slideAt} onSelect={onSlideAt} cut={cut} disabled={disabled} />
  return form.source === 'video' ? <PostVideo {...props} /> : <PostPicture {...props} />
}

/**
 * The one picture or video of a quick post. It is the card the app draws from the headline (the default: no AI engine is needed), a picture of the
 * owner's own (made by the AI, a file, pasted, dropped or from the library), or a video (a Reel on Instagram, a video post or a Reel on Facebook, a
 * video post on Threads), or a carousel of cards the app draws, swiped one after another. The card is shown here as it is now, at every change;
 * the sources keep what was set for each, so going back and forth loses nothing. `extras` is the place under the picture for the AI's help with
 * it (REQ-004); a video has none.
 */
export function PictureSlot(props: PictureSlotProps) {
  const { form, onChange, disabled } = props
  const id = useId()
  // What to say about a video taken under "Own picture": the post moves to "Video", which says it when it opens. A tab the owner opens starts clean.
  const [carried, setCarried] = useState<string[]>([])
  const source = (next: PictureSource): void => {
    setCarried([])
    onChange(CHOOSE[next])
  }
  return (
    <section className="quick-picture" aria-labelledby={`${id}-title`} data-testid="quick-picture-slot" data-source={form.source}>
      <div className="quick-picture-head">
        <span className="field-label" id={`${id}-title`}>
          Picture or video
        </span>
        <SegmentedControl<PictureSource> label="What the post shows" name={`${id}-source`} options={SOURCES} value={form.source} onChange={source} disabled={disabled} testIdPrefix="quick-source-" />
      </div>
      <SourceFields {...props} carried={carried} onCarried={setCarried} />
    </section>
  )
}
