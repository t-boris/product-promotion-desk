import { useState } from 'react'
import type { Id } from '../../../../shared/types'
import { call, useAction } from '../../hooks'

export interface ReadNow {
  check: () => void
  busy: boolean
  error: string | null
  /** How the last press ended; null while none did. */
  result: { state: 'read' | 'unavailable' | 'failed' | 'stopped'; message: string } | null
}

/** "Check with AI": the AI opens this one post in the channel's account and reads it in full. It resolves when the AI is done; the card reloads by itself. */
export function useReadNow(findingId: Id): ReadNow {
  const [readNow, reading] = useAction(() => call('findings.readNow', { id: findingId }))
  const [result, setResult] = useState<ReadNow['result']>(null)
  const check = async (): Promise<void> => {
    setResult(null)
    const answer = await readNow()
    if (answer) setResult(answer)
  }
  return { check: () => void check(), busy: reading.busy, error: reading.error, result }
}
