import { useEffect, useRef, useState } from 'react'
import {
  PAYMENT_STATES,
  STANCES,
  STORY_LABELS,
  STORY_SCENARIOS,
  type AnalysisStory,
  type AssumptionSummary,
  type Evidence,
  type EvidenceCorrections,
  type LabelReview,
  type LabelReviewInput,
  type ResearchLinkedThreadStatus,
  type ResearchSample,
  type ResearchTranslation,
  type ResearchRepliesView,
  type ResearchReplyStory,
  type Stance,
  type StoryLabel,
  type StudyDetail
} from '../../../../shared/research'
import {
  countStories,
  drilldownSize,
  effectiveStoryOrigin,
  storyVersions,
  versionScopedStory,
  emptySetReason,
  hasActiveFilters,
  hasClassification,
  matchesNonInclusionFilters,
  storyUnconfirmedLabelCount,
  stanceAwaitingAi,
  storyLabelsPending,
  type ResearchDrilldown,
  type ResearchFilters
} from '../../../../shared/research-filters'
import type { Id } from '../../../../shared/types'
import { useLanguage, useT } from '../../i18n'
import { AiProgressPanel } from '../../AiProgress'
import { call, useAction } from '../../hooks'
import { usePaging } from '../../list-paging'
import { SELECTION_KEYS, selectionAfterKey, type SelectionKey } from '../../list-selection'
import { useListSelection } from '../../use-list-selection'
import { Badge, Button, Card, Disclosure, EmptyState, ErrorNote, Hint, formatTime } from '../../ui'
import { selectionAfterDismiss } from '../inbox/inbox-groups'
import { ShowMore } from '../ShowMore'
import {
  LABEL_NAMES,
  ORIGIN_LABELS,
  PAYMENT_LABELS,
  PAYMENT_TONE,
  REVIEW_LABELS,
  SCENARIO_LABELS,
  STANCE_LABELS,
  publicationDate,
  EvidenceSummary,
  ResearchAddressLink,
  evidenceDisplayText,
  studyStoppedReason
} from './labels'
import { ClarificationEditor, clarificationEditorKey } from './RepliesPanel'
import { SearchPanel } from './SearchPanel'
import { CorrectionForm } from './Sources'
import { DrilldownLabel } from './SharedFilterBar'

const ANSWERS_LIST = 'research-answers-list'

/** True while the key goes to a field the owner is typing in: the arrow keys then belong to the caret. */
function isEditable(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  return element !== null && (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName))
}

const VALUE_NAMES: Record<string, string> = {
  ...PAYMENT_LABELS,
  ...SCENARIO_LABELS,
  ...STANCE_LABELS
}

