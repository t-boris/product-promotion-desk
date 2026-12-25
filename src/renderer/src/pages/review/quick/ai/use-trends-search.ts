// The search for what is talked about now, as the composer holds it: the owner's wish, the answer, and the angle as the owner edits it.

import { useState } from 'react'
import type { QuickTrendsResult } from '../../../../../../shared/quick-ai'
import { call } from '../../../../hooks'
import { useLatest } from '../use-latest'
import { trendsArgs, trendsFate, trendsSkippedNote } from './trends-logic'
import type { QuickTrendsProps } from './types'
import { useHelpRun } from './use-help-run'

export function useTrendsSearch({ productId, channelId }: Pick<QuickTrendsProps, 'productId' | 'channelId'>) {
  const [wish, setWish] = useState('')
  const [result, setResult] = useState<QuickTrendsResult | null>(null)
  const [draft, setDraft] = useState('')
  const [skipped, setSkipped] = useState<string | null>(null)
  const latest = useLatest({ channelId })
  const help = useHelpRun<HTMLElement>(async ({ noteFocus, shown }) => {
    if (channelId === null) return
    noteFocus()
    setSkipped(null)
    setResult(null)
    const answer = await call('quick.trends', trendsArgs(productId, channelId, wish))
    if (!shown()) return
    const note = trendsSkippedNote(trendsFate(channelId, latest.current.channelId))
    if (note) {
      setSkipped(note)
      return
    }
    setResult(answer)
    setDraft(answer.state === 'ready' && answer.angle ? answer.angle.text : '')
  })
  return { ...help, wish, setWish, result, hide: () => setResult(null), draft, setDraft, skipped }
}
