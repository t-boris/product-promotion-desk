import { useState } from 'react'
import type { FeedAnalysisView, FeedPeriod, FeedQuestion, FeedTheme, Id } from '../../../../shared/types'
import { AiProgressPanel } from '../../AiProgress'
import { call, useAction, useQuery } from '../../hooks'
import { Button, ErrorNote, Hint, SegmentedControl, formatTime } from '../../ui'
import { PERIOD_OPTIONS, barPercent, basisLine, introWords, themeBadges, themeNumbers } from './analysis-card'
import { TagsPanel } from './TagsPanel'

/** What the stream is narrowed to: the posts of a theme, or the one post of a question. */
export interface FeedFocus {
  label: string
  ids: ReadonlySet<Id>
}

const themeFocus = (theme: FeedTheme): FeedFocus => ({ label: theme.name, ids: new Set(theme.postIds) })

/** How many themes are listed before "Show all": the card sits above the stream and must not push it off the screen. */
const THEMES_SHOWN = 4

function Theme({ theme, rank, widest, compared, onShow }: { theme: FeedTheme; rank: number; widest: number; compared: boolean; onShow: (theme: FeedTheme) => void }) {
  const badges = themeBadges(theme)
  return (
    <li className="feed-theme" data-testid="feed-theme" data-theme-id={theme.id}>
      <details>
        <summary className="feed-theme-head">
          <span className="feed-theme-rank" aria-hidden="true">
            {rank}
          </span>
          <span className="feed-theme-main">
            <span className="feed-theme-line">
              <span className="feed-theme-name">{theme.name}</span>
              {badges.map((badge) => (
                <span key={badge.label} className={`badge badge-${badge.tone}`} data-testid="feed-theme-badge">
                  {badge.label}
                </span>
              ))}
              <span className="feed-theme-numbers" data-testid="feed-theme-numbers">
                {themeNumbers(theme, compared)}
              </span>
            </span>
            <span className="feed-theme-bar" aria-hidden="true">
              <span style={{ width: `${barPercent(theme.posts, widest)}%` }} />
            </span>
          </span>
        </summary>
        <div className="feed-theme-body">
          {theme.summary !== '' && <p className="feed-theme-summary">{theme.summary}</p>}
          {theme.idea !== '' && (
            <p className="feed-theme-idea muted small" data-testid="feed-theme-idea">
              Idea for your post: {theme.idea}
            </p>
          )}
          <Button variant="secondary" onClick={() => onShow(theme)} disabled={theme.postIds.length === 0} data-testid="feed-theme-show">
            Show these posts ({theme.postIds.length})
          </Button>
        </div>
      </details>
    </li>
  )
}

/** The questions of the posts that nobody answered, folded; each opens its post in the stream. */
function UnansweredQuestions({ questions, onFocus }: { questions: readonly FeedQuestion[]; onFocus: (focus: FeedFocus) => void }) {
  if (questions.length === 0) return null
  return (
    <details className="feed-questions" data-testid="feed-questions">
      <summary>Questions nobody answered ({questions.length})</summary>
      <ul>
        {questions.map((q) => (
          <li key={q.postId} data-testid="feed-question">
            <span>{q.question}</span>
            <span className="muted small">
              {' '}
              {q.channel} · {q.title}
            </span>{' '}
            <Button variant="secondary" onClick={() => onFocus({ label: q.question, ids: new Set([q.postId]) })} data-testid="feed-question-show">
              Show the post
            </Button>
          </li>
        ))}
      </ul>
    </details>
  )
}

/** What an analysis says: when it was made and from what, the AI's summary, the themes with their numbers, the questions nobody answered. */
export function AnalysisBody({
  view,
  stale,
  all,
  setAll,
  onFocus
}: {
  view: FeedAnalysisView
  /** Posts came since it was made (and no new analysis is on its way). */
  stale: boolean
  all: boolean
  setAll: (all: boolean) => void
  onFocus: (focus: FeedFocus | null) => void
}) {
  const themes = all ? view.themes : view.themes.slice(0, THEMES_SHOWN)
  const widest = Math.max(0, ...view.themes.map((t) => t.posts))
  return (
    <>
      <p className="muted small" data-testid="feed-analysis-basis">
        Made {formatTime(view.at)} · {basisLine(view)}
      </p>
      {stale && (
        <Hint tone="warn" data-testid="feed-analysis-stale">
          Posts were noted or read since this was made. Press Analyze again to include them.
        </Hint>
      )}
      {view.summary !== '' && (
        <p className="feed-analysis-summary" data-testid="feed-analysis-summary">
          {view.summary}
        </p>
      )}
      <ol className="feed-themes" data-testid="feed-themes">
        {themes.map((theme, index) => (
          <Theme key={theme.id} theme={theme} rank={index + 1} widest={widest} compared={view.compared} onShow={(t) => onFocus(themeFocus(t))} />
        ))}
      </ol>
      {view.themes.length > THEMES_SHOWN && (
        <Button variant="secondary" onClick={() => setAll(!all)} data-testid="feed-themes-more">
          {all ? 'Show fewer themes' : `Show all ${view.themes.length} themes`}
        </Button>
      )}
      <UnansweredQuestions questions={view.questions} onFocus={onFocus} />
      <p className="muted small">The AI names the themes and puts the posts in them. Posts, comments and scores are counted by the application from what the sites show; Instagram and Threads show none.</p>
    </>
  )
}

