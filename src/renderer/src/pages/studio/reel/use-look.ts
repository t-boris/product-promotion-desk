import { useEffect, useState } from 'react'
import { call } from '../../../hooks'

const EVERY_MS = 1000

/** The page as it looks now; null when the core cannot show it, which is no reason to stop asking. */
const lookAt = (id: string) => call('reels.visit.look', { id }).catch(() => null)

/** What the AI sees now: the picture of the page, asked for about once a second, only while the visit runs and the window is in sight. */
export function useLook(id: string, on: boolean): string | null {
  const [picture, setPicture] = useState<string | null>(null)
  useEffect(() => {
    if (!on) return
    let current = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const ask = async (): Promise<void> => {
      if (!document.hidden) {
        const look = await lookAt(id)
        if (!current) return
        if (look) setPicture(look.picture)
      }
      // The next question waits for the answer: a slow page is not asked twice at once.
      if (current) timer = setTimeout(() => void ask(), EVERY_MS)
    }
    void ask()
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [id, on])
  return on ? picture : null
}
