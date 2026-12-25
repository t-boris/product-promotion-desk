import type { ReactNode } from 'react'
import type { AssumptionState, AssumptionSummary, StudyDetail } from '../../../../shared/research'
import { hasActiveFilters, hasNarrowingFilters, type ResearchFilters } from '../../../../shared/research-filters'
import type { Id } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { EmptyState, ErrorNote, Hint } from '../../ui'
import { AddAssumptionButton, AddAssumptionForm, useAddAssumption } from './AddAssumption'
import { AssumptionCard } from './AssumptionCard'
import type { OnDrilldown } from './drilldown'

function FilteredCountsHint({ shown, total, filtered }: { shown: number; total: number; filtered: boolean }) {
  return (
    <Hint>
      <span>Story counts below reflect the active filters</span> ({shown} <span>of</span> {total} <span>included stories</span>).{' '}
      <span>Owner-confirmed states remain on the assumption.</span>
      {filtered && <> <span>Clear the filters to confirm an assumption state for the complete sample.</span></>}
    </Hint>
  )
}

function NoAssumptions({ action }: { action: ReactNode }) {
  return (
    <EmptyState title="No assumptions yet" art="list" action={action}>
      Add the assumptions you want to test, one at a time. Each story can be marked for, against or unclear per assumption.
    </EmptyState>
  )
}

interface AssumptionsTabProps {
  study: StudyDetail
  assumptions: AssumptionSummary[]
  filters: ResearchFilters
  totalIncluded: number
  filteredIncludedCount: number
  onDrilldown: OnDrilldown
  onReload: () => void
}

export function AssumptionsTab({ study, assumptions, filters, totalIncluded, filteredIncludedCount, onDrilldown, onReload }: AssumptionsTabProps) {
  const ref = { productId: study.productId, studyId: study.id }
  const customers = useQuery('research.customerAnswers', ref, ['research']).data ?? []
  const [setState, settingState] = useAction(async (assumptionId: Id, state: AssumptionState | null) => {
    await call('research.analysis.setAssumptionState', { ...ref, assumptionId, state })
    onReload()
  })
  const form = useAddAssumption(study, onReload)

  const busy = settingState.busy || form.saving.busy
  const filtered = hasNarrowingFilters(filters) || filters.inclusion === 'excluded'

  return (
    <div className="stack" data-testid="research-panel-assumptions">
      <ErrorNote error={settingState.error ?? form.saving.error} />
      {hasActiveFilters(filters) && <FilteredCountsHint shown={filteredIncludedCount} total={totalIncluded} filtered={filtered} />}
      {assumptions.length === 0 ? (
        <NoAssumptions action={!form.adding && <AddAssumptionButton onOpen={form.open} />} />
      ) : (
        <div className="stack">
          {assumptions.map((assumption, index) => (
            <AssumptionCard
              key={assumption.id}
              code={`A${index + 1}`}
              assumption={assumption}
              customerAnswers={customers.filter((answer) => answer.assumption?.id === assumption.id).length}
              locked={busy || filtered}
              onSetState={(state) => void setState(assumption.id, state)}
              onDrilldown={onDrilldown}
            />
          ))}
          {!form.adding && <div><AddAssumptionButton disabled={busy} onOpen={form.open} /></div>}
        </div>
      )}

      {form.adding && <AddAssumptionForm form={form} busy={busy} />}

      <Hint>
Evidence states: No data, Not enough data, Supported, Contested, Mixed. A state other than "Not enough data" is suggested only from three stories that take a side. No numeric confidence score is shown; the owner confirms the final state.
      </Hint>
    </div>
  )
}
