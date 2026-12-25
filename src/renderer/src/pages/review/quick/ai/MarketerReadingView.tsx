import type { QuickAssessment, QuickSuggestion } from '../../../../../../shared/quick-ai'
import { Badge, Button, Disclosure, Hint } from '../../../../ui'
import { goalLine, POINT_ABOUT, readingCurrent, suggestionLabel, suggestionState, suggestionText, VERDICT_VIEW, type SuggestionState } from './marketer-logic'
import type { MarketerReading, PostRead, Suggestions } from './use-marketer'

/** Whether the post serves its goal, in one word and in short, and the goal it was read against with where that goal comes from. */
function Verdict({ assessment }: { assessment: QuickAssessment }) {
  const verdict = VERDICT_VIEW[assessment.verdict]
  return (
    <>
      <div className="quick-verdict">
        <Badge tone={verdict.tone}>
          <span data-testid="quick-marketer-verdict" data-verdict={assessment.verdict}>
            {verdict.label}
          </span>
        </Badge>
        <span data-testid="quick-marketer-summary">{assessment.summary}</span>
      </div>
      <span className="hint" data-testid="quick-marketer-goal">
        {goalLine(assessment)}
      </span>
      {assessment.goalBasis.length > 0 && (
        <Disclosure title="Where the goal comes from" testId="quick-marketer-basis">
          <ul className="quick-basis">
            {assessment.goalBasis.map((line, index) => (
              <li key={`${index}-${line}`}>{line}</li>
            ))}
          </ul>
        </Disclosure>
      )}
    </>
  )
}

/** What works in the post and what to fix. */
function Points({ points }: { points: QuickAssessment['points'] }) {
  if (points.length === 0) return null
  return (
    <ul className="quick-points" data-testid="quick-marketer-points">
      {points.map((point, index) => (
        <li key={`${index}-${point.text}`} data-testid={`quick-marketer-point-${index}`} data-good={point.good}>
          <Badge tone={point.good ? 'good' : 'warn'}>{point.good ? 'Works' : 'Fix'}</Badge>
          <span>
            <strong>{POINT_ABOUT[point.about]}.</strong> {point.text}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** One better caption or headline: used when the owner presses it, and taken back while the post still holds it. */
function Suggestion({ suggestion, index, fit, suggestions, disabled }: { suggestion: QuickSuggestion; index: number; fit: SuggestionState; suggestions: Suggestions; disabled: boolean }) {
  return (
    <div className="quick-suggestion" data-testid={`quick-marketer-suggestion-${index}`} data-kind={suggestion.kind}>
      <span className="field-label">{suggestion.kind === 'caption' ? 'A better caption' : 'A better headline for the card'}</span>
      <p className="quick-suggestion-text" data-testid={`quick-marketer-suggestion-text-${index}`}>
        {suggestionText(suggestion)}
      </p>
      <span className="hint">{suggestion.why}</span>
      {suggestions.undoable(index) ? (
        <div className="ai-undo" role="status" data-testid={`quick-marketer-used-${index}`}>
          <span className="hint">Used. Check it before you save.</span>
          <Button variant="quiet" onClick={() => suggestions.undo(index)} data-testid={`quick-marketer-undo-${index}`}>
            Undo
          </Button>
        </div>
      ) : (
        <div className="quick-ai-actions">
          <Button variant="secondary" onClick={() => suggestions.use(index, suggestion)} disabled={disabled || !fit.usable} data-testid={`quick-marketer-use-${index}`}>
            {suggestionLabel(suggestion)}
          </Button>
          {!fit.usable && (
            <span className="hint" data-testid={`quick-marketer-unusable-${index}`}>
              {fit.reason}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

/** The marketer's reading of the post. When the post changed after it (`now`), it says that it is of an earlier version. */
export function MarketerReadingView({ reading, now, suggestions, disabled }: { reading: MarketerReading; now: PostRead; suggestions: Suggestions; disabled: boolean }) {
  const { assessment, asked } = reading
  return (
    <div className="quick-reading" data-testid="quick-marketer-reading">
      {!readingCurrent(asked, now) && (
        <Hint tone="warn" data-testid="quick-marketer-stale">
          This reading is of an earlier version of the post. Check again to read the post as it is now.
        </Hint>
      )}
      <Verdict assessment={assessment} />
      <Points points={assessment.points} />
      {assessment.suggestions.map((suggestion, index) => (
        <Suggestion key={`${index}-${suggestionText(suggestion)}`} suggestion={suggestion} index={index} fit={suggestionState(suggestion, asked, now)} suggestions={suggestions} disabled={disabled} />
      ))}
    </div>
  )
}
