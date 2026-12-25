import type { PromotionGoal } from '../../../../shared/types'
import { AiField } from '../../assist/AiField'
import type { Blocked } from '../../assist/block'
import { Badge, Button, ConfirmAction, ErrorNote, Hint, useOpenForm } from '../../ui'
import { GoalTargetRow } from './GoalTargetRow'
import { around, hasText } from './goal-ideas'
import { useTabMainVariant } from './LaunchPath'
import { useGoalForm, type GoalFormOptions, type GoalFormState } from './use-goal-form'

interface GoalCardProps extends GoalFormOptions {
  heading: string
  /** True while this is the goal saved last and it has not been edited since. */
  saved: boolean
  /** Why the AI cannot write or improve a field (null when it can). */
  fieldBlock: Blocked | null
  onCancel?: () => void
  onOpenResults: () => void
}

/** One goal: either a stored one (edit, remove) or a new one that has not been saved yet. */
export function GoalCard(props: GoalCardProps) {
  const { productId, goal, heading, saved, fieldBlock, onCancel, onOpenResults } = props
  const form = useGoalForm(props)
  // The form is on demand when the owner opened it: an edit of a stored goal, or a new card that can be cancelled. The lone first-goal
  // form is the screen's resting main action, so it steps back while an on-demand form of the screen is open, and while the goal is not the path's
  // next stage (the path's own next stage owns the filled button then, BUG-065).
  const onDemand = goal !== null ? form.editing : onCancel !== undefined
  const saveVariant = useOpenForm(onDemand)
  const restingVariant = useTabMainVariant('goal')
  const id = goal?.id ?? 'new'

  return (
    <div className="goal-card" data-testid={`goal-card-${id}`}>
      {goal && !form.editing ? (
        <GoalSummary productId={productId} goal={goal} heading={heading} saved={saved} form={form} onOpenResults={onOpenResults} />
      ) : (
        <>
          <strong>{heading}</strong>
          <FilledFromIdea id={id} form={form} />
          <GoalTextFields id={id} productId={productId} form={form} blocked={fieldBlock} />
          <ErrorNote error={form.saving.error ?? form.removing.error} />
          <div className="row">
            <SaveGoal goal={goal} form={form} variant={onDemand ? saveVariant : restingVariant} />
            <SaveOffReason goal={goal} saved={saved} form={form} />
            <span className="sep" />
            {goal ? <LeaveStoredGoal goal={goal} form={form} /> : onCancel && <Button onClick={onCancel}>Cancel</Button>}
          </div>
        </>
      )}
    </div>
  )
}

/** A stored goal at rest: what to do, how it is judged, its number and date. */
function GoalSummary({ productId, goal, heading, saved, form, onOpenResults }: { productId: string; goal: PromotionGoal; heading: string; saved: boolean; form: GoalFormState; onOpenResults: () => void }) {
  return (
    <>
      <div className="goal-summary-head">
        <strong>{heading}</strong>
        {saved && <Badge tone="good">Saved</Badge>}
      </div>
      <div className="goal-target" data-testid={`goal-summary-target-${goal.id}`}>
        {goal.targetAction}
      </div>
      {goal.successMetrics.length > 0 && (
        <div className="row" aria-label="Success metrics">
          {goal.successMetrics.map((metric) => (
            <Badge key={metric}>{metric}</Badge>
          ))}
        </div>
      )}
      {goal.notes && <Hint>{goal.notes}</Hint>}
      <GoalTargetRow productId={productId} goalId={goal.id} />
      {saved && (
        <div className="note good" role="status" data-testid={`goal-saved-${goal.id}`}>
          <span>Goal saved. It now appears on the Overview.</span>{' '}
          <Button onClick={onOpenResults} data-testid={`goal-open-results-${goal.id}`}>
            Show on Overview
          </Button>
        </div>
      )}
      <ErrorNote error={form.removing.error} />
      <div className="row">
        <Button onClick={form.openEdit} data-testid={`goal-edit-${goal.id}`}>
          Edit
        </Button>
        <span className="sep" />
        <RemoveGoal goal={goal} form={form} quiet />
      </div>
    </>
  )
}

