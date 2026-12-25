import { Fragment } from 'react'
import type { AnalysisStory, ResearchCount, ResearchTheme, StudyDetail } from '../../../../shared/research'
import { Badge, Button, Disclosure } from '../../ui'
import type { OnDrilldown } from './drilldown'
import { RegionLabel, themeForCounts } from './labels'
import { References } from './Records'

/** Opens the stories of one count of the theme. */
type OpenCount = (label: string, count: ResearchCount) => void

function ThemeHead({ theme, onOpen }: { theme: ResearchTheme; onOpen: OpenCount }) {
  const { stories } = theme.sample
  return (
    <div className="row source-top">
      <strong translate="no">{theme.title}</strong>
      <Badge>{stories.evidenceIds.length} <span>stories</span></Badge>
      <span className="source-actions">
        <Button
          variant="quiet"
          disabled={stories.evidenceIds.length === 0}
          onClick={() => onOpen('All theme sources', stories)}
          data-testid="research-theme-drilldown"
        >
          <span>Open stories</span> ({stories.evidenceIds.length})
        </Button>
      </span>
    </div>
  )
}

function CountLink({ label, count, onOpen, testId }: { label: string; count: ResearchCount; onOpen: OpenCount; testId?: string }) {
  return (
    <button type="button" className="link-btn" disabled={!count.evidenceIds.length} onClick={() => onOpen(label, count)} data-testid={testId}>
      <span>{label}</span>: {count.evidenceIds.length}
    </button>
  )
}

function ThemeCounts({ theme, counterLabel, onOpen }: { theme: ResearchTheme; counterLabel: string; onOpen: OpenCount }) {
  return (
    <div className="row muted small research-theme-counts">
      {themeForCounts(theme).map(({ label, count, key }) => (
        <Fragment key={key}>
          <CountLink label={label} count={count} onOpen={onOpen} testId={`research-theme-${key}`} />
          <span>·</span>
        </Fragment>
      ))}
      <CountLink label={counterLabel} count={theme.counter} onOpen={onOpen} />
      <span>·</span>
      <CountLink label="Unclear stories" count={theme.unclear} onOpen={onOpen} />
    </div>
  )
}

/** Which label decides when a story carries several: it is counted once. */
function CountPrecedence({ theme }: { theme: ResearchTheme }) {
  const split = themeForCounts(theme).length > 1
  return (
    <div className="muted small" data-testid="research-theme-precedence">
      {split
        ? 'Each story is counted once: a purchase or a payment comes first, then a stated willingness to pay, then an alternative or a search without a deal. A purchase is stronger evidence of demand than a willingness to pay.'
        : 'Each story is counted once: a purchase, a payment or willingness to pay comes first, then an alternative or a search without a deal.'}
    </div>
  )
}

function ThemeSampleLine({ theme }: { theme: ResearchTheme }) {
  const { sample } = theme
  const maxPerThread = Math.max(0, ...sample.threads.map((thread) => thread.evidenceIds.length))
  return (
    <div className="muted small">
      <span>Sample bounds</span>: {sample.threads.length} <span>source threads</span> · {sample.messages.length} <span>Unique messages</span> · {maxPerThread} <span>stories from the same thread at most</span>
      {' · '}
      {sample.found.evidenceIds.length} <span>found discussions</span>, {sample.replies.evidenceIds.length} <span>linked-thread replies</span>, {sample.manual.evidenceIds.length} <span>manually added links</span>
    </div>
  )
}

function ThemeRegionsLine({ theme, geography }: { theme: ResearchTheme; geography: string }) {
  const { regions, unknownPrice, unknownDate } = theme.sample
  return (
    <div className="muted small">
      <span>Regions</span>:{' '}
      {regions.length > 0
        ? regions.map((r, index) => <span key={r.region}>{index > 0 && ', '}<RegionLabel region={r.region} geography={geography} /> ({r.count.evidenceIds.length})</span>)
        : 'None'}
      {unknownPrice.evidenceIds.length > 0 && (
        <> · <span>Price unknown</span>: {unknownPrice.evidenceIds.length}</>
      )}
      {unknownDate.evidenceIds.length > 0 && (
        <> · <span>Date unknown</span>: {unknownDate.evidenceIds.length}</>
      )}
    </div>
  )
}

function CountStories({ label, count, stories }: { label: string; count: ResearchCount; stories: AnalysisStory[] }) {
  if (count.evidenceIds.length === 0) return null
  return (
    <Disclosure title={label} aside={String(count.evidenceIds.length)}>
      <References ids={count.evidenceIds} stories={stories} />
    </Disclosure>
  )
}

/** One theme or assumption of a conclusion: its counts, the sample they come from and the stories behind them. */
export function ThemeCard({
  study,
  theme,
  stories,
  onDrilldown
}: {
  study: StudyDetail
  theme: ResearchTheme
  stories: AnalysisStory[]
  onDrilldown: OnDrilldown
}) {
  const counterLabel = theme.kind === 'assumption' ? 'Contradicting stories' : 'Alternatives and unconfirmed searches'
  const openCount: OpenCount = (label, count) => onDrilldown(label, count.evidenceIds, { detail: theme.title, detailLiteral: true })

  return (
    <div className="research-theme stack" data-testid="research-theme-card">
      <ThemeHead theme={theme} onOpen={openCount} />
      <ThemeCounts theme={theme} counterLabel={counterLabel} onOpen={openCount} />
      {theme.kind === 'topic' && <CountPrecedence theme={theme} />}
      <ThemeSampleLine theme={theme} />
      <ThemeRegionsLine theme={theme} geography={study.geography} />
      {themeForCounts(theme).map(({ label, count, key }) => <CountStories key={key} label={label} count={count} stories={stories} />)}
      <CountStories label={counterLabel} count={theme.counter} stories={stories} />
    </div>
  )
}
