import { useEffect, useRef, useState } from 'react'

const PAUSE_MS = 400

/**
 * What the owner types, kept here until it is saved: a moment after the typing pauses, when the field is left (`flush`) and when the screen is left.
 * The saved value is shown again once the save went through; when it did not, the typed words stay.
 */
export function useDraft<T>(value: T, save: (value: T) => Promise<boolean>): { shown: T; change: (value: T) => void; flush: () => void } {
  const [draft, setDraft] = useState<{ value: T } | null>(null)
  const pending = useRef<{ value: T } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const saver = useRef(save)
  saver.current = save
  const flush = (): void => {
    clearTimeout(timer.current)
    const typed = pending.current
    if (!typed) return
    pending.current = null
    void saver.current(typed.value).then((saved) => {
      if (saved) setDraft((now) => (now === typed ? null : now))
    })
  }
  const last = useRef(flush)
  last.current = flush
  useEffect(() => () => last.current(), [])
  return {
    shown: draft ? draft.value : value,
    change: (next) => {
      pending.current = { value: next }
      setDraft(pending.current)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => last.current(), PAUSE_MS)
    },
    flush
  }
}
