import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { carouselRule } from '../../../../../shared/post-format'
import { CAROUSEL_MAX_SLIDES, CAROUSEL_MIN_SLIDES, SLIDE_HEADLINE_MAX, SLIDE_TEXT_MAX } from '../../../../../shared/quick-post'
import { Button, ErrorNote, Hint } from '../../../ui'
import type { LivePicture } from '../PostPreview'
import type { SlidesCut } from './use-slides-cut'
import { CUT_LABEL } from './slides-cut-logic'
import { CardLook } from './CardControls'
import { slideCounter } from './limits'
import { slideWithin } from './preview-model'
import { addSlide, canAddSlide, canRemoveSlide, moveSlide, removeSlide, selectedAfterMove, withSlide, type QuickForm } from './quick-form'

/** What each ticked platform does with the carousel, each platform once, in the order of the ticks: read from the one table of the platforms. */
export function carouselNotes(platforms: readonly string[], slides: number): { platform: string; fits: boolean; line: string }[] {
  return [...new Set(platforms)].map((platform) => ({ platform, ...carouselRule(platform, slides) }))
}

/**
 * The carousel of a quick post: a strip of its slides (a press selects one, a drag or the two arrow buttons move it), the one slide being
 * written (a headline and a short text), the look all slides share, and the AI's cut of the caption into slides. Every slide is shown as it is
 * drawn now. Nothing here saves anything: the slides are drawn at their full size and stored when the post is saved.
 */
