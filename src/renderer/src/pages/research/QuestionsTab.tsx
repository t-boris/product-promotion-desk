import type { ReactNode } from 'react'
import type { AnalysisStory, AssumptionSummary, StudyDetail } from '../../../../shared/research'
import { countStories, storyVersions, versionScopedStory, type QuestionVersionFilter, type ResearchDrilldownOptions } from '../../../../shared/research-filters'
import type { Id } from '../../../../shared/types'
import { Badge, Card, Hint, formatTime } from '../../ui'
import { QuestionsPanel } from './QuestionsPanel'
import { RepliesPanel } from './RepliesPanel'

export function QuestionsTab({
  study,
  assumptions,
  filteredStories,
  versionFilter = 'all',
  analysisPending,
  onDrilldown
}: {
  study: StudyDetail
  assumptions: AssumptionSummary[]
  filteredStories: AnalysisStory[]
  versionFilter?: QuestionVersionFilter
  /** Shown in place of the version counts while the analysis is loading or has failed; the drafts and the replies below do not need it. */
  analysisPending?: ReactNode
  onDrilldown: (label: string, evidenceIds: Id[], options?: ResearchDrilldownOptions) => void
}) {
  const currentAssumptions = assumptions.filter((a) => a.inCurrentQuestion)
  const unknownVersionStories = filteredStories.filter((s) => storyVersions(s).length === 0)

  return (
    <div className="stack" data-testid="research-panel-questions">
      <Hint tone="warn" data-testid="research-publishing-disabled">
        Research publishing is disabled. You can prepare and locally review drafts, or verify and attach an existing thread to collect replies.
      </Hint>

      <Card title="Question versions and tested assumptions">
        {analysisPending ? analysisPending : <>
        {currentAssumptions.length > 0 ? (
          <div className="row research-chip-row" data-testid="research-question-assumptions">
            <span className="muted small">Current question tests:</span>
            {currentAssumptions.map((assumption, index) => (
              <Badge key={assumption.id} tone="info">
                A{index + 1} · <span translate="no">{assumption.statement}</span>
              </Badge>
            ))}
          </div>
        ) : (
          <Hint>No assumptions linked to the current question yet. Add them in the Assumptions tab or Edit study.</Hint>
        )}
        <div className="research-table-wrap" tabIndex={0} role="region" aria-label="Question versions">
          <table className="table research-versions-table" data-testid="research-question-versions">
            <thead>
              <tr>
                <th>Version</th>
                <th>Question wording</th>
                <th>Assumptions tested</th>
                <th className="study-count">Answers linked</th>
                <th className="study-count">Unconfirmed labels</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {study.history.map((entry) => {
                const versionAssumptions = assumptions.filter((a) => a.questionVersions.includes(entry.version))
                const versionStories = versionFilter === 'all' || versionFilter === entry.version
                  ? filteredStories.filter((s) => storyVersions(s).includes(entry.version)).map((s) => versionScopedStory(s, entry.version))
                  : []
                const ids = versionStories.map((s) => s.evidence.id)
                return (
                  <tr key={entry.version}>
                    <td>
                      <strong>v{entry.version}</strong>
                      {entry.version === study.version && <> <Badge>Current</Badge></>}
                    </td>
                    <td translate="no">{entry.question}</td>
                    <td>
                      {versionAssumptions.length > 0 ? (
                        <span className="muted small" translate="no">
                          {versionAssumptions.map((a) => a.statement).join(' · ')}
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
                    <td className="study-count">{countStories(versionStories).unconfirmedLabels}</td>
                    <td className="muted small">{formatTime(entry.createdAt)}</td>
                  </tr>
                )
              })}
              {unknownVersionStories.length > 0 && (
                <tr>
                  <td><span className="muted">Version unknown</span></td>
                  <td className="muted">Collected before version tracking</td>
                  <td className="muted">—</td>
                  <td className="study-count">
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => onDrilldown('Version unknown', unknownVersionStories.map((s) => s.evidence.id), { questionVersion: 'unknown' })}
                      data-testid="research-version-answers-unknown"
                    >
                      {unknownVersionStories.length}
                    </button>
                  </td>
                  <td className="study-count">{countStories(unknownVersionStories).unconfirmedLabels}</td>
                  <td className="muted">—</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        </>}
        <Hint>
          Editing the question or changing assumptions after collection creates a new version; earlier answers remain linked to their original version.
        </Hint>
      </Card>

      <QuestionsPanel key={`questions:${study.version}`} study={study} />
      <RepliesPanel key={`replies:${study.version}`} study={study} />
    </div>
  )
}