function RemoveGoal({ goal, form, quiet = false }: { goal: PromotionGoal; form: GoalFormState; quiet?: boolean }) {
  return (
    <ConfirmAction
      label="Remove goal"
      variant={quiet ? 'quiet' : undefined}
      className={quiet ? 'danger' : undefined}
      question="Removes this goal from the product."
      confirmLabel="Remove"
      onConfirm={() => form.remove()}
      testId={`goal-remove-${goal.id}`}
      confirmTestId={`goal-remove-confirm-${goal.id}`}
    />
  )
}

/** Says that the form holds the AI's idea, for as long as the owner has not changed it, with the way back to what was typed before. */
function FilledFromIdea({ id, form }: { id: string; form: GoalFormState }) {
  const idea = form.untouchedIdea
  if (!idea) return null
  return (
    <div className="ai-undo" role="status" data-testid={`goal-from-idea-${id}`}>
      <span className="hint">Filled from the AI’s idea. Check it, then add the goal.</span>
      {hasText(idea.before) && (
        <Button variant="quiet" onClick={() => form.undoIdea(idea.before)} data-testid={`goal-from-idea-undo-${id}`}>
          Undo
        </Button>
      )}
    </div>
  )
}

/** The three texts of a goal, each with the AI beside it. */
function GoalTextFields({ id, productId, form, blocked }: { id: string; productId: string; form: GoalFormState; blocked: Blocked | null }) {
  const { fields, change, targetRef } = form
  return (
    <>
      <AiField
        label="Target action"
        hint="The one thing you want people to do, for example: create the first natal chart, join the waitlist."
        field="goal.targetAction"
        productId={productId}
        value={fields.targetAction}
        onChange={(text) => change({ targetAction: text })}
        around={around(fields, 'targetAction')}
        blocked={blocked}
        testId={`goal-target-ai-${id}`}
      >
        {(inputId) => <input id={inputId} ref={targetRef} className="input" value={fields.targetAction} onChange={(e) => change({ targetAction: e.target.value })} data-testid={`goal-target-${id}`} />}
      </AiField>
      <AiField
        label="Success metrics"
        hint="One per line, for example: charts created, sign-ups, return visits."
        field="goal.metrics"
        productId={productId}
        value={fields.metrics}
        onChange={(text) => change({ metrics: text })}
        around={around(fields, 'metrics')}
        blocked={blocked}
        testId={`goal-metrics-ai-${id}`}
      >
        {(inputId) => <textarea id={inputId} className="input" value={fields.metrics} onChange={(e) => change({ metrics: e.target.value })} data-testid={`goal-metrics-${id}`} />}
      </AiField>
      <AiField
        label="Notes (optional)"
        field="goal.notes"
        productId={productId}
        value={fields.notes}
        onChange={(text) => change({ notes: text })}
        around={around(fields, 'notes')}
        blocked={blocked}
        testId={`goal-notes-ai-${id}`}
      >
        {(inputId) => <textarea id={inputId} className="input" value={fields.notes} onChange={(e) => change({ notes: e.target.value })} data-testid={`goal-notes-${id}`} />}
      </AiField>
    </>
  )
}

function SaveGoal({ goal, form, variant }: { goal: PromotionGoal | null; form: GoalFormState; variant: ReturnType<typeof useOpenForm> }) {
  const { dirty, needsTarget, save, saving } = form
  const label = goal ? 'Save goal' : 'Add goal'
  return (
    <Button variant={variant} onClick={() => void save()} disabled={!dirty || needsTarget || saving.busy} data-testid={`goal-save-${goal?.id ?? 'new'}`}>
      {saving.busy ? 'Saving…' : label}
    </Button>
  )
}

/** Why the save button is off. */
function SaveOffReason({ goal, saved, form }: { goal: PromotionGoal | null; saved: boolean; form: GoalFormState }) {
  if (form.dirty) {
    if (!form.needsTarget) return null
    return (
      <span className="hint warn" data-testid={`goal-needs-target-${goal?.id ?? 'new'}`}>
        Write the target action to save the goal.
      </span>
    )
  }
  if (!goal || saved) return null
  return (
    <span className="hint" data-testid={`goal-unchanged-${goal.id}`}>
      Nothing to save: this is the stored goal.
    </span>
  )
}

/** The two ways out of an edit of a stored goal without saving it. */
function LeaveStoredGoal({ goal, form }: { goal: PromotionGoal; form: GoalFormState }) {
  return (
    <>
      <Button variant="quiet" onClick={form.cancelEdit}>
        Cancel
      </Button>
      <RemoveGoal goal={goal} form={form} />
    </>
  )
}
