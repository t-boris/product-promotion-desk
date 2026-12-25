import type { AnalysisStory, AssumptionSummary, ResearchRepliesView, ResearchSample, StudyDetail } from '../../../../shared/research'
import { drilldownSize, emptySetReason, type ResearchDrilldown, type ResearchFilters } from '../../../../shared/research-filters'
import type { Id } from '../../../../shared/types'
import { Badge, Button, Card, ErrorNote, Hint } from '../../ui'
import { AnswerGroups, NothingIncluded } from './AnswerGroups'
import type { AnswerRowContext } from './AnswerRow'
import { ResearchAddressLink } from './labels'
import { NoAnswers } from './NoAnswers'
import { SavedRecords } from './SavedRecords'
import { SearchPanel } from './SearchPanel'
import { DrilldownLabel } from './SharedFilterBar'
import { StoryDetailPane } from './StoryDetailPane'
import { readReplies } from './StoryReplyContext'
import { useAnswerActions, type AnswerActions } from './useAnswerActions'
import { useAnswerLists, type AnswerLists } from './useAnswerLists'
import { ANSWERS_LIST, useAnswerSelection } from './useAnswerSelection'

export { LabelRow } from './LabelRow'

interface AnswersTabProps {
  study: StudyDetail
  allStories: AnalysisStory[]
  visibleStories: AnalysisStory[]
  assumptions: AssumptionSummary[]
  repliesView: ResearchRepliesView | undefined
  sample: ResearchSample
  filters: ResearchFilters
  drilldown: ResearchDrilldown | null
  privacyRedacted?: boolean
  searchOpen: boolean
  onToggleSearch: (open: boolean) => void
  onClearFilters: () => void
  onClearDrilldown: () => void
  onContinueToConclusions: () => Promise<void>
  onReload: () => void
}

/** Why no counted story is shown; null when there is one. */
function emptyReasonOf({ allStories, visibleStories, filters }: AnswersTabProps) {
  return emptySetReason(allStories, visibleStories.filter((s) => s.evidence.counts), filters)
}

function AnswersBar({ drilldown, searchOpen, onToggleSearch, onClearDrilldown }: Pick<AnswersTabProps, 'drilldown' | 'searchOpen' | 'onToggleSearch' | 'onClearDrilldown'>) {
  return (
    <div className="row research-answers-bar">
      <Button
        variant={searchOpen ? 'secondary' : 'ghost'}
        onClick={() => onToggleSearch(!searchOpen)}
        data-testid="research-toggle-search"
      >
        {searchOpen ? 'Hide search plan' : 'Search plan'}
      </Button>
      {drilldown && (
        <div className="row research-drilldown-banner" data-testid="research-drilldown-banner">
          <Badge tone="info">Exact record selection</Badge>
          <strong><DrilldownLabel drilldown={drilldown} /></strong>
          <span className="muted small">({drilldownSize(drilldown)})</span>
          <Button variant="quiet" onClick={onClearDrilldown} data-testid="research-drilldown-clear">
            Clear selection
          </Button>
        </div>
      )}
    </div>
  )
}

function SelectedUnits({ units }: { units: NonNullable<ResearchDrilldown['units']> }) {
  return (
    <Card title={units.kind === 'threads' ? 'Selected source threads' : 'Selected buyer messages'}>
      <Hint>These are the exact records behind the count. The story list below provides their context.</Hint>
      <ol className="study-history" data-testid="research-drilldown-units">
        {units.records.map((record) => (
          <li key={record.id} data-unit-id={record.id}>
            <ResearchAddressLink url={record.url} showAddress />
            {' · '}{record.evidenceIds.length} <span>linked stories</span>
          </li>
        ))}
      </ol>
    </Card>
  )
}

interface AnswersSplitProps {
  tab: AnswersTabProps
  lists: AnswerLists
  selected: AnalysisStory | null
  onSelect: (id: Id) => void
  actions: AnswerActions
}

/** The stories on the left and the chosen one on the right. */
function AnswersSplit({ tab, lists, selected, onSelect, actions }: AnswersSplitProps) {
  const { study, filters, repliesView } = tab
  const questionVersion = tab.drilldown?.questionVersion ?? filters.questionVersion
  const replies = readReplies(repliesView)
  const context: AnswerRowContext = {
    selectedId: selected?.evidence.id ?? null,
    questionVersion,
    sample: tab.sample,
    busy: actions.busy,
    onSelect,
    onInclude: (evidence, included) => void actions.setIncluded(evidence, included)
  }
  return (
    <div className="research-answers-split">
      <div className="stack" data-testid={ANSWERS_LIST}>
        {tab.visibleStories.length === 0 && <NothingIncluded reason={emptyReasonOf(tab)} filters={filters} onClearFilters={tab.onClearFilters} />}
        <AnswerGroups lists={lists} context={context} ownMessages={replies.ownMessages} />
      </div>

      <div className="stack" data-testid="research-answer-detail">
        {selected ? (
          <StoryDetailPane
            key={selected.evidence.id}
            study={study}
            story={selected}
            assumptions={tab.assumptions}
            questionVersion={questionVersion}
            replyEntry={replies.byEvidence.get(selected.evidence.id)}
            clarificationSuggestion={repliesView?.clarificationSuggestion ?? ''}
            actions={actions}
            onReload={tab.onReload}
          />
        ) : (
          <Card>
            <Hint>Select a story on the left to inspect its labels, stances and source link.</Hint>
          </Card>
        )}
      </div>
    </div>
  )
}

export function AnswersTab(props: AnswersTabProps) {
  const { study, filters, drilldown, searchOpen, onClearDrilldown } = props
  const actions = useAnswerActions(study, props.onReload)
  const lists = useAnswerLists(props)
  const { selected, select } = useAnswerSelection(lists)

  if (drilldown?.snapshotId) {
    return <SavedRecords records={lists.saved} liveStories={props.allStories} privacyRedacted={props.privacyRedacted} onClear={onClearDrilldown} />
  }

  return (
    <div className="stack" data-testid="research-panel-answers">
      <AnswersBar drilldown={drilldown} searchOpen={searchOpen} onToggleSearch={props.onToggleSearch} onClearDrilldown={onClearDrilldown} />
      {drilldown?.units && <SelectedUnits units={drilldown.units} />}
      {searchOpen && <SearchPanel key={study.version} study={study} onContinue={props.onContinueToConclusions} />}
      <ErrorNote error={actions.error} />

      {props.visibleStories.length === 0 && lists.excluded.total === 0 ? (
        <NoAnswers
          reason={emptyReasonOf(props)}
          filters={filters}
          drilldown={drilldown}
          searchOpen={searchOpen}
          onClearDrilldown={onClearDrilldown}
          onClearFilters={props.onClearFilters}
          onFindStories={() => props.onToggleSearch(true)}
        />
      ) : (
        <AnswersSplit tab={props} lists={lists} selected={selected} onSelect={select} actions={actions} />
      )}
    </div>
  )
}
