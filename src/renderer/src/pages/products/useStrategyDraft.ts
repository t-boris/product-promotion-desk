import { useEffect, useState } from 'react'
import type { ProductStrategyView } from '../../../../shared/promotion-strategies'

/** What identifies the saved choice: a new one replaces what stands in the fields. */
function stampOf(view: ProductStrategyView): string {
  return `${view.activeId ?? ''}|${view.secondaryId ?? ''}|${view.customNotes}|${view.chosenAt ?? ''}`
}

/** The notes and the secondary strategy as the owner is editing them; they start again from the saved ones when the choice changes. */
export function useStrategyDraft(view: ProductStrategyView | undefined) {
  const [notes, setNotes] = useState('')
  /** The id of the secondary strategy, '' for none. */
  const [secondary, setSecondary] = useState<string>('')

  const stamp = view ? stampOf(view) : null
  useEffect(() => {
    if (!view) return
    setNotes(view.customNotes)
    setSecondary(view.secondaryId ?? '')
  }, [stamp])

  return { notes, setNotes, secondary, setSecondary }
}

export type StrategyDraft = ReturnType<typeof useStrategyDraft>
