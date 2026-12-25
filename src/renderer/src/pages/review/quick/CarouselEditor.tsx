import { useId, type ReactNode } from 'react'
import { carouselRule } from '../../../../../shared/post-format'
import type { LivePicture } from '../PostPreview'
import type { SlidesCut } from './use-slides-cut'
import { CardLook } from './CardControls'
import { slideWithin } from './preview-model'
import { addSlide, canRemoveSlide, moveSlide, removeSlide, selectedAfterMove, withSlide, type QuickForm } from './quick-form'
import { SlideFields } from './SlideFields'
import { SlidesCutPanel } from './SlidesCutPanel'
import { SlideStrip } from './SlideStrip'

/** What each ticked platform does with the carousel, each platform once, in the order of the ticks: read from the one table of the platforms. */
export function carouselNotes(platforms: readonly string[], slides: number): { platform: string; fits: boolean; line: string }[] {
  return [...new Set(platforms)].map((platform) => ({ platform, ...carouselRule(platform, slides) }))
}

function CarouselNotes({ platforms, slides }: { platforms: readonly string[]; slides: number }) {
  const notes = carouselNotes(platforms, slides)
  if (notes.length === 0) return null
  return (
    <ul className="quick-rules small" data-testid="quick-carousel-notes">
      {notes.map((note) => (
        <li key={note.platform} className={note.fits ? 'muted' : 'quick-carousel-refused'} data-fits={note.fits}>
          {note.line}
        </li>
      ))}
    </ul>
  )
}

interface Props {
  form: QuickForm
  onChange: (change: (form: QuickForm) => QuickForm) => void
  platforms: readonly string[]
  /** The slides as pictures, drawn from the form as it is now, in order. */
  live: readonly LivePicture[]
  /** The slide being written; the preview beside shows the same one. */
  selected: number
  onSelect: (index: number) => void
  /** "Cut the caption into slides with AI"; absent where the composer has no AI. */
  cut?: SlidesCut
  disabled: boolean
  extras?: ReactNode
}

/**
 * The carousel of a quick post: a strip of its slides (a press selects one, a drag or the two arrow buttons move it), the one slide being
 * written (a headline and a short text), the look all slides share, and the AI's cut of the caption into slides. Every slide is shown as it is
 * drawn now. Nothing here saves anything: the slides are drawn at their full size and stored when the post is saved.
 */
export function CarouselEditor({ form, onChange, platforms, live, selected, onSelect, cut, disabled, extras }: Props) {
  const id = useId()
  const count = form.slides.length
  const at = slideWithin(selected, count)
  const slide = form.slides[at] ?? { headline: '', text: '' }
  const move = (from: number, to: number): void => {
    if (to < 0 || to >= count || from === to) return
    onChange((current) => moveSlide(current, from, to))
    onSelect(selectedAfterMove(at, from, to))
  }
  const add = (): void => {
    onChange((current) => addSlide(current, at))
    onSelect(at + 1)
  }
  const remove = (): void => {
    onChange((current) => removeSlide(current, at))
    onSelect(slideWithin(at, count - 1))
  }
  return (
    <div className="quick-carousel" data-testid="quick-carousel" data-slides={count}>
      <SlideStrip form={form} live={live} at={at} disabled={disabled} onSelect={onSelect} onMove={move} onAdd={add} />
      <SlideFields id={id} slide={slide} at={at} count={count} canRemove={canRemoveSlide(form)} disabled={disabled} onMove={move} onRemove={remove} onChange={(patch) => onChange((current) => withSlide(current, at, patch))} />
      <div className="quick-carousel-look" data-testid="quick-carousel-look">
        <span className="field-label">Look, shared by all slides</span>
        <CardLook form={form} onChange={onChange} disabled={disabled} />
      </div>
      {cut && <SlidesCutPanel id={id} cut={cut} disabled={disabled} />}
      <CarouselNotes platforms={platforms} slides={count} />
      {extras}
    </div>
  )
}
