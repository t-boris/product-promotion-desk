import { useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { CAROUSEL_MAX_SLIDES } from '../../../../../shared/quick-post'
import type { LivePicture } from '../PostPreview'
import { canAddSlide, type QuickForm } from './quick-form'

interface StripProps {
  form: QuickForm
  /** The slides as pictures, in order. */
  live: readonly LivePicture[]
  /** The slide being written. */
  at: number
  disabled: boolean
  onSelect: (index: number) => void
  onMove: (from: number, to: number) => void
  onAdd: () => void
}

/** A slide carried to another place with the pointer: which one is dragged, and over which one it is held. */
function useSlideDrag(onMove: (from: number, to: number) => void) {
  const [dragged, setDragged] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const end = (): void => {
    setDragged(null)
    setOver(null)
  }
  return {
    isTarget: (index: number): boolean => over === index && dragged !== null && dragged !== index,
    handlers: (index: number) => ({
      onDragStart: (event: DragEvent<HTMLButtonElement>): void => {
        setDragged(index)
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', String(index + 1))
      },
      onDragOver: (event: DragEvent<HTMLButtonElement>): void => {
        if (dragged === null) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        setOver(index)
      },
      onDragLeave: (): void => setOver((current) => (current === index ? null : current)),
      onDrop: (event: DragEvent<HTMLButtonElement>): void => {
        event.preventDefault()
        if (dragged !== null) onMove(dragged, index)
        end()
      },
      onDragEnd: end
    })
  }
}

const stepOf = (key: string): number => (key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0)

/** The slides of a carousel in a row: a press selects one, a drag or Alt with an arrow key moves it, "+" adds one after the slide being written. */
export function SlideStrip({ form, live, at, disabled, onSelect, onMove, onAdd }: StripProps) {
  const drag = useSlideDrag(onMove)
  const strip = useRef<HTMLDivElement>(null)
  const count = form.slides.length
  const focusTile = (index: number): void => {
    strip.current?.querySelector<HTMLButtonElement>(`[data-slide="${index}"]`)?.focus()
  }
  // The strip is one stop of the Tab key; inside it the arrows go from slide to slide, and with Alt they carry the slide along.
  const onKey = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const step = stepOf(event.key)
    if (step === 0 || disabled) return
    const to = index + step
    if (to < 0 || to >= count) return
    event.preventDefault()
    if (event.altKey) onMove(index, to)
    else onSelect(to)
    // The tile the key was pressed on is drawn again in its new place: the focus follows the slide.
    requestAnimationFrame(() => focusTile(to))
  }
  const canAdd = canAddSlide(form)
  return (
    <div className="quick-slide-strip" ref={strip} role="listbox" aria-label="Slides of the carousel" aria-orientation="horizontal" data-testid="quick-slide-strip">
      {form.slides.map((slide, index) => (
        <button
          key={index}
          type="button"
          role="option"
          aria-selected={index === at}
          tabIndex={index === at ? 0 : -1}
          className={`quick-slide-tile${index === at ? ' on' : ''}${drag.isTarget(index) ? ' over' : ''}`}
          data-shape={form.card.shape}
          data-slide={index}
          data-testid={`quick-slide-${index + 1}`}
          disabled={disabled}
          draggable={!disabled}
          title="Press to write this slide. Drag it, or press Alt with an arrow key, to move it."
          onClick={() => onSelect(index)}
          onKeyDown={(event) => onKey(event, index)}
          {...drag.handlers(index)}
        >
          <SlideFace url={live[index]?.url} number={index + 1} headline={slide.headline} />
        </button>
      ))}
      <button type="button" className="quick-slide-add" onClick={onAdd} disabled={disabled || !canAdd} title={canAdd ? 'Add a slide after this one' : `A carousel has at most ${CAROUSEL_MAX_SLIDES} slides`} aria-label="Add a slide" data-testid="quick-slide-add">
        +
      </button>
    </div>
  )
}

/** What a tile shows: the slide as it is drawn now, its number and its headline. */
function SlideFace({ url, number, headline }: { url: string | null | undefined; number: number; headline: string }) {
  return (
    <>
      <span className="quick-slide-thumb">{url ? <img src={url} alt="" draggable={false} /> : null}</span>
      <span className="quick-slide-name">
        <span className="quick-slide-number">{number}</span>
        <span className="quick-slide-words" data-no-i18n>
          {headline.trim() || '…'}
        </span>
      </span>
    </>
  )
}
