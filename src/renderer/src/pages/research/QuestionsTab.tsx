import type { ReactNode } from 'react'
import type { AnalysisStory, AssumptionSummary, StudyDetail } from '../../../../shared/research'
import { storyVersions, versionScopedStory, type QuestionVersionFilter } from '../../../../shared/research-filters'
import { Badge, Card, Hint, formatTime } from '../../ui'
import type { OnDrilldown } from './drilldown'
import { QuestionsPanel } from './QuestionsPanel'
import { RepliesPanel } from './RepliesPanel'

interface QuestionVersionsProps {
  study: StudyDetail
  assumptions: AssumptionSummary[]
  filteredStories: AnalysisStory[]
  versionFilter: QuestionVersionFilter
  onDrilldown: OnDrilldown
}

export function QuestionsTab({
  study,
  assumptions,
  filteredStories,
  versionFilter = 'all',
  analysisPending,
  onDrilldown
}: Omit<QuestionVersionsProps, 'versionFilter'> & {
  versionFilter?: QuestionVersionFilter
  /** Shown in place of the version counts while the analysis is loading or has failed; the drafts and the replies below do not need it. */
  analysisPending?: ReactNode
}) {
  return (
    <div className="stack" data-testid="research-panel-questions">
      <Hint tone="warn" data-testid="research-publishing-disabled">
        Research publishing is disabled. You can prepare and locally review drafts, or verify and attach an existing thread to collect replies.
      </Hint>

      <Card title="Question versions and tested assumptions">
        {analysisPending ? analysisPending : (
          <>
            <TestedAssumptions assumptions={assumptions.filter((a) => a.inCurrentQuestion)} />
            <QuestionVersions study={study} assumptions={assumptions} filteredStories={filteredStories} versionFilter={versionFilter} onDrilldown={onDrilldown} />
          </>
        )}
        <Hint>
          Editing the question or changing assumptions after collection creates a new version; earlier answers remain linked to their original version.
        </Hint>
      </Card>

      <QuestionsPanel key={`questions:${study.version}`} study={study} />
      <RepliesPanel key={`replies:${study.version}`} study={study} />
    </div>
  )
}

function TestedAssumptions({ assumptions }: { assumptions: AssumptionSummary[] }) {
  if (!assumptions.length) return <Hint>No assumptions linked to the current question yet. Add them in the Assumptions tab or Edit study.</Hint>
  return (
    <div className="row research-chip-row" data-testid="research-question-assumptions">
      <span className="muted small">Current question tests:</span>
      {assumptions.map((assumption, index) => (
        <Badge key={assumption.id} tone="info">
          A{index + 1} · <span translate="no">{assumption.statement}</span>
        </Badge>
      ))}
    </div>
  )
}

/** Every wording of the question with the assumptions it tested and the answers linked to it. */
function QuestionVersions({ study, assumptions, filteredStories, versionFilter, onDrilldown }: QuestionVersionsProps) {
  const unknownVersionStories = filteredStories.filter((s) => storyVersions(s).length === 0)
  const storiesOf = (version: number): AnalysisStory[] => {
    if (versionFilter !== 'all' && versionFilter !== version) return []
    return filteredStories.filter((s) => storyVersions(s).includes(version)).map((s) => versionScopedStory(s, version))
  }
  return (
    <div className="research-table-wrap" tabIndex={0} role="region" aria-label="Question versions">
      <table className="table research-versions-table" data-testid="research-question-versions">
        <thead>
          <tr>
            <th>Version</th>
            <th>Question wording</th>
            <th>Assumptions tested</th>
            <th className="study-count">Answers linked</th>
            <th>Created</th>
          </tr>
        </thead>
        <tbody>
          {study.history.map((entry) => (
            <VersionRow
              key={entry.version}
              entry={entry}
              current={entry.version === study.version}
              assumptions={assumptions.filter((a) => a.questionVersions.includes(entry.version))}
              stories={storiesOf(entry.version)}
              onDrilldown={onDrilldown}
            />
          ))}
          {unknownVersionStories.length > 0 && <UnknownVersionRow stories={unknownVersionStories} onDrilldown={onDrilldown} />}
        </tbody>
      </table>
    </div>
  )
}

function VersionRow({ entry, current, assumptions, stories, onDrilldown }: {
  entry: StudyDetail['history'][number]
  current: boolean
  assumptions: AssumptionSummary[]
  stories: AnalysisStory[]
  onDrilldown: OnDrilldown
}) {
  const ids = stories.map((s) => s.evidence.id)
  return (
    <tr>
      <td>
        <strong>v{entry.version}</strong>
        {current && <> <Badge>Current</Badge></>}
      </td>
      <td translate="no">{entry.question}</td>
      <td>
        {assumptions.length > 0 ? (
          <span className="muted small" translate="no">
            {assumptions.map((a) => a.statement).join(' · ')}
          </span>
        ) : (
          <span className="muted small">Not stated</span>
        )}
      </td>
      <td className="study-count">
        {ids.length > 0 ? (
          <button
            type="button"
            className="link-btn"
            onClick={() => onDrilldown('Question version', ids, { detail: `v${entry.version}`, detailLiteral: true, questionVersion: entry.version })}
            data-testid={`research-version-answers-${entry.version}`}
          >
            {ids.length}
          </button>
        ) : (
          <span className="muted">0</span>
        )}
      </td>
      <td className="muted small">{formatTime(entry.createdAt)}</td>
    </tr>
  )
}

function UnknownVersionRow({ stories, onDrilldown }: { stories: AnalysisStory[]; onDrilldown: OnDrilldown }) {
  return (
    <tr>
      <td><span className="muted">Version unknown</span></td>
      <td className="muted">Collected before version tracking</td>
      <td className="muted">—</td>
      <td className="study-count">
        <button
          type="button"
          className="link-btn"
          onClick={() => onDrilldown('Version unknown', stories.map((s) => s.evidence.id), { questionVersion: 'unknown' })}
          data-testid="research-version-answers-unknown"
        >
          {stories.length}
        </button>
      </td>
      <td className="muted">—</td>
    </tr>
  )
}