type AnalysisTab = 'themes' | 'tags'

const TAB_OPTIONS: { value: AnalysisTab; label: string }[] = [
  { value: 'themes', label: 'Themes' },
  { value: 'tags', label: 'Tags' }
]

/** How many themes the compact card of the right rail lists: the full analysis has the rest. */
const RAIL_THEMES = 3

/** The compact body of the right rail: the AI's summary, the top themes as one press each (a press narrows the stream to its posts), and when it was made. */
export function RailBody({ view, stale, onFocus }: { view: FeedAnalysisView; stale: boolean; onFocus: (focus: FeedFocus | null) => void }) {
  const widest = Math.max(0, ...view.themes.map((t) => t.posts))
  return (
    <>
      {view.summary !== '' && (
        <p className="feed-analysis-summary" data-testid="feed-analysis-summary">
          {view.summary}
        </p>
      )}
      <ol className="feed-rail-themes" data-testid="feed-rail-themes">
        {view.themes.slice(0, RAIL_THEMES).map((theme, index) => (
          <li key={theme.id}>
            <button
              type="button"
              className="feed-rail-theme"
              onClick={() => onFocus(themeFocus(theme))}
              disabled={theme.postIds.length === 0}
              title="Show these posts"
              data-testid="feed-rail-theme"
              data-theme-id={theme.id}
            >
              <span className="feed-theme-rank" aria-hidden="true">
                {index + 1}
              </span>
              <span className="feed-rail-theme-main">
                <span className="feed-rail-theme-line">
                  <span className="feed-theme-name">{theme.name}</span>
                  <span className="muted small">{theme.posts}</span>
                </span>
                <span className="feed-theme-bar" aria-hidden="true">
                  <span style={{ width: `${barPercent(theme.posts, widest)}%` }} />
                </span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      <p className="muted small" data-testid="feed-analysis-basis">
        Made {formatTime(view.at)}
        {stale ? ' · newer posts not included' : ''}
      </p>
    </>
  )
}

/** The analysis of a period as it is kept, and the press that makes it again. */
function useFeedAnalysis(productId: Id, channelId: Id | null, days: FeedPeriod) {
  const analysis = useQuery('feed.analysis', { productId, channelId, days }, ['opportunities'])
  const [analyze, running] = useAction(async () => {
    const made = await call('feed.analyze', { productId, channelId, days })
    analysis.reload()
    return made
  })
  return { view: analysis.data ?? null, busy: running.busy, error: running.error, analyze: (): void => void analyze() }
}

type FeedAnalysis = ReturnType<typeof useFeedAnalysis>

function AnalysisHeading({ channelId }: { channelId: Id | null }) {
  return (
    <div className="feed-analysis-heading">
      <span className="feed-analysis-eyebrow" data-testid="feed-analysis-eyebrow">
        Analysis of the feed
      </span>
      <h3 className="feed-analysis-title">{channelId === null ? 'What is going on in your channels' : 'What is going on in this channel'}</h3>
    </div>
  )
}

function PeriodPicker({ days, onDays }: { days: FeedPeriod; onDays: (days: FeedPeriod) => void }) {
  return (
    <SegmentedControl
      label="Period"
      name="feed-analysis-period"
      testIdPrefix="feed-analysis-period"
      options={PERIOD_OPTIONS.map((p) => ({ value: String(p.value), label: p.label }))}
      value={String(days)}
      onChange={(value) => onDays(Number(value) as FeedPeriod)}
    />
  )
}

function AnalyzeButton({ analysis }: { analysis: FeedAnalysis }) {
  const { view, busy, analyze } = analysis
  const label = view === null ? 'Analyze the feed' : 'Analyze again'
  return (
    <Button variant={view === null ? 'primary' : 'secondary'} onClick={analyze} disabled={busy} data-testid="feed-analysis-run">
      {busy ? 'Analyzing…' : label}
    </Button>
  )
}

/** What stands over the analysis: the AI at work, why it failed, or what an analysis would say while there is none. */
function AnalysisProgress({ analysis, productId, days }: { analysis: FeedAnalysis; productId: Id; days: FeedPeriod }) {
  const { view, busy, error } = analysis
  return (
    <>
      {busy && <AiProgressPanel subject={productId} />}
      <ErrorNote error={error} />
      {view === null && !busy && (
        <p className="muted small" data-testid="feed-analysis-empty">
          {introWords(days)}
        </p>
      )}
    </>
  )
}

interface FeedAnalysisCardProps {
  productId: Id
  channelId: Id | null
  onFocus: (focus: FeedFocus | null) => void
  /** The tags the stream is narrowed to, and what pressing a tag here does. */
  pickedTags: readonly string[]
  onTag: (name: string) => void
  /** The card of the Feed's right rail: the summary and the top themes, with "Open full analysis" (`onOpenFull`) in place of the tabs, the other themes and the questions. */
  compact?: boolean
  onOpenFull?: () => void
}

/**
 * "What is going on in your channels": the AI's reading of the posts the Feed holds for a period: the themes they raise, with how many posts, comments and score
 * each has (counted by the application, not by the AI), what grows, and the questions nobody answered. Opening a theme narrows the stream below to its posts.
 * The other tab, Tags, lists the short tags the AI gave the posts, counted the same way, each a way to narrow the stream to its posts.
 * Nothing here posts or sends anything, and the AI uses no browser for it.
 */
export function FeedAnalysisCard({ compact = false, ...props }: FeedAnalysisCardProps) {
  return compact ? <RailAnalysis {...props} /> : <FullAnalysis {...props} />
}

function RailAnalysis({ productId, channelId, onFocus, onOpenFull }: Pick<FeedAnalysisCardProps, 'productId' | 'channelId' | 'onFocus' | 'onOpenFull'>) {
  const [days, setDays] = useState<FeedPeriod>(7)
  const analysis = useFeedAnalysis(productId, channelId, days)
  const { view, busy } = analysis
  const pickDays = (next: FeedPeriod): void => {
    setDays(next)
    onFocus(null)
  }
  return (
    <section className="feed-analysis compact" data-testid="feed-analysis-rail" aria-label="What is going on in your channels">
      <header className="feed-analysis-head">
        <AnalysisHeading channelId={channelId} />
      </header>
      <div className="feed-rail-tools">
        <PeriodPicker days={days} onDays={pickDays} />
        <AnalyzeButton analysis={analysis} />
      </div>
      <AnalysisProgress analysis={analysis} productId={productId} days={days} />
      {view !== null && <RailBody view={view} stale={view.stale && !busy} onFocus={onFocus} />}
      <Button variant="secondary" onClick={onOpenFull} data-testid="feed-analysis-open-full">
        Open full analysis
      </Button>
    </section>
  )
}

function FullAnalysis({ productId, channelId, onFocus, pickedTags, onTag }: Omit<FeedAnalysisCardProps, 'compact' | 'onOpenFull'>) {
  const [days, setDays] = useState<FeedPeriod>(7)
  const [all, setAll] = useState(false)
  const [tab, setTab] = useState<AnalysisTab>('themes')
  const analysis = useFeedAnalysis(productId, channelId, days)
  const { view, busy } = analysis
  const pickTab = (next: AnalysisTab): void => {
    setTab(next)
    setAll(false)
  }
  const pickDays = (next: FeedPeriod): void => {
    setDays(next)
    setAll(false)
    onFocus(null)
  }
  return (
    <section className="feed-analysis" data-testid="feed-analysis" aria-label="What is going on in your channels">
      <header className="feed-analysis-head">
        <AnalysisHeading channelId={channelId} />
        <SegmentedControl<AnalysisTab> label="What to show" name="feed-analysis-tab" testIdPrefix="feed-analysis-tab-" options={TAB_OPTIONS} value={tab} onChange={pickTab} />
        <PeriodPicker days={days} onDays={pickDays} />
        {tab === 'themes' && <AnalyzeButton analysis={analysis} />}
      </header>

      {tab === 'themes' && (
        <>
          <AnalysisProgress analysis={analysis} productId={productId} days={days} />
          {view !== null && <AnalysisBody view={view} stale={view.stale && !busy} all={all} setAll={setAll} onFocus={onFocus} />}
        </>
      )}

      {tab === 'tags' && <TagsPanel productId={productId} channelId={channelId} days={days} all={all} setAll={setAll} picked={pickedTags} onTag={onTag} />}
    </section>
  )
}
