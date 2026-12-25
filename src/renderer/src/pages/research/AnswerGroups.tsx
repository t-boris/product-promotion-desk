import type { AnalysisStory, ResearchSample } from '../../../../shared/research'
import { hasActiveFilters, type EmptySetReason, type ResearchFilters } from '../../../../shared/research-filters'
import { Badge, Button, Card, Disclosure, Hint } from '../../ui'
import { AnswerRows, type AnswerRowContext } from './AnswerRow'
import type { AnswerLists, StoryList } from './useAnswerLists'

interface GroupProps {
  list: StoryList
  context: AnswerRowContext
}

/** Above the excluded stories when the filters leave no included one. */
export function NothingIncluded({ reason, filters, onClearFilters }: { reason: EmptySetReason | null; filters: ResearchFilters; onClearFilters: () => void }) {
  return (
    <Card>
      <Hint tone="warn">
        {reason === 'all_excluded_or_deleted'
          ? 'All collected stories are excluded or unavailable. This is not evidence of zero demand.'
          : 'No included stories match the active filters. This is not evidence of zero demand.'}
      </Hint>
      <Hint>Inspect the excluded or unverifiable stories below.</Hint>
      {hasActiveFilters(filters) && (
        <Button variant="quiet" onClick={onClearFilters}>Clear filters</Button>
      )}
    </Card>
  )
}

/** How many messages of the sample the stories are made of: one story can hold several. */
function countMessages(stories: AnalysisStory[], sample: ResearchSample): number {
  const ids = new Set(stories.map((story) => story.evidence.id))
  return sample.messages.filter((unit) => unit.evidenceIds.some((id) => ids.has(id))).length
}

function RepliesGroup({ list, context, ownMessages }: GroupProps & { ownMessages: number }) {
  return (
    <Card
      title="Replies to your question"
      actions={
        <span className="muted small">
          {list.total} <span>stories</span> · {countMessages(list.stories, context.sample)} <span>Unique messages</span>
        </span>
      }
    >
      <div className="stack">
        <AnswerRows list={list} context={context} moreTestId="research-replies-more" />
        {ownMessages > 0 && (
          <div className="muted small research-own-note" data-testid="research-own-excluded-note">
            <Badge>Own message — not evidence</Badge>{' '}
            {ownMessages} <span>Own messages excluded</span>
          </div>
        )}
      </div>
    </Card>
  )
}

function FoundGroup({ list, context }: GroupProps) {
  const included = list.stories.filter((s) => s.evidence.counts).length
  const left = list.total - included
  return (
    <Card
      title="Found discussions"
      actions={
        <span className="muted small">
          {included} <span>included</span>
          {left > 0 && (
            <> · {left} <span>excluded or unverifiable</span></>
          )}
        </span>
      }
    >
      <div className="stack">
        <AnswerRows list={list} context={context} moreTestId="research-found-more" />
      </div>
    </Card>
  )
}

function ManualGroup({ list, context }: GroupProps) {
  return (
    <Card title="Manually added links" actions={<span className="muted small">{list.total} <span>stories</span></span>}>
      <div className="stack">
        <AnswerRows list={list} context={context} moreTestId="research-manual-more" />
      </div>
    </Card>
  )
}

function ExcludedGroup({ list, context }: GroupProps) {
  return (
    <Disclosure
      title="Excluded or unverifiable — not counted in totals"
      aside={String(list.total)}
      defaultOpen
      testId="research-excluded-drawer"
    >
      <div className="stack">
        <AnswerRows list={list} context={context} moreTestId="research-excluded-more" />
      </div>
    </Disclosure>
  )
}

/** The stories by where they came from; a group without stories is not shown. */
export function AnswerGroups({ lists, context, ownMessages }: { lists: AnswerLists; context: AnswerRowContext; ownMessages: number }) {
  return (
    <>
      {lists.replies.total > 0 && <RepliesGroup list={lists.replies} context={context} ownMessages={ownMessages} />}
      {lists.found.total > 0 && <FoundGroup list={lists.found} context={context} />}
      {lists.manual.total > 0 && <ManualGroup list={lists.manual} context={context} />}
      {lists.excluded.total > 0 && <ExcludedGroup list={lists.excluded} context={context} />}
    </>
  )
}