export function CarouselEditor({
  form,
  onChange,
  platforms,
  live,
  selected,
  onSelect,
  cut,
  disabled,
  extras
}: {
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
}) {
  const id = useId()
  const count = form.slides.length
  const at = slideWithin(selected, count)
  const slide = form.slides[at] ?? { headline: '', text: '' }
  const [dragged, setDragged] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const strip = useRef<HTMLDivElement>(null)
  const move = (from: number, to: number): void => {
    if (to < 0 || to >= count || from === to) return
    onChange((current) => moveSlide(current, from, to))
    onSelect(selectedAfterMove(at, from, to))
  }
  const focusTile = (index: number): void => {
    strip.current?.querySelector<HTMLButtonElement>(`[data-slide="${index}"]`)?.focus()
  }
  // The strip is one stop of the Tab key; inside it the arrows go from slide to slide, and with Alt they carry the slide along.
  const onKey = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (step === 0 || disabled) return
    const to = index + step
    if (to < 0 || to >= count) return
    event.preventDefault()
    if (event.altKey) move(index, to)
    else onSelect(to)
    // The tile the key was pressed on is drawn again in its new place: the focus follows the slide.
    requestAnimationFrame(() => focusTile(to))
  }
  const add = (): void => {
    onChange((current) => addSlide(current, at))
    onSelect(at + 1)
  }
  const remove = (): void => {
    onChange((current) => removeSlide(current, at))
    onSelect(slideWithin(at, count - 1))
  }
  const headline = slideCounter(slide.headline, SLIDE_HEADLINE_MAX)
  const text = slideCounter(slide.text, SLIDE_TEXT_MAX)
  const notes = carouselNotes(platforms, count)
  return (
    <div className="quick-carousel" data-testid="quick-carousel" data-slides={count}>
      <div className="quick-slide-strip" ref={strip} role="listbox" aria-label="Slides of the carousel" aria-orientation="horizontal" data-testid="quick-slide-strip">
        {form.slides.map((one, index) => (
          <button
            key={index}
            type="button"
            role="option"
            aria-selected={index === at}
            tabIndex={index === at ? 0 : -1}
            className={`quick-slide-tile${index === at ? ' on' : ''}${over === index && dragged !== null && dragged !== index ? ' over' : ''}`}
            data-shape={form.card.shape}
            data-slide={index}
            data-testid={`quick-slide-${index + 1}`}
            disabled={disabled}
            draggable={!disabled}
            title="Press to write this slide. Drag it, or press Alt with an arrow key, to move it."
            onClick={() => onSelect(index)}
            onKeyDown={(event) => onKey(event, index)}
            onDragStart={(event) => {
              setDragged(index)
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('text/plain', String(index + 1))
            }}
            onDragOver={(event) => {
              if (dragged === null) return
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
              setOver(index)
            }}
            onDragLeave={() => setOver((current) => (current === index ? null : current))}
            onDrop={(event) => {
              event.preventDefault()
              if (dragged !== null) move(dragged, index)
              setDragged(null)
              setOver(null)
            }}
            onDragEnd={() => {
              setDragged(null)
              setOver(null)
            }}
          >
            <span className="quick-slide-thumb">{live[index]?.url ? <img src={live[index].url} alt="" draggable={false} /> : null}</span>
            <span className="quick-slide-name">
              <span className="quick-slide-number">{index + 1}</span>
              <span className="quick-slide-words" data-no-i18n>
                {one.headline.trim() || '…'}
              </span>
            </span>
          </button>
        ))}
        <button type="button" className="quick-slide-add" onClick={add} disabled={disabled || !canAddSlide(form)} title={canAddSlide(form) ? 'Add a slide after this one' : `A carousel has at most ${CAROUSEL_MAX_SLIDES} slides`} aria-label="Add a slide" data-testid="quick-slide-add">
          +
        </button>
      </div>

      <div className="quick-slide-edit" data-testid="quick-slide-edit">
        <div className="quick-slide-head">
          <span className="field-label" data-testid="quick-slide-place">
            {`Slide ${at + 1} of ${count}`}
          </span>
          <div className="quick-slide-actions">
            <Button onClick={() => move(at, at - 1)} disabled={disabled || at === 0} aria-label="Move this slide left" title="Move this slide left" data-testid="quick-slide-left">
              ←
            </Button>
            <Button onClick={() => move(at, at + 1)} disabled={disabled || at === count - 1} aria-label="Move this slide right" title="Move this slide right" data-testid="quick-slide-right">
              →
            </Button>
            <Button onClick={remove} disabled={disabled || !canRemoveSlide(form)} aria-describedby={canRemoveSlide(form) ? undefined : `${id}-least`} data-testid="quick-slide-remove">
              Remove
            </Button>
          </div>
        </div>
        {!canRemoveSlide(form) && (
          <span className="hint" id={`${id}-least`} data-testid="quick-slide-least">
            {`A carousel has at least ${CAROUSEL_MIN_SLIDES} slides. For one picture choose “Card”.`}
          </span>
        )}
        <div className="field">
          <div className="quick-slide-label">
            <label className="field-label" htmlFor={`${id}-headline`}>
              Headline
            </label>
            <span className={`quick-counter${headline.full ? ' full' : ''}`} id={`${id}-headline-count`} data-testid="quick-slide-headline-count">
              {headline.label}
            </span>
          </div>
          <input
            id={`${id}-headline`}
            className="input"
            value={slide.headline}
            disabled={disabled}
            onChange={(event) => onChange((current) => withSlide(current, at, { headline: event.target.value }))}
            aria-describedby={`${id}-headline-count`}
            data-testid="quick-slide-headline"
          />
        </div>
        <div className="field">
          <div className="quick-slide-label">
            <label className="field-label" htmlFor={`${id}-text`}>
              Text
            </label>
            <span className={`quick-counter${text.full ? ' full' : ''}`} id={`${id}-text-count`} data-testid="quick-slide-text-count">
              {text.label}
            </span>
          </div>
          <textarea
            id={`${id}-text`}
            className="input quick-slide-text"
            rows={3}
            value={slide.text}
            disabled={disabled}
            placeholder="A short text under the headline (optional)"
            onChange={(event) => onChange((current) => withSlide(current, at, { text: event.target.value }))}
            aria-describedby={`${id}-text-count`}
            data-testid="quick-slide-text"
          />
        </div>
      </div>

      <div className="quick-carousel-look" data-testid="quick-carousel-look">
        <span className="field-label">Look, shared by all slides</span>
        <CardLook form={form} onChange={onChange} disabled={disabled} />
      </div>

      {cut && (
        <div className="quick-ai quick-ai-picture" data-testid="quick-slides-ai">
          <Button variant="secondary" icon="sparkles" className="quick-ai-btn" onClick={cut.run} disabled={cut.off} aria-describedby={cut.blocked ? `${id}-cut-blocked` : cut.reason ? `${id}-cut-reason` : undefined} data-testid="quick-slides-ai-button">
            {cut.busy ? 'Cutting…' : CUT_LABEL}
          </Button>
          <div className="quick-ai-more">
            {cut.blocked && (
              <Hint tone="warn" id={`${id}-cut-blocked`} data-testid="quick-slides-ai-blocked">
                {cut.blocked.text} <a href={cut.blocked.fix.href}>{cut.blocked.fix.label}</a>
              </Hint>
            )}
            {!cut.blocked && cut.reason && (
              <Hint id={`${id}-cut-reason`} data-testid="quick-slides-ai-reason">
                {cut.reason}
              </Hint>
            )}
            {cut.busy && (
              <p className="hint" role="status" data-testid="quick-slides-ai-busy">
                The AI is cutting the caption into slides. You can keep working: what you change is not written over.
              </p>
            )}
            <ErrorNote error={cut.error} />
            {cut.error && !cut.busy && (
              <Button variant="secondary" onClick={cut.run} disabled={cut.off} data-testid="quick-slides-ai-retry">
                Try again
              </Button>
            )}
            {cut.held && (
              <div className="ai-undo" role="status" data-testid="quick-slides-ai-held">
                <span className="hint">{cut.held.note}</span>
                <Button variant="quiet" onClick={cut.useHeld} disabled={disabled} data-testid="quick-slides-ai-use">
                  Use the AI’s slides
                </Button>
              </div>
            )}
            {cut.undoable && (
              <div className="ai-undo" role="status" data-testid="quick-slides-ai-undo-note">
                <span className="hint">The AI cut these slides from the caption. Check them before you save.</span>
                <Button variant="quiet" onClick={cut.undo} disabled={disabled} data-testid="quick-slides-ai-undo">
                  Undo
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {notes.length > 0 && (
        <ul className="quick-rules small" data-testid="quick-carousel-notes">
          {notes.map((note) => (
            <li key={note.platform} className={note.fits ? 'muted' : 'quick-carousel-refused'} data-fits={note.fits}>
              {note.line}
            </li>
          ))}
        </ul>
      )}
      {extras}
    </div>
  )
}
