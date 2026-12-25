// One run of an AI help of the composer: the call with its busy state and its error, whether the help is still on the screen when the answer
// arrives, and the focus given back to its button.

import { useEffect, useRef } from 'react'
import { useAction } from '../../../../hooks'
import { useMounted } from '../use-latest'

export interface HelpRun {
  /** Remembers whether the focus is in the help now, before its button goes off. */
  noteFocus: () => void
  /** False once the help was taken off the screen: its answer has nothing to fill. */
  shown: () => boolean
}

/** `root` goes on the element that holds the help and its button (`.quick-ai-btn`). */
export function useHelpRun<T extends HTMLElement, A extends unknown[] = []>(help: (at: HelpRun, ...args: A) => Promise<void>) {
  const mounted = useMounted()
  // A button that is disabled while the AI works loses the focus to the page (lesson 138): give it back when the work ends.
  const root = useRef<T>(null)
  const hadFocus = useRef(false)
  const noteFocus = (): void => {
    hadFocus.current = root.current?.contains(document.activeElement) ?? false
  }
  const [run, state] = useAction((...args: A) => help({ noteFocus, shown: () => mounted.current }, ...args))

  useEffect(() => {
    if (state.busy || !hadFocus.current) return
    hadFocus.current = false
    if (document.activeElement === document.body) root.current?.querySelector<HTMLButtonElement>('.quick-ai-btn')?.focus()
  }, [state.busy])

  return { root, run, busy: state.busy, error: state.error }
}
