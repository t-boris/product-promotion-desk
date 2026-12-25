// What an answer that took a while needs to know when it arrives: whether the part of the screen that asked is still there, and what it holds now.

import { useEffect, useRef, type RefObject } from 'react'

/** True while the component is on the screen: the owner may close it, or the channels may bring the other kind of form, while the AI works. */
export function useMounted(): RefObject<boolean> {
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  return mounted
}

/** The value as it is now, readable after an await: the owner may keep working meanwhile. */
export function useLatest<T>(value: T): RefObject<T> {
  const latest = useRef(value)
  latest.current = value
  return latest
}