export function AnswersTab({
  study,
  allStories,
  visibleStories,
  assumptions,
  repliesView,
  sample,
  filters,
  drilldown,
  privacyRedacted,
  searchOpen,
  onToggleSearch,
  onClearFilters,
  onClearDrilldown,
  onContinueToConclusions,
  onReload
}: {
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
}) {
  const ref = { productId: study.productId, studyId: study.id }
  const questionVersion = drilldown?.questionVersion ?? filters.questionVersion

  const [setIncluded, including] = useAction(async (item: Evidence, included: boolean) => {
    await call('research.evidence.setIncluded', { ...ref, evidenceId: item.id, included })
    onReload()
  })

  const [correctMeta, correctingMeta] = useAction(async (item: Evidence, changes: EvidenceCorrections) => {
    await call('research.evidence.correct', { ...ref, evidenceId: item.id, changes })
    onReload()
    return true
  })

  const [reviewLabel, reviewing] = useAction(async (evidenceId: Id, input: LabelReviewInput) => {
    await call('research.analysis.review', { ...ref, evidenceId, input })
    onReload()
    return true
  })

  const busy = including.busy || correctingMeta.busy || reviewing.busy

  // Map evidenceId -> reply story + parent linked thread for message counts, context & clarification drafts
  const replyLookup = new Map<Id, { thread: ResearchLinkedThreadStatus; story: ResearchReplyStory }>()
  let totalOwnMessages = 0
  for (const thread of repliesView?.threads ?? []) {
    totalOwnMessages += thread.ownMessages
    for (const rStory of thread.stories) {
      replyLookup.set(rStory.evidenceId, { thread, story: rStory })
    }
  }

  // When default 'included' filter is active (and not in drilldown), keep excluded/unverifiable stories
  // accessible in a clearly separated muted section below so Restore is always 1 click away.
  const hiddenExcluded =
    !drilldown && filters.inclusion === 'included'
      ? allStories.filter((story) => !story.evidence.counts && matchesNonInclusionFilters(story, filters)).map((story) => versionScopedStory(story, filters.questionVersion))
      : []

  const repliesGroup = visibleStories.filter((story) => effectiveStoryOrigin(story) === 'reply')
  const foundGroup = visibleStories.filter(
    (story) => effectiveStoryOrigin(story) === 'web_search' || effectiveStoryOrigin(story) === 'community'
  )
  const manualGroup = visibleStories.filter((story) => effectiveStoryOrigin(story) === 'owner_link')

  // Each group is a list of its own and is shown a page at a time; new filters or another exact selection start again from the top.
  const pageKey = JSON.stringify([filters, drilldown?.label ?? '', drilldown?.snapshotId ?? '', drilldown?.evidenceIds.length ?? 0])
  const pagedReplies = usePaging(repliesGroup, pageKey)
  const pagedFound = usePaging(foundGroup, pageKey)
  const pagedManual = usePaging(manualGroup, pageKey)
  const pagedExcluded = usePaging(hiddenExcluded, pageKey)
  const pagedSaved = usePaging(visibleStories, pageKey)

  // The story beside the list is a committed choice: it stays while its row is listed, and when the row leaves (excluded under a
  // filter) the row that took its place is chosen, never the first row of a list that re-sorted under an open editor.
  const listed = [...pagedReplies.visible, ...pagedFound.visible, ...pagedManual.visible, ...pagedExcluded.visible]
  const order = listed.map((story) => story.evidence.id)
  const [selectedId, setChosen] = useListSelection(order, selectionAfterDismiss)
  const selected = listed.find((story) => story.evidence.id === selectedId) ?? null

  // Up, Down, Home and End walk the stories while the focus is in the list; the focus follows the chosen row so the next key continues.
  const latest = useRef({ order, selectedId })
  latest.current = { order, selectedId }
  const focusRow = useRef<Id | null>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!SELECTION_KEYS.includes(event.key) || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || isEditable(event.target)) return
      if (!(event.target as HTMLElement | null)?.closest?.(`[data-testid="${ANSWERS_LIST}"]`)) return
      const next = selectionAfterKey(latest.current.order, latest.current.selectedId, event.key as SelectionKey)
      if (next === null) return
      event.preventDefault()
      focusRow.current = next
      setChosen(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setChosen])
  useEffect(() => {
    if (focusRow.current === null || focusRow.current !== selectedId) return
    focusRow.current = null
    const rows = document.querySelectorAll<HTMLElement>(`[data-testid="${ANSWERS_LIST}"] [data-testid="research-answer-row"]`)
    for (const row of rows) if (row.dataset.evidenceId === selectedId) row.querySelector<HTMLElement>('[data-testid="research-answer-select"]')?.focus()
  }, [selectedId])

  const replyIds = new Set(repliesGroup.map((story) => story.evidence.id))
  const replyMessageCount = sample.messages.filter((unit) => unit.evidenceIds.some((id) => replyIds.has(id))).length
  const countLabels = (stories: AnalysisStory[]) => countStories(stories.map((story) => versionScopedStory(story, questionVersion))).unconfirmedLabels
  const replyLabels = countLabels(repliesGroup)

  const emptyReason = emptySetReason(allStories, visibleStories.filter((s) => s.evidence.counts), filters)

  const renderRow = (story: AnalysisStory) => {
    const { evidence } = story
    const gone = evidence.source === 'unverifiable'
    const isSelected = selected?.evidence.id === evidence.id
    const unconfCount = storyUnconfirmedLabelCount(versionScopedStory(story, questionVersion))
    const msgCount = sample.messages.filter((unit) => unit.evidenceIds.includes(evidence.id)).length
    const origin = effectiveStoryOrigin(story)
    const versions = storyVersions(story)

    return (
      <div
        key={evidence.id}
        className={`research-answer-row${isSelected ? ' selected' : ''}${evidence.counts ? '' : ' source-out'}`}
        data-testid="research-answer-row"
        data-evidence-id={evidence.id}
      >
        <div className="row source-top">
          <Badge tone={origin === 'reply' ? 'info' : 'neutral'}>
            <span>{ORIGIN_LABELS[origin]}</span>
            {versions.length ? ` · ${versions.map((version) => 'v' + version).join(', ')}` : ''}
          </Badge>
          <button
            type="button"
            className="link-btn research-answer-select"
            aria-current={isSelected ? 'true' : undefined}
            onClick={() => setChosen(evidence.id)}
            data-testid="research-answer-select"
          >
            <EvidenceSummary text={evidence.title || evidence.summary} />
          </button>
          <span className="source-actions">
            {evidence.included ? (
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() => void setIncluded(evidence, false)}
                data-testid="research-source-exclude"
              >
                Exclude
              </Button>
            ) : (
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() => void setIncluded(evidence, true)}
                data-testid="research-source-restore"
              >
                Restore
              </Button>
            )}
          </span>
        </div>
        <div className="row muted small research-answer-meta">
          {hasClassification(story, 'payment')
            ? <Badge tone={PAYMENT_TONE[story.payment]}>{PAYMENT_LABELS[story.payment]}</Badge>
            : <Badge tone="warn">Payment label awaiting extraction</Badge>}
          <span>{evidence.region ? <span translate="no">{evidence.region}</span> : 'Region unknown'}</span>
          <span>·</span>
          <span>{evidence.publishedAt ? publicationDate(evidence.publishedAt) : 'Date unknown'}</span>
          {msgCount > 1 && (
            <>
              <span>·</span>
              <span>{msgCount} <span>messages in one story</span></span>
            </>
          )}
          <Badge tone={unconfCount ? 'warn' : 'neutral'}>{unconfCount} <span>unconfirmed labels</span></Badge>
          {storyLabelsPending(story) && <Badge tone="warn">{story.awaitingSourceRefresh ? 'Some replies need a complete source refresh before AI labelling.' : 'Labels awaiting extraction'}</Badge>}
          {gone && <Badge tone="warn">No longer verifiable</Badge>}
          {!evidence.included && <Badge>Excluded by you</Badge>}
          {evidence.corrected.length > 0 && <Badge tone="good">Corrected by you</Badge>}
        </div>
      </div>
    )
  }

  if (drilldown?.snapshotId) {
    return (
      <Card title="Saved conclusion records">
        <Hint>These records show the evidence and labels as they were when this conclusion was saved.</Hint>
        {privacyRedacted && <Hint tone="warn">Personal details have been removed from this saved conclusion. Its historical counts and findings are retained.</Hint>}
        <Button variant="quiet" onClick={onClearDrilldown}>Clear selection</Button>
        {pagedSaved.visible.map((story) => (
          <div className="stack source-row" key={story.evidence.id} data-testid="research-saved-record">
            <strong><EvidenceSummary text={story.evidence.summary} /></strong>
            <ResearchAddressLink url={story.evidence.url} />
            {allStories.find((live) => live.evidence.id === story.evidence.id)?.evidence.source === 'unverifiable' &&
              <Badge tone="warn">No longer verifiable</Badge>}
            <div className="row">
              <Badge>{hasClassification(story, 'scenario') ? SCENARIO_LABELS[story.scenario] : 'Scenario label awaiting extraction'}</Badge>
              <Badge tone={story.reviews.scenario === 'unconfirmed' ? 'warn' : 'good'}>{REVIEW_LABELS[story.reviews.scenario]}</Badge>
              <Badge>{hasClassification(story, 'payment') ? PAYMENT_LABELS[story.payment] : 'Payment label awaiting extraction'}</Badge>
              <Badge tone={story.reviews.payment === 'unconfirmed' ? 'warn' : 'good'}>{REVIEW_LABELS[story.reviews.payment]}</Badge>
            </div>
            <p translate="no">{story.evidence.relevance}</p>
            {story.stances.map((stance) => (
              <div key={`${stance.id}:${stance.questionVersion}`} className="row">
                <span translate="no">{stance.statement}</span>
                <span>v{stance.questionVersion}</span>
                <Badge>{STANCE_LABELS[stance.stance]}</Badge>
                <Badge tone={stance.review === 'unconfirmed' ? 'warn' : 'good'}>{REVIEW_LABELS[stance.review]}</Badge>
              </div>
            ))}
          </div>
        ))}
        <ShowMore hidden={pagedSaved.hidden} total={pagedSaved.total} onMore={pagedSaved.more} testId="research-saved-more" />
      </Card>
    )
  }

  return (
    <div className="stack" data-testid="research-panel-answers">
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

      {drilldown?.units && (
        <Card title={drilldown.units.kind === 'threads' ? 'Selected source threads' : 'Selected buyer messages'}>
          <Hint>These are the exact records behind the count. The story list below provides their context.</Hint>
          <ol className="study-history" data-testid="research-drilldown-units">
            {drilldown.units.records.map((record) => (
              <li key={record.id} data-unit-id={record.id}>
                <ResearchAddressLink url={record.url} showAddress />
                {' · '}{record.evidenceIds.length} <span>linked stories</span>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {searchOpen && (
        <SearchPanel
          key={study.version}
          study={study}
          onContinue={onContinueToConclusions}
        />
      )}

      <ErrorNote error={including.error ?? correctingMeta.error ?? reviewing.error} />

      {visibleStories.length === 0 && hiddenExcluded.length === 0 ? (
        <EmptyState
          title={emptyReason === 'all_excluded_or_deleted' && !drilldown ? 'No included verifiable stories' : hasActiveFilters(filters) || drilldown ? 'No records match these filters' : 'No stories collected yet'}
          art="list"
          action={
            drilldown ? (
              <Button variant="secondary" onClick={onClearDrilldown}>Clear selection</Button>
            ) : hasActiveFilters(filters) ? (
              <Button variant="secondary" onClick={onClearFilters}>Clear filters</Button>
            ) : (
              <Button variant={searchOpen ? "secondary" : "primary"} onClick={() => onToggleSearch(true)}>Find stories</Button>
            )
          }
        >
          {drilldown
            ? 'None of the selected records remain in this study.'
            : emptyReason === 'filtered_out'
              ? 'This is not evidence of zero demand — only that the active filters match no story in the current sample.'
              : emptyReason === 'excluded_only_filter'
                ? 'There are no excluded or unverifiable stories matching the active filters.'
                : emptyReason === 'all_excluded_or_deleted'
                  ? 'All collected stories are excluded or unavailable. This is not evidence of zero demand.'
                  : 'Run a read-only search, link an existing thread, or attach a manual verifiable link to collect buyer stories.'}
        </EmptyState>
      ) : (
        <div className="research-answers-split">
          <div className="stack" data-testid={ANSWERS_LIST}>
            {visibleStories.length === 0 && (
              <Card>
                <Hint tone="warn">
                  {emptyReason === 'all_excluded_or_deleted'
                    ? 'All collected stories are excluded or unavailable. This is not evidence of zero demand.'
                    : 'No included stories match the active filters. This is not evidence of zero demand.'}
                </Hint>
                <Hint>Inspect the excluded or unverifiable stories below.</Hint>
                {hasActiveFilters(filters) && (
                  <Button variant="quiet" onClick={onClearFilters}>Clear filters</Button>
                )}
              </Card>
            )}

            {repliesGroup.length > 0 && (
              <Card
                title="Replies to your question"
                actions={
                  <span className="muted small">
                    {repliesGroup.length} <span>stories</span> · {replyMessageCount} <span>Unique messages</span> · {replyLabels} <span>unconfirmed labels</span>
                  </span>
                }
              >
                <div className="stack">
                  {pagedReplies.visible.map(renderRow)}
                  <ShowMore hidden={pagedReplies.hidden} total={pagedReplies.total} onMore={pagedReplies.more} testId="research-replies-more" />
                  {totalOwnMessages > 0 && (
                    <div className="muted small research-own-note" data-testid="research-own-excluded-note">
                      <Badge>Own message — not evidence</Badge>{' '}
                      {totalOwnMessages} <span>Own messages excluded</span>
                    </div>
                  )}
                </div>
              </Card>
            )}

            {foundGroup.length > 0 && (
              <Card
                title="Found discussions"
                actions={
                  <span className="muted small">
                    {foundGroup.filter((s) => s.evidence.counts).length} <span>included</span> · {countLabels(foundGroup.filter((s) => s.evidence.counts))} <span>unconfirmed labels</span>
                    {foundGroup.some((s) => !s.evidence.counts) && (
                      <> · {foundGroup.filter((s) => !s.evidence.counts).length} <span>excluded or unverifiable</span></>
                    )}
                  </span>
                }
              >
                <div className="stack">
                  {pagedFound.visible.map(renderRow)}
                  <ShowMore hidden={pagedFound.hidden} total={pagedFound.total} onMore={pagedFound.more} testId="research-found-more" />
                </div>
              </Card>
            )}

            {manualGroup.length > 0 && (
              <Card
                title="Manually added links"
                actions={<span className="muted small">{manualGroup.length} <span>stories</span> · {countLabels(manualGroup)} <span>unconfirmed labels</span></span>}
              >
                <div className="stack">
                  {pagedManual.visible.map(renderRow)}
                  <ShowMore hidden={pagedManual.hidden} total={pagedManual.total} onMore={pagedManual.more} testId="research-manual-more" />
                </div>
              </Card>
            )}

            {hiddenExcluded.length > 0 && (
              <Disclosure
                title="Excluded or unverifiable — not counted in totals"
                aside={String(hiddenExcluded.length)}
                defaultOpen
                testId="research-excluded-drawer"
              >
                <div className="stack">
                  {pagedExcluded.visible.map(renderRow)}
                  <ShowMore hidden={pagedExcluded.hidden} total={pagedExcluded.total} onMore={pagedExcluded.more} testId="research-excluded-more" />
                </div>
              </Disclosure>
            )}
          </div>

          <div className="stack" data-testid="research-answer-detail">
            {selected ? (
              <StoryDetailPane
                key={selected.evidence.id}
                study={study}
                story={selected}
                assumptions={assumptions}
                questionVersion={questionVersion}
                replyEntry={replyLookup.get(selected.evidence.id)}
                clarificationSuggestion={repliesView?.clarificationSuggestion ?? ''}
                busy={busy}
                onInclude={(included) => void setIncluded(selected.evidence, included)}
                onCorrectMeta={async (changes) => (await correctMeta(selected.evidence, changes)) === true}
                onReviewLabel={(input) => reviewLabel(selected.evidence.id, input)}
                onReload={onReload}
              />
            ) : (
              <Card>
                <Hint>Select a story on the left to inspect its labels, stances and source link.</Hint>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function StoryTranslation({ study, evidence }: { study: StudyDetail; evidence: Evidence }) {
  const language = useLanguage()
  const [translated, setTranslated] = useState<{ language: string; value: ResearchTranslation } | null>(null)
  const [translate, translating] = useAction(async () => {
    const value = await call('research.evidence.translate', { productId: study.productId, studyId: study.id, evidenceId: evidence.id })
    setTranslated({ language, value })
  })
  const translation = translated?.language === language ? translated.value : null
  const stopped = studyStoppedReason(study)
  return (
    <div className="stack">
      <div className="row">
        <Button variant="quiet" disabled={translating.busy || !!stopped}
          onClick={() => void translate()} data-testid="research-translate-story">Translate</Button>
        {translation && <Button variant="quiet" onClick={() => setTranslated(null)}>Show original</Button>}
      </div>
      {stopped && <Hint>{stopped}</Hint>}
      {translating.busy && <AiProgressPanel subject={study.id} />}
      <ErrorNote error={translating.error} />
      {translation && <Card title="Translated story">
        <p translate="no">{translation.summary}</p>
        <dl className="study-context">
          {Object.entries(translation).filter(([field, value]) => field !== 'summary' && value).map(([field, value]) => (
            <div key={field}><dt>{LABEL_NAMES[field as StoryLabel] ?? 'Why included'}</dt><dd translate="no">{value}</dd></div>
          ))}
        </dl>
      </Card>}
    </div>
  )
}

export function LabelRow({
  title,
  value,
  review,
  options,
  pending = false,
  busy,
  onReview
}: {
  title: string
  value: string
  review: LabelReview
  options?: readonly string[]
  pending?: boolean
  busy: boolean
  onReview: (value?: string | null) => Promise<unknown>
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const unchanged = draft.trim() === value.trim()
  return (
    <div className="research-label">
      <div>
        <span className="muted small">{title}</span>
        <div>
          {pending ? <span className="muted">Labels awaiting extraction</span> : value ? (
            options ? <span>{VALUE_NAMES[value] ?? value}</span> : <span translate="no">{value}</span>
          ) : (
            <span className="muted">Not stated</span>
          )}
        </div>
      </div>
      {/* A placeholder is not an AI label: there is nothing to confirm until the AI has labelled the story. */}
      {!pending && <Badge tone={review === 'unconfirmed' ? 'warn' : 'good'}>{REVIEW_LABELS[review]}</Badge>}
      {editing ? (
        <form
          className="row research-label-edit"
          onSubmit={async (event) => {
            event.preventDefault()
            if (!unchanged && !busy && await onReview(draft)) setEditing(false)
          }}
        >
          {options ? (
            <select aria-label={title} className="input" value={draft} onChange={(e) => setDraft(e.target.value)}>
              {options.map((option) => (
                <option key={option} value={option}>{VALUE_NAMES[option] ?? option}</option>
              ))}
            </select>
          ) : (
            <input aria-label={title} className="input" value={draft} onChange={(e) => setDraft(e.target.value)} />
          )}
          <Button type="submit" disabled={busy || unchanged} data-testid="research-label-save">Save</Button>
          <Button variant="quiet" disabled={busy} onClick={() => setEditing(false)}>Cancel</Button>
          {unchanged && <Hint>No changes to save.</Hint>}
        </form>
      ) : (
        <div className="row">
          {review === 'unconfirmed' && !pending && (
            <Button variant="quiet" disabled={busy} onClick={() => void onReview()}>Confirm</Button>
          )}
          <Button variant="quiet" disabled={busy} onClick={() => { setDraft(value); setEditing(true) }} data-testid="research-label-correct">
            Correct
          </Button>
          {review !== 'unconfirmed' && (
            <Button variant="quiet" disabled={busy} onClick={() => void onReview(null)}>Revert to AI</Button>
          )}
        </div>
      )}
    </div>
  )
}

function StoryDetailPane({
  study,
  story,
  assumptions,
  questionVersion,
  replyEntry,
  clarificationSuggestion,
  busy,
  onInclude,
  onCorrectMeta,
  onReviewLabel,
  onReload
}: {
  study: StudyDetail
  story: AnalysisStory
  assumptions: AssumptionSummary[]
  questionVersion: ResearchFilters['questionVersion']
  replyEntry: { thread: ResearchLinkedThreadStatus; story: ResearchReplyStory } | undefined
  clarificationSuggestion: string
  busy: boolean
  onInclude: (included: boolean) => void
  /** Resolves true when the correction was saved, so the form closes only then. */
  onCorrectMeta: (changes: EvidenceCorrections) => Promise<boolean>
  onReviewLabel: (input: LabelReviewInput) => Promise<unknown>
  onReload: () => void
}) {
  const t = useT()
  // The pane is keyed by the story, so an open correction form belongs to this story and closes when another one is chosen.
  const [editingMeta, setEditingMeta] = useState(false)
  const { evidence } = story
  const gone = evidence.source === 'unverifiable'
  const values: Record<StoryLabel, string> = {
    ...evidence,
    payment: story.payment,
    price: story.price ?? '',
    scenario: story.scenario,
    theme: story.theme
  }

  // Show all existing stances on this story (preserving their original questionVersion),
  // plus any current-question assumption not yet linked to this story at any version.
  const unlinkedCurrentAssumptions = assumptions.filter(
    (a) => (questionVersion === 'all' || questionVersion === study.version) && a.inCurrentQuestion && !story.stances.some((s) => s.id === a.id)
  )

  return (
    <Card
      title={evidenceDisplayText(evidence.title || evidence.summary, t)}
      actions={
        <div className="row">
          <Badge tone={evidence.counts ? 'good' : 'warn'}>
            {evidence.counts ? 'Included' : gone ? 'No longer verifiable' : 'Excluded by you'}
          </Badge>
          {evidence.included ? (
            <Button variant="quiet" disabled={busy} onClick={() => onInclude(false)} data-testid="research-detail-exclude">
              Exclude
            </Button>
          ) : (
            <Button variant="secondary" disabled={busy} onClick={() => onInclude(true)} data-testid="research-detail-restore">
              Restore
            </Button>
          )}
        </div>
      }
    >
      <div className="stack">
        <div className="row muted small">
          <Badge tone="info">{ORIGIN_LABELS[effectiveStoryOrigin(story)]}</Badge>
          {effectiveStoryOrigin(story) !== evidence.origin && <span><span>Originally found through</span> <span>{ORIGIN_LABELS[evidence.origin]}</span></span>}
          {storyVersions(story).length ? (
            <span><span>Question version</span> {storyVersions(story).map((version) => 'v' + version).join(', ')}</span>
          ) : (
            <span>Version unknown</span>
          )}
          <span>·</span>
          <span>{evidence.region ? <span translate="no">{evidence.region}</span> : 'Region unknown'}</span>
          <span>·</span>
          <span>{evidence.publishedAt ? publicationDate(evidence.publishedAt) : 'Date unknown'}</span>
          {evidence.channel && <><span>·</span><span translate="no">{evidence.channel}</span></>}
        </div>

        <div><ResearchAddressLink url={evidence.url} testId="research-source-link" /></div>

        {gone && (
          <Hint tone="warn">
            No longer verifiable. Not used in new conclusions. Earlier conclusions are unchanged.
          </Hint>
        )}

        <p><EvidenceSummary text={evidence.summary} /></p>
        {evidence.relevance && (
          <p className="small">
            <strong>Why included</strong>: <EvidenceSummary text={evidence.relevance} />
          </p>
        )}
        {evidence.quote && (
          <p className="source-quote">
            <span translate="no">“{evidence.quote}”</span>{' '}
            <span className="muted small">key quote, personal data removed</span>
          </p>
        )}
        <p className="muted small">
          Only the summary, these fields, one short quote and the link are stored. Full text, children's names, contacts and exact birth dates are never kept.
        </p>

        {editingMeta ? (
          <CorrectionForm
            item={evidence}
            busy={busy}
            onCancel={() => setEditingMeta(false)}
            onSave={async (changes) => {
              if (await onCorrectMeta(changes)) setEditingMeta(false)
            }}
          />
        ) : (
          <div className="row">
            <Button variant="quiet" disabled={busy} onClick={() => setEditingMeta(true)} data-testid="research-source-correct">
              Correct source metadata
            </Button>
          </div>
        )}

        <StoryTranslation key={evidence.updatedAt} study={study} evidence={evidence} />
        <div className="stack" data-testid="research-story-labels">
          <h4>Story labels</h4>
          {storyLabelsPending(story) && <Hint tone="warn">{story.awaitingSourceRefresh ? 'Some replies need a complete source refresh before AI labelling.' : 'Labels awaiting extraction'}</Hint>}
          {STORY_LABELS.map((label) => (
            <LabelRow
              key={label}
              title={LABEL_NAMES[label]}
              value={values[label]}
              review={story.reviews[label]}
              pending={!story.labelled && story.reviews[label] === 'unconfirmed'}
              options={label === 'payment' ? PAYMENT_STATES : label === 'scenario' ? STORY_SCENARIOS : undefined}
              busy={busy}
              onReview={(value) => onReviewLabel({ label, expectedValue: values[label], value })}
            />
          ))}
        </div>

        <div className="stack" data-testid="research-story-stances">
          <h4>Stance toward assumptions</h4>
          {story.stances.length === 0 && unlinkedCurrentAssumptions.length === 0 ? (
            <Hint>No assumptions in this study yet. Add assumptions in the Assumptions tab.</Hint>
          ) : (
            <>
              {story.stances.map((stance) => { const waiting = stanceAwaitingAi(story, stance); return (
                <div
                  key={`${stance.id}:${stance.questionVersion}`}
                  className="research-stance-row"
                  data-testid="research-stance-row"
                >
                  <div className="research-stance-head">
                    <span translate="no">{stance.statement}</span>
                    <span className="muted small">v{stance.questionVersion}</span>
                    <Badge tone={stance.review === 'unconfirmed' ? 'warn' : 'good'}>
                      {waiting ? 'Labels awaiting extraction' : REVIEW_LABELS[stance.review]}
                    </Badge>
                  </div>
                  <div className="row research-stance-controls">
                    <div className="segmented" role="group" aria-label={stance.statement}>
                      {STANCES.map((choice) => (
                        <button
                          key={choice}
                          type="button"
                          disabled={busy}
                          aria-pressed={!waiting && stance.stance === choice}
                          className={`segmented-option${!waiting && stance.stance === choice ? ' on' : ''}`}
                          onClick={() =>
                            void onReviewLabel({
                              label: 'stance',
                              assumptionId: stance.id,
                              questionVersion: stance.questionVersion,
                              expectedValue: stance.stance,
                              value: choice
                            })
                          }
                          data-testid={`research-stance-${choice}`}
                        >
                          {STANCE_LABELS[choice]}
                        </button>
                      ))}
                    </div>
                    {stance.review === 'unconfirmed' && !waiting && (
                      <Button
                        variant="quiet"
                        disabled={busy}
                        onClick={() =>
                          void onReviewLabel({
                            label: 'stance',
                            assumptionId: stance.id,
                            questionVersion: stance.questionVersion,
                            expectedValue: stance.stance
                          })
                        }
                      >
                        Confirm
                      </Button>
                    )}
                    {stance.review !== 'unconfirmed' && (
                      <Button
                        variant="quiet"
                        disabled={busy}
                        onClick={() =>
                          void onReviewLabel({
                            label: 'stance',
                            assumptionId: stance.id,
                            questionVersion: stance.questionVersion,
                            expectedValue: stance.stance,
                            value: null
                          })
                        }
                      >
                        Revert to AI
                      </Button>
                    )}
                  </div>
                </div>
              ) })}
              {unlinkedCurrentAssumptions.map((assumption) => (
                  <div key={`${assumption.id}:${study.version}`} className="research-stance-row" data-testid="research-stance-row">
                    <div className="research-stance-head">
                      <span translate="no">{assumption.statement}</span>
                      <span className="muted small">v{study.version}</span>
                      <Badge>Not linked yet</Badge>
                    </div>
                    <div className="row research-stance-controls">
                      <div className="segmented" role="group" aria-label={assumption.statement}>
                        {STANCES.map((choice: Stance) => (
                          <button
                            key={choice}
                            type="button"
                            disabled={busy}
                            aria-pressed={false}
                            className="segmented-option"
                            onClick={() =>
                              void onReviewLabel({
                                label: 'stance',
                                assumptionId: assumption.id,
                                questionVersion: study.version,
                                expectedValue: '',
                                value: choice
                              })
                            }
                            data-testid={`research-stance-${choice}`}
                          >
                            {STANCE_LABELS[choice]}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
            </>
          )}
        </div>

        {replyEntry && (
          <Disclosure title="Reply context" aside={String(replyEntry.story.context.length)} testId="research-reply-context">
            <div className="stack">
              <ol className="reply-context-list">
                {replyEntry.story.context.map((msg) => (
                  <li
                    key={msg.id}
                    className={`reply-context-item${msg.isOwn ? ' reply-context-own' : ''}`}
                    data-testid="research-reply-message"
                  >
                    <div className="row">
                      <Badge tone={msg.isOwn ? 'good' : 'info'}>
                        {msg.isOwn ? 'Your message' : 'Buyer reply'}
                      </Badge>
                      {msg.state === 'deleted' && <Badge tone="warn">Deleted</Badge>}
                      {msg.state === 'unavailable' && <Badge tone="warn">Unavailable</Badge>}
                      <span className="muted small">{msg.postedAt ? formatTime(msg.postedAt) : formatTime(msg.firstSeenAt)}</span>
                      <ResearchAddressLink url={msg.url} />
                    </div>
                    {msg.excerpt ? (
                      <p translate="no">{msg.excerpt}</p>
                    ) : (
                      <p className="muted small">{msg.state === 'active' ? 'Open the original for the full reply.' : 'Original text is no longer available.'}</p>
                    )}
                  </li>
                ))}
              </ol>
              <ClarificationEditor
                key={clarificationEditorKey(replyEntry.story)}
                study={study}
                thread={replyEntry.thread}
                story={replyEntry.story}
                suggestion={replyEntry.thread.clarificationSuggestion ?? clarificationSuggestion}
                reload={onReload}
              />
            </div>
          </Disclosure>
        )}
      </div>
    </Card>
  )
}
