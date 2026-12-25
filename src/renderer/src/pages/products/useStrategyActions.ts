import { useState } from 'react'
import { strategyById, type StrategyApplyResult, type StrategyId } from '../../../../shared/promotion-strategies'
import { call, useAction } from '../../hooks'

export interface StrategyChoice {
  primaryId: StrategyId
  secondaryId?: StrategyId | null
  rationale?: string
  customNotes?: string
}

const countChannels = (count: number): string => `${count} channel${count === 1 ? '' : 's'}`

function autoSelectedText(res: StrategyApplyResult): string {
  const name = strategyById(res.view.activeId)?.name ?? 'Strategy'
  const mix = res.channelsUpdated > 0 ? ` and draft-only content mix updated on ${countChannels(res.channelsUpdated)}` : ''
  return `AI selected "${name}". Focus limit set to ${res.channelLimit} channels${mix}. Nothing was approved or published.`
}

function appliedText(res: StrategyApplyResult): string {
  const venues = res.software ? ', enabled Launch Venues' : ''
  const mix = res.channelsUpdated > 0 ? `, and updated draft-only mix rhythm on ${countChannels(res.channelsUpdated)}` : ''
  return `Applied focus limit (${res.channelLimit} channels)${venues}${mix}.`
}

/** Everything the Strategy step can do, with one line on what the last action did. One action runs at a time: `busy` covers them all. */
export function useStrategyActions(productId: string) {
  const [statusNote, setStatusNote] = useState<string | null>(null)

  const [autoSelect, autoSelecting] = useAction(async () => {
    setStatusNote(autoSelectedText(await call('strategy.autoSelect', { productId, applyToChannels: true })))
  })
  const [propose, proposing] = useAction(async () => {
    await call('strategy.propose', { productId })
    setStatusNote('AI prepared a strategy recommendation below for your review.')
  })
  const [select, selecting] = useAction(async (choice: StrategyChoice) => {
    await call('strategy.select', { productId, ...choice })
    setStatusNote(`Active strategy set to "${strategyById(choice.primaryId)?.name ?? choice.primaryId}".`)
  })
  const [applyDefaults, applying] = useAction(async () => {
    setStatusNote(appliedText(await call('strategy.apply', { productId, applyToChannels: true })))
  })
  const [dismiss, dismissing] = useAction(async () => {
    await call('strategy.dismiss', { productId })
    setStatusNote(null)
  })
  const [clear, clearing] = useAction(async () => {
    await call('strategy.clear', { productId })
    setStatusNote('Active strategy cleared. Existing channel settings were kept.')
  })

  const all = [autoSelecting, proposing, selecting, applying, dismissing, clearing]
  return {
    statusNote,
    autoSelect,
    propose,
    select,
    applyDefaults,
    dismiss,
    clear,
    autoSelecting: autoSelecting.busy,
    proposing: proposing.busy,
    applying: applying.busy,
    busy: all.some((action) => action.busy),
    error: all.map((action) => action.error).find((error) => error !== null) ?? null
  }
}

export type StrategyActions = ReturnType<typeof useStrategyActions>
