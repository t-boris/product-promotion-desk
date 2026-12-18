import type { AnalysisStory, AssumptionSummary, StudyDetail } from '../../../../shared/research'
import type { Id } from '../../../../shared/types'
import { Badge, Card, Hint, formatTime } from '../../ui'
import { QuestionsPanel } from './QuestionsPanel'
import { RepliesPanel } from './RepliesPanel'

export function QuestionsTab({
  study,
  assumptions,
  filteredStories,
  onDrilldown
}: {
  study: StudyDetail
  assumptions: AssumptionSummary[]
  filteredStories: AnalysisStory[]
  onDrilldown: (label: string, evidenceIds: Id[]) => void
}) {
  const currentAssumptions = assumptions.filter((a) => a.inCurrentQuestion)
  const unknownVersionStories = filteredStories.filter((s) => s.questionVersion === null)

  return (
    <div className="stack" data-testid="research-panel-questions">
      <Hint tone="warn" data-testid="research-publishing-disabled">
        Research publishing is disabled. You can prepare and locally review drafts, or verify and attach an existing thread to collect replies.
      </Hint>

      <Card title="Question versions and tested assumptions">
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
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {study.history.map((entry) => {
                const versionAssumptions = assumptions.filter((a) => a.questionVersions.includes(entry.version))
                const versionStories = filteredStories.filter((s) => s.questionVersion === entry.version)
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
                          onClick={() => onDrilldown(`Question v${entry.version}`, ids)}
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
                      onClick={() => onDrilldown('Version unknown', unknownVersionStories.map((s) => s.evidence.id))}
                      data-testid="research-version-answers-unknown"
                    >
                      {unknownVersionStories.length}
                    </button>
                  </td>
                  <td className="muted">—</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Hint>
          Editing the question or changing assumptions after collection creates a new version; earlier answers remain linked to their original version.
        </Hint>
      </Card>

      <QuestionsPanel key={`questions:${study.version}`} study={study} />
      <RepliesPanel key={`replies:${study.version}`} study={study} />
    </div>
  )
}
