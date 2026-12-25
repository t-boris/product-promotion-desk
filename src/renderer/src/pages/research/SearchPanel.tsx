import { useState } from 'react'
import { searchSources, type ResearchStudy, type SearchPlan, type SearchView } from '../../../../shared/research'
import type { Id } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { AiProgressPanel } from '../../AiProgress'
import { Button, Card, ErrorNote, Hint, Loading, useMainVariant } from '../../ui'

import { placesProblem } from './PlacesFields'
import { SearchPlanFields } from './SearchPlanFields'
import { SearchResults } from './SearchResults'
import { studyStoppedReason } from './labels'

export { SearchResults } from './SearchResults'

/** What the owner can press here; a number is the search step to retry. */
type SearchOperation = 'save' | 'run' | 'continue' | number

type PlanOperation = Exclude<SearchOperation, 'continue'>

/** Retries one step of the last search, or saves the plan and, for a run, searches by it. */
async function carryOut(operation: PlanOperation, ref: { productId: Id; studyId: Id }, view: SearchView, plan: SearchPlan): Promise<void> {
  if (typeof operation === 'number') {
    await call('research.search.retry', { ...ref, runId: view.runId!, index: operation })
    return
  }
  await call(operation === 'run' ? 'research.search.run' : 'research.search.save', { ...ref, version: view.version, plan })
}

/** The saved plan of a study, the owner's unsaved edits of it, and the actions on both. */
function useSearchPlan(study: ResearchStudy, onContinue: () => Promise<void>) {
  const ref = { productId: study.productId, studyId: study.id }
  const query = useQuery('research.search', ref, ['research', 'channels', 'accounts'])
  const [draft, setDraft] = useState<SearchPlan>()
  const [runningSearch, setRunningSearch] = useState(false)
  const [invoke, action] = useAction(async (operation: SearchOperation) => {
    const current = query.data!
    if (operation === 'continue') return onContinue()
    const searches = operation === 'run' || typeof operation === 'number'
    if (searches) setRunningSearch(true)
    try {
      await carryOut(operation, ref, current, draft ?? current.plan)
      // A retry leaves the owner's unsaved edits alone; the others have just saved them.
      if (typeof operation !== 'number') setDraft(undefined)
      query.reload()
    } finally {
      if (searches) setRunningSearch(false)
    }
  })
  return { query, draft, setDraft, runningSearch, invoke, action }
}

function incompleteReason(plan: SearchPlan): string | null {
  if (plan.links.some((link) => !link.url.trim())) return 'Enter each attached thread link.'
  if (plan.web && !plan.phrases.some((line) => line.trim())) return 'Add a phrase or turn off web search.'
  return placesProblem(plan)
}

interface DisabledReasons { run: string | null; save: string | null; retry: string | null }

/** One sentence per disabled button, from the same condition that disables it. */
function disabledReasons(study: ResearchStudy, plan: SearchPlan, edited: boolean): DisabledReasons {
  const stopped = studyStoppedReason(study)
  const incomplete = incompleteReason(plan)
  const hasSource = searchSources(plan).length > 0
  return {
    run: stopped ?? (hasSource ? incomplete : 'Choose at least one source to search.'),
    save: edited ? incomplete : 'No changes to save.',
    retry: stopped ?? (edited ? 'Save or discard the plan edits before retrying a step.' : null)
  }
}

export function SearchPanel({ study, onContinue }: { study: ResearchStudy; onContinue: () => Promise<void> }) {
  const { query, draft, setDraft, runningSearch, invoke, action } = useSearchPlan(study, onContinue)
  if (query.error) return <ErrorNote error={query.error} />
  const view = query.data
  if (!view || view.version !== study.version) return <Loading what="Loading search plan" />
  const busy = action.busy || view.running
  const plan = draft ?? view.plan
  const reasons = disabledReasons(study, plan, !!draft)
  return (
    <Card title="Search plan">
      <Hint>Read only. Nothing will be posted or sent.</Hint>
      <SearchPlanFields plan={plan} channels={view.channels} disabled={busy} onChange={(fields) => setDraft({ ...plan, ...fields })} />
      <ErrorNote error={action.error} />
      <PlanActions edited={!!draft} busy={busy} reasons={reasons} onDiscard={() => setDraft(undefined)} onPress={(operation) => void invoke(operation)} />
      {(runningSearch || view.running) && <><Hint>Searching…</Hint><AiProgressPanel subject={study.id} /></>}
      {!!view.results.length && (
        <SearchResults view={view} disabled={busy || !!reasons.retry} retryReason={reasons.retry} onRetry={(index) => void invoke(index)}
          onContinue={() => void invoke('continue')} continueDisabled={busy} />
      )}
    </Card>
  )
}

/** The buttons under the plan, and why a disabled one is disabled. */
function PlanActions({ edited, busy, reasons, onDiscard, onPress }: {
  edited: boolean; busy: boolean; reasons: DisabledReasons; onDiscard: () => void; onPress: (operation: 'save' | 'run') => void
}) {
  const variant = useMainVariant()
  return (
    <>
      <div className="row study-form-actions">
        {edited && <Button variant="quiet" disabled={busy} onClick={onDiscard}>Discard edits</Button>}
        <Button disabled={busy || !!reasons.save} onClick={() => onPress('save')} data-testid="research-plan-save">Save plan</Button>
        <Button variant={variant} disabled={busy || !!reasons.run} onClick={() => onPress('run')} data-testid="research-run">
          Search for stories
        </Button>
      </div>
      {reasons.save && reasons.save !== reasons.run && <Hint>{reasons.save}</Hint>}
      {reasons.run && <Hint data-testid="research-run-reason">{reasons.run}</Hint>}
    </>
  )
}
