import type { MixKindCard } from '../../../../shared/types'
import { rhythmWords } from '../../../../shared/mix-plan'
import { shortTime } from '../posts/short-time'
import { Hint } from '../../ui'
import { DAYS_PROBLEM, KIND_WORDS, daysProblem, kindStatus, statusLine, type MixRow } from './mix-card'

interface MixKindFacts {
  /** What the core says about the kind; it is about the saved mix. */
  kind: MixKindCard
  /** The kind as the form has it now. */
  row: MixRow
  /** The row is not what is saved. */
  changed: boolean
  now: number
  /** The mix cannot run on this channel; the top of the card says why. */
  blocked: boolean
}

/** What a kind says under its row: a number that cannot be used, the weekly review in force, the last and the next draft, what holds it up. */
function MixKindStatus({ kind, row, changed, now, blocked, problemId }: MixKindFacts & { problemId: string }) {
  const status = kindStatus(kind, { now, changed, blocked })
  const line = statusLine(status)
  return (
    <>
      {daysProblem(row) && (
        <Hint className="bad" id={problemId} data-testid={`mix-days-problem-${row.kind}`}>
          {DAYS_PROBLEM}
        </Hint>
      )}
      {kind.review && !changed && (
        <Hint tone="strong" data-testid={`mix-review-${row.kind}`}>
          The change you accepted in the weekly review is in force until {shortTime(kind.review.until)}: {rhythmWords(kind.review)}. Your own setting is kept here and comes back after; change it and yours applies at once.
        </Hint>
      )}
      {line && (
        <span className="hint" data-testid={`mix-status-line-${row.kind}`}>
          {line}
        </span>
      )}
      {status.problem && (
        <Hint tone="warn" data-testid={`mix-problem-${row.kind}`}>
          {status.problem}
        </Hint>
      )}
    </>
  )
}

/** One kind of own post in the content mix: on or off, how many days between drafts, and what it says about itself. */
export function MixKindRow({ kind, row, changed, now, blocked, busy, daysId, onChange }: MixKindFacts & { busy: boolean; daysId: string; onChange: (patch: Partial<Pick<MixRow, 'enabled' | 'days'>>) => void }) {
  const words = KIND_WORDS[row.kind]
  const problem = daysProblem(row)
  return (
    <div className="mix-row" data-testid={`mix-kind-${row.kind}`}>
      <label className="mix-kind">
        <input type="checkbox" checked={row.enabled} onChange={(e) => onChange({ enabled: e.target.checked })} disabled={busy} data-testid={`mix-enabled-${row.kind}`} />
        <span className="mix-main">
          <strong className="mix-title">{words.label}</strong>
          <span className="hint">{words.about}</span>
        </span>
      </label>
      <div className="mix-days">
        <span className="muted" aria-hidden="true">
          every
        </span>
        <input
          id={daysId}
          className="input mix-days-input"
          inputMode="numeric"
          value={row.days}
          onChange={(e) => onChange({ days: e.target.value })}
          disabled={busy}
          aria-label={`Days between drafts: ${words.label}`}
          aria-invalid={problem !== null}
          aria-describedby={problem ? `${daysId}-problem` : undefined}
          data-testid={`mix-days-${row.kind}`}
        />
        <span className="muted" aria-hidden="true">
          days
        </span>
      </div>
      <div className="mix-status" data-testid={`mix-status-${row.kind}`}>
        <MixKindStatus kind={kind} row={row} changed={changed} now={now} blocked={blocked} problemId={`${daysId}-problem`} />
      </div>
    </div>
  )
}
