// Whether the assistant's panel is open. The top bar, the panel and the Overview card share it, and it outlives a restart as a per-viewer
// convenience: without browser storage the panel simply starts closed.
import { useSyncExternalStore } from 'react'

const KEY = 'ppd.assistant-open'
const listeners = new Set<() => void>()

function stored(): boolean {
  try {
    return window.localStorage.getItem(KEY) === 'open'
  } catch {
    return false
  }
}

let open: boolean | null = null
const isOpen = (): boolean => (open ??= stored())

export function setAssistantOpen(next: boolean): void {
  open = next
  try {
    window.localStorage.setItem(KEY, next ? 'open' : 'closed')
  } catch {
    // The choice is not remembered; nothing else depends on it.
  }
  for (const listener of listeners) listener()
}

export function useAssistantOpen(): boolean {
  return useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }, isOpen, isOpen)
}
