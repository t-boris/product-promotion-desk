import { CAROUSEL_MIN_SLIDES, SLIDE_HEADLINE_MAX, SLIDE_TEXT_MAX, type CardSlide } from '../../../../../shared/quick-post'
import { Button } from '../../../ui'
import { slideCounter } from './limits'

interface Props {
  /** The id the ids of the fields are made from. */
  id: string
  slide: CardSlide
  /** Which slide it is, and of how many. */
  at: number
  count: number
  canRemove: boolean
  disabled: boolean
  onMove: (from: number, to: number) => void
  onRemove: () => void
  onChange: (patch: Partial<CardSlide>) => void
}

/** The one slide being written: its place in the carousel, its headline and its short text. */
export function SlideFields({ id, slide, at, count, canRemove, disabled, onMove, onRemove, onChange }: Props) {
  return (
    <div className="quick-slide-edit" data-testid="quick-slide-edit">
      <div className="quick-slide-head">
        <span className="field-label" data-testid="quick-slide-place">
          {`Slide ${at + 1} of ${count}`}
        </span>
        <div className="quick-slide-actions">
          <Button onClick={() => onMove(at, at - 1)} disabled={disabled || at === 0} aria-label="Move this slide left" title="Move this slide left" data-testid="quick-slide-left">
            ←
          </Button>
          <Button onClick={() => onMove(at, at + 1)} disabled={disabled || at === count - 1} aria-label="Move this slide right" title="Move this slide right" data-testid="quick-slide-right">
            →
          </Button>
          <Button onClick={onRemove} disabled={disabled || !canRemove} aria-describedby={canRemove ? undefined : `${id}-least`} data-testid="quick-slide-remove">
            Remove
          </Button>
        </div>
      </div>
      {!canRemove && (
        <span className="hint" id={`${id}-least`} data-testid="quick-slide-least">
          {`A carousel has at least ${CAROUSEL_MIN_SLIDES} slides. For one picture choose “Card”.`}
        </span>
      )}
      <HeadlineField id={`${id}-headline`} value={slide.headline} disabled={disabled} onChange={(headline) => onChange({ headline })} />
      <TextField id={`${id}-text`} value={slide.text} disabled={disabled} onChange={(text) => onChange({ text })} />
    </div>
  )
}

interface FieldProps {
  id: string
  value: string
  disabled: boolean
  onChange: (value: string) => void
}

function HeadlineField({ id, value, disabled, onChange }: FieldProps) {
  const counter = slideCounter(value, SLIDE_HEADLINE_MAX)
  return (
    <div className="field">
      <div className="quick-slide-label">
        <label className="field-label" htmlFor={id}>
          Headline
        </label>
        <span className={`quick-counter${counter.full ? ' full' : ''}`} id={`${id}-count`} data-testid="quick-slide-headline-count">
          {counter.label}
        </span>
      </div>
      <input id={id} className="input" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} aria-describedby={`${id}-count`} data-testid="quick-slide-headline" />
    </div>
  )
}

function TextField({ id, value, disabled, onChange }: FieldProps) {
  const counter = slideCounter(value, SLIDE_TEXT_MAX)
  return (
    <div className="field">
      <div className="quick-slide-label">
        <label className="field-label" htmlFor={id}>
          Text
        </label>
        <span className={`quick-counter${counter.full ? ' full' : ''}`} id={`${id}-count`} data-testid="quick-slide-text-count">
          {counter.label}
        </span>
      </div>
      <textarea
        id={id}
        className="input quick-slide-text"
        rows={3}
        value={value}
        disabled={disabled}
        placeholder="A short text under the headline (optional)"
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={`${id}-count`}
        data-testid="quick-slide-text"
      />
    </div>
  )
}
