// The work of the AI on one text field: the owner's wish, the run, what happened to its answer, and the way back to the text before it.

import { useEffect, useRef, useState, type RefObject } from 'react'
import { useAction } from '../hooks'
import { answerFate, canUndo, fieldAction, type AnswerFate, type AppliedText } from './field-logic'

/** What the AI is asked for one text: the text as it is, and the owner's wish when the field is filled. */
export interface AskRequest {
  current: string
  instruction: string | undefined
}

interface HelpedField {
  value: string
  onChange: (text: string) => void
  ask: (request: AskRequest) => Promise<string>
  /** What the answer depends on besides the field, as one string; null when it depends on nothing else. */
  around: string | null
  /** The form is busy with something else: an answer that arrives now is dropped. */
  locked: boolean
  onSettled: ((applied: boolean) => void) | undefined
}

function useMounted(): RefObject<boolean> {
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  return mounted
}

export function useFieldHelp({ value, onChange, ask, around, locked, onSettled }: HelpedField) {
  const [wishOpen, setWishOpen] = useState(false)
  const [wish, setWish] = useState('')
  const [applied, setApplied] = useState<AppliedText | null>(null)
  const [skipped, setSkipped] = useState<AnswerFate | null>(null)
  const action = fieldAction(value)
  // The field as it is when the answer arrives: the owner may keep typing while the AI works, and the form may be closed meanwhile.
  const latest = useRef({ value, around, locked })
  latest.current = { value, around, locked }
  const mounted = useMounted()
  // A button that is disabled while the AI works loses the focus to the page (lesson 138): give it back when the work ends.
  const root = useRef<HTMLDivElement>(null)
  const hadFocus = useRef(false)

  const [run, state] = useAction(async () => {
    const before = value
    const checkedAgainst = around
    hadFocus.current = root.current?.contains(document.activeElement) ?? false
    setSkipped(null)
    const text = await ask({ current: value, instruction: action.kind === 'improve' ? wish : undefined })
    if (!mounted.current) return // the form was closed: nothing is left to fill
    setWishOpen(false)
    setWish('')
    const fate = answerFate({ value: before, around: checkedAgainst }, latest.current)
    onSettled?.(fate === 'apply')
    if (fate !== 'apply') {
      setSkipped(fate) // typing meanwhile wins, and an answer checked against a draft that moved on is dropped, not merged
      return
    }
    onChange(text)
    setApplied({ text, before })
  })

  useEffect(() => {
    if (state.busy || !hadFocus.current) return
    hadFocus.current = false
    if (document.activeElement === document.body) root.current?.querySelector<HTMLButtonElement>('.field-head button')?.focus()
  }, [state.busy])

  const start = (): void => {
    if (action.kind === 'improve') setWishOpen((open) => !open)
    else void run()
  }
  const undo = (applied: AppliedText): void => {
    onChange(applied.before)
    setApplied(null)
  }

  return { root, action, busy: state.busy, error: state.error, wish, setWish, wishOpen, setWishOpen, skipped, undoable: canUndo(value, applied) ? applied : null, run, start, undo }
}

export type FieldHelp = ReturnType<typeof useFieldHelp>
