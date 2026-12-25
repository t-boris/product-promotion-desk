import type { KeyboardEvent } from 'react'
import { RESEARCH_TABS, type ResearchTab } from '../../route'
import { tabAfterKey } from '../../tab-keys'
import { SharedFilterBar } from './SharedFilterBar'
import type { OpenStudy, StorySelection } from './study-state'

const TAB_LABELS: Record<ResearchTab, string> = {
  assumptions: 'Assumptions',
  questions: 'Questions',
  answers: 'Answers',
  statistics: 'Statistics',
  conclusions: 'Conclusions'
}

/** How many things a tab holds under the chosen filters; null for a tab that shows no number. */
function tabCount(tab: ResearchTab, selection: StorySelection): number | null {
  if (tab === 'assumptions') return selection.filteredAssumptions.length
  if (tab === 'answers') return selection.visibleAnswers.length
  return null
}

/** The tabs of a study and the filters they share. */
export function StudyTabs({ open }: { open: OpenStudy }) {
  const { study, tab, data, screen, selection, moves } = open
  const analysed = !!data.analysis.data
  return (
    <div className="research-study-nav">
      <div className="tabs research-tabs" role="tablist" aria-label="Study sections">
        {RESEARCH_TABS.map((id) => (
          <StudyTab
            key={id}
            id={id}
            selected={tab === id}
            count={analysed ? tabCount(id, selection) : null}
            needsReview={id === 'conclusions' && study.summaryStale}
            onSelect={moves.selectTab}
          />
        ))}
      </div>

      {analysed && <SharedFilterBar
        study={study}
        stories={selection.allStories}
        filters={screen.filters}
        drilldown={screen.drilldown}
        shownCount={tab === 'answers' ? selection.visibleAnswers.length : selection.filteredCounted.length}
        showingAnswers={tab === 'answers'}
        totalIncluded={selection.totalIncluded}
        onChange={moves.changeFilters}
        onClearDrilldown={moves.clearDrilldown}
      />}
    </div>
  )
}

function StudyTab({ id, selected, count, needsReview, onSelect }: { id: ResearchTab; selected: boolean; count: number | null; needsReview: boolean; onSelect: (tab: ResearchTab) => void }) {
  const moveByKey = (event: KeyboardEvent): void => {
    const next = tabAfterKey(RESEARCH_TABS, id, event.key)
    if (next === null) return
    event.preventDefault()
    onSelect(next)
    document.getElementById(`research-tab-${next}`)?.focus()
  }
  return (
    <button
      type="button"
      role="tab"
      id={`research-tab-${id}`}
      aria-selected={selected}
      aria-controls={`research-panel-${id}`}
      tabIndex={selected ? 0 : -1}
      className={`tab research-tab${selected ? ' active' : ''}`}
      onClick={() => onSelect(id)}
      onKeyDown={moveByKey}
      data-testid={`research-tab-${id}`}
    >
      <span>{TAB_LABELS[id]}</span>
      {count !== null && (
        <span className="research-tab-count" data-testid={`research-tab-count-${id}`}>
          {count}
        </span>
      )}
      {needsReview && <span className="research-tab-dot" aria-label="Needs review" />}
    </button>
  )
}
