import { useId, type ComponentProps } from 'react'
import { QUICK_SEARCH_WISH_MAX, type QuickTrendsResult } from '../../../../../../shared/quick-ai'
import { platformLabel } from '../../../../../../shared/post-format'
import { AiProgressPanel } from '../../../../AiProgress'
import { useAssistBlock } from '../../../../assist/useAssistBlock'
import { Button, ErrorNote, Hint } from '../../../../ui'
import { isStopped, onEnter, StatusLine, StopNote, stopNoteId } from './help-parts'
import { progressSubject, trendsBlockedReason, trendsView } from './trends-logic'
import { TrendsTopics } from './TrendsTopics'
import type { QuickTrendsProps } from './types'
import { useTrendsSearch } from './use-trends-search'
import '../../../../assist/assist.css'
import './quick-ai.css'

/** What to look for, and the button that searches. `noteId` is the note that says why the button is off. */
function TrendsWish({ search, off, noteId }: { search: ReturnType<typeof useTrendsSearch>; off: boolean; noteId: string | undefined }) {
  const { wish, setWish, busy, result, run } = search
  const label = result ? 'Search again' : 'Search trends'
  return (
    <div className="ai-wish">
      <input
        className="input"
        value={wish}
        onChange={(e) => setWish(e.target.value)}
        onKeyDown={onEnter(() => {
          if (!off) void run()
        })}
        disabled={busy}
        maxLength={QUICK_SEARCH_WISH_MAX}
        placeholder="What to look for? Optional: the channel's own topics are used"
        aria-label="What to look for"
        data-testid="quick-trends-wish"
      />
      <Button variant="secondary" icon="sparkles" className="quick-ai-btn" onClick={() => void run()} disabled={off} aria-describedby={noteId} data-testid="quick-trends-search">
        {busy ? 'Searching…' : label}
      </Button>
    </div>
  )
}

/** What the owner is shown of the answer: the topics, or in words that the search was stopped, failed, or needs the owner. */
function TrendsAnswer({ result, ...topics }: { result: QuickTrendsResult } & Omit<ComponentProps<typeof TrendsTopics>, 'view'>) {
  const view = trendsView(result)
  if (view.kind === 'topics') return <TrendsTopics view={view} {...topics} />
  return (
    <Hint tone={view.tone === 'warn' ? 'warn' : undefined} data-testid="quick-trends-message" data-state={view.state}>
      {view.text}
    </Hint>
  )
}

function AngleInUse({ angle, onClear }: { angle: string; onClear: () => void }) {
  return (
    <div className="ai-undo" role="status" data-testid="quick-trends-in-use">
      <span className="hint">Angle in use: {angle}</span>
      <Button variant="quiet" onClick={onClear} data-testid="quick-trends-angle-clear">
        Clear
      </Button>
    </div>
  )
}

/**
 * What is talked about now (REQ-004, DEC-042): the owner asks, and the AI looks at the platform's own search in the AI browser of the channel's account,
 * which the owner watches (the progress with its Stop is shown while it works). It only reads: it posts nothing, signs in nowhere and presses nothing
 * that publishes. The topics and the angle it proposes are shown first; they steer the caption and the picture only when the owner presses "Use this
 * angle", and the owner may edit the angle before. When the browser is not available or the search fails, the owner is told in words and goes on without it.
 */
export function QuickTrends({ productId, channelId, platform, angle, disabled, onAngle }: QuickTrendsProps) {
  const id = useId()
  const { blocked } = useAssistBlock({ productId, needsPassport: true, engineReady: false })
  const search = useTrendsSearch({ productId, channelId })
  const { root, busy, error, skipped, result } = search
  const stop = { blocked, reason: trendsBlockedReason(channelId, platform) }
  const choice = { draft: search.draft, onDraft: search.setDraft, inUse: angle, onUse: onAngle, disabled }
  return (
    <section className="quick-ai-panel" ref={root} aria-labelledby={`${id}-title`} data-testid="quick-trends">
      <div className="quick-ai-panel-head">
        <span className="field-label" id={`${id}-title`}>
          What is talked about now
        </span>
      </div>
      <span className="hint">The AI looks at {platform ? `${platformLabel(platform)}'s` : "the platform's"} own search in this channel's browser, and only reads: it posts nothing and presses nothing. You see it work and can stop it.</span>
      <TrendsWish search={search} off={isStopped(stop) || busy || disabled} noteId={stopNoteId(id, stop)} />
      <StopNote id={id} stop={stop} testId="quick-trends" />
      {/* The owner sees the search while it runs, with the time and a Stop. */}
      {busy && <AiProgressPanel subject={progressSubject(channelId)} />}
      <ErrorNote error={error} />
      {skipped && <StatusLine testId="quick-trends-skipped">{skipped}</StatusLine>}
      {result && <TrendsAnswer result={result} id={id} platform={platform} choice={choice} onHide={search.hide} />}
      {angle.trim() !== '' && <AngleInUse angle={angle} onClear={() => onAngle('')} />}
    </section>
  )
}
