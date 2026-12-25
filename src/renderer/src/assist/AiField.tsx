import { useId, type ReactNode } from 'react'
import type { AssistField } from '../../../shared/types'
import { AiProgressPanel } from '../AiProgress'
import { call } from '../hooks'
import { Button, ErrorNote, Hint } from '../ui'
import type { Blocked } from './block'
import { skippedNote } from './field-logic'
import { useFieldHelp, type AskRequest, type FieldHelp } from './useFieldHelp'
import './assist.css'

export type { AskRequest } from './useFieldHelp'

interface AiTextFieldProps {
  label: string
  hint?: string
  value: string
  onChange: (text: string) => void
  ask: (request: AskRequest) => Promise<string>
  blocked: Blocked | null
  /** The form is busy with something else (saving): the AI waits; the control stays where it is. */
  disabled?: boolean
  /**
   * What the answer depends on besides this field (the other field of the draft, the channel it is written for), as one string. The answer
   * was checked against it; if it differs when the answer arrives, the answer is dropped.
   */
  around?: string | null
  /** What the AI run is about: while it works, the lines of its run (what it is doing, and what it searches for) are shown here. */
  progressSubject?: string
  /** The answer arrived: whether it was put into the field (false when the owner typed meanwhile or the draft moved on). */
  onSettled?: (applied: boolean) => void
  testId: string
  /** The input itself; it takes the id that ties it to the label. */
  children: (id: string) => ReactNode
}

/**
 * A text field with the AI beside its label: "Suggest with AI" writes an empty field, "Improve with AI" rewrites a filled one (the
 * owner can say what to change). The text goes into the field, never into storage: the owner reads it and saves the form. "Undo"
 * puts back what was there, for as long as the owner has not typed over the AI's text (the owner's typing is never replaced silently).
 * The AI control is never the filled button (V-10). `ask` is what makes the text: assist.refine for a field of a form (AiField below),
 * drafts.refine for the title or the text of a draft.
 */
export function AiTextField({ label, hint, value, onChange, ask, blocked, disabled = false, around = null, progressSubject, onSettled, testId, children }: AiTextFieldProps) {
  const id = useId()
  const help = useFieldHelp({ value, onChange, ask, around, locked: disabled, onSettled })
  return (
    <div className="field ai-field" ref={help.root} data-testid={`${testId}-field`}>
      <FieldHead id={id} label={label} help={help} blocked={blocked !== null} disabled={disabled} testId={testId} />
      {children(id)}
      {hint && <span className="hint">{hint}</span>}
      {help.wishOpen && !help.busy && <WishRow label={label} help={help} testId={testId} />}
      {blocked && (
        <Hint tone="warn" id={`${id}-blocked`} data-testid={`${testId}-blocked`}>
          {blocked.text} <a href={blocked.fix.href}>{blocked.fix.label}</a>
        </Hint>
      )}
      {help.busy && progressSubject && <AiProgressPanel subject={progressSubject} />}
      <ErrorNote error={help.error} />
      <AnswerNotes help={help} testId={testId} />
    </div>
  )
}

/** The label of the field, tied to the input by `id`, and the AI's button beside it. */
function FieldHead({ id, label, help, blocked, disabled, testId }: { id: string; label: string; help: FieldHelp; blocked: boolean; disabled: boolean; testId: string }) {
  const words = help.busy ? 'Thinking…' : help.action.label
  return (
    <div className="field-head">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <Button
        variant="secondary"
        onClick={help.start}
        disabled={blocked || help.busy || disabled}
        aria-label={`${words}: ${label}`}
        aria-describedby={blocked ? `${id}-blocked` : undefined}
        data-testid={`${testId}-ai`}
        aria-expanded={help.action.kind === 'improve' ? help.wishOpen : undefined}
      >
        {words}
      </Button>
    </div>
  )
}

/** What the owner wants changed in a filled field, before the AI rewrites it. */
function WishRow({ label, help, testId }: { label: string; help: FieldHelp; testId: string }) {
  return (
    <div className="ai-wish" data-testid={`${testId}-wish`}>
      <input
        className="input"
        value={help.wish}
        onChange={(e) => help.setWish(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          void help.run()
        }}
        maxLength={300}
        placeholder="What to change? For example: shorter, friendlier (optional)"
        aria-label={`What to change in ${label}`}
        data-testid={`${testId}-wish-input`}
      />
      <Button onClick={() => void help.run()} data-testid={`${testId}-wish-run`}>
        Improve
      </Button>
      <Button variant="quiet" onClick={() => help.setWishOpen(false)}>
        Cancel
      </Button>
    </div>
  )
}

/** What became of the AI's answer: why it was not used, or that it is in the field and can be taken back. */
function AnswerNotes({ help, testId }: { help: FieldHelp; testId: string }) {
  const { skipped, undoable } = help
  return (
    <>
      {skipped && (
        <p className="hint" role="status" data-testid={`${testId}-skipped`}>
          {skippedNote(skipped)}
        </p>
      )}
      {undoable && (
        <div className="ai-undo" role="status" data-testid={`${testId}-undo-note`}>
          <span className="hint">The AI wrote this text. Check it before you save.</span>
          <Button variant="quiet" onClick={() => help.undo(undoable)} data-testid={`${testId}-undo`}>
            Undo
          </Button>
        </div>
      )}
    </>
  )
}

/** A field of a form the AI can write or improve through assist.refine (a product's or a channel's text). */
export function AiField({
  label,
  hint,
  field,
  productId,
  channelId,
  value,
  onChange,
  around,
  blocked,
  testId,
  children
}: {
  label: string
  hint?: string
  field: AssistField
  productId?: string
  /** For a channel's text: the channel it is written for. */
  channelId?: string
  value: string
  onChange: (text: string) => void
  /** What the owner wrote in the other fields of the same form, so the AI fits the field into it. */
  around?: { label: string; text: string }[]
  blocked: Blocked | null
  testId: string
  /** The input itself; it takes the id that ties it to the label. */
  children: (id: string) => ReactNode
}) {
  const ask = async ({ current, instruction }: AskRequest): Promise<string> => (await call('assist.refine', { field, productId, channelId, current, instruction, around })).text
  return (
    <AiTextField label={label} hint={hint} value={value} onChange={onChange} ask={ask} blocked={blocked} testId={testId}>
      {children}
    </AiTextField>
  )
}
