import { useEffect, useRef, useState } from 'react'
import type { Id, Product, PromotionGoal, PromotionGoalInput } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import type { GoalFields } from './goal-ideas'
import { lines } from './model'

/** What "Use this" hands to the new goal's form. Cleared by the form once it has taken it. */
export interface Prefill {
  fields: GoalFields
}

const fieldsOf = (goal: PromotionGoal | null): GoalFields => ({ targetAction: goal?.targetAction ?? '', metrics: (goal?.successMetrics ?? []).join('\n'), notes: goal?.notes ?? '' })

/** The same text, whatever the spacing: what is saved is trimmed, one metric per non-empty line. */
const normalized = (f: GoalFields): GoalFields => ({ targetAction: f.targetAction.trim(), metrics: lines(f.metrics).join('\n'), notes: f.notes.trim() })

const sameFields = (a: GoalFields, b: GoalFields): boolean => a.targetAction === b.targetAction && a.metrics === b.metrics && a.notes === b.notes

/** The goal as it is saved: a stored one keeps its id. */
const goalInput = (goal: PromotionGoal | null, text: GoalFields): PromotionGoalInput => ({
  ...(goal ? { id: goal.id } : {}),
  targetAction: text.targetAction,
  successMetrics: lines(text.metrics),
  notes: text.notes
})

export interface GoalFormOptions {
  productId: string
  /** The stored goal, or null for a new one that has not been saved yet. */
  goal: PromotionGoal | null
  /** An idea the owner chose with "Use this"; only a new goal's card takes it. */
  prefill?: Prefill | null
  onPrefillTaken?: () => void
  onEdit: () => void
  /** The product after a save or a removal, and the id of the goal that was saved (null after a removal). */
  onChanged: (product: Product, savedGoalId: Id | null) => void
}

/** The text of a goal's form, and an idea of the AI that can fill it. */
function useGoalFields({ goal, prefill, onPrefillTaken }: GoalFormOptions) {
  const [fields, setFields] = useState<GoalFields>(() => fieldsOf(goal))
  // An idea that filled this form: what was in it before (to undo), and what the idea wrote (the note shows while the owner has not changed it).
  const [fromIdea, setFromIdea] = useState<{ before: GoalFields; filled: GoalFields } | null>(null)
  const fieldsRef = useRef(fields)
  fieldsRef.current = fields
  const targetRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!prefill || goal !== null) return
    setFromIdea({ before: fieldsRef.current, filled: prefill.fields })
    setFields(prefill.fields)
    onPrefillTaken?.()
    targetRef.current?.focus()
  }, [prefill, goal, onPrefillTaken])

  const untouchedIdea = fromIdea && sameFields(normalized(fields), normalized(fromIdea.filled)) ? fromIdea : null
  const undoIdea = (before: GoalFields): void => {
    setFields(before)
    setFromIdea(null)
  }
  return { fields, setFields, targetRef, untouchedIdea, undoIdea }
}

/** One goal's form: its text, what is stored, whether it is open, and the save and the removal. */
export function useGoalForm(options: GoalFormOptions) {
  const { productId, goal, onEdit, onChanged } = options
  const { fields, setFields, ...idea } = useGoalFields(options)
  // What is stored for this goal right now; a new goal has nothing stored.
  const [stored, setStored] = useState<GoalFields | null>(() => (goal ? normalized(fieldsOf(goal)) : null))
  // A stored goal is a compact card (what to do, how it is judged) until the owner presses Edit; a new goal is a form from the start.
  const [editing, setEditing] = useState(goal === null)
  const current = normalized(fields)
  const [save, saving] = useAction(async () => {
    const result = await call('products.saveGoal', { id: productId, goal: goalInput(goal, current) })
    setStored(current)
    onChanged(result, goal?.id ?? null)
    setEditing(goal === null)
    return result
  })
  const [remove, removing] = useAction(async () => {
    if (!goal) return
    onChanged(await call('products.removeGoal', { id: productId, goalId: goal.id }), null)
  })

  const change = (patch: Partial<GoalFields>): void => {
    onEdit()
    setFields((now) => ({ ...now, ...patch }))
  }
  const openEdit = (): void => {
    onEdit()
    setEditing(true)
  }
  const cancelEdit = (): void => {
    setFields(fieldsOf(goal))
    setEditing(false)
  }
  const dirty = stored === null || !sameFields(current, stored)
  return { ...idea, fields, change, editing, openEdit, cancelEdit, dirty, needsTarget: current.targetAction === '', save, saving, remove, removing }
}

export type GoalFormState = ReturnType<typeof useGoalForm>
