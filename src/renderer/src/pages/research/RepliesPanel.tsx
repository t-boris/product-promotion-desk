import type { ResearchLinkedThreadStatus, ResearchRepliesView, ResearchReplyMessage, ResearchReplyStory, ResearchStudy } from '../../../../shared/research'
import type { Id } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { usePaging } from '../../list-paging'
import { AiProgressPanel } from '../../AiProgress'
import { Badge, Button, Card, Disclosure, ErrorNote, Hint, Loading, formatTime } from '../../ui'
import { clarificationEditorKey } from './clarification-draft'
import { ClarificationEditor } from './ClarificationEditor'
import { EvidenceSummary, ResearchAddressLink, studyStoppedReason } from './labels'
import { ManualLinkCard } from './ManualLinkCard'
import { ShowMore } from '../ShowMore'
import { DraftAuthor } from './QuestionsPanel'

export { clarificationEditorKey, latestClarification } from './clarification-draft'
export { ClarificationEditor } from './ClarificationEditor'
export { ManualLinkCard } from './ManualLinkCard'

export function RepliesPanel({ study }: { study: ResearchStudy }) {
  const ref = { productId: study.productId, studyId: study.id }
  const query = useQuery('research.replies', ref, ['research', 'channels', 'accounts'])
  const [refreshThread, refreshing] = useAction(async (linkedThreadId?: Id) => {
    await call('research.replies.refresh', { ...ref, ...(linkedThreadId ? { linkedThreadId } : {}) })
    query.reload()
  })
  if (query.error) return <ErrorNote error={query.error} />
  const view = query.data
  if (!view) return <Loading what="Loading thread replies" />

  const stopped = studyStoppedReason(study)
  return (
    <div className="stack" data-testid="research-replies-panel">
      <Card
        title="Linked thread replies"
        actions={view.threads.length > 1 && (
          <Button type="button" disabled={refreshing.busy || !!stopped} onClick={() => void refreshThread()} data-testid="research-replies-refresh-all">
            Refresh all threads
          </Button>
        )}
      >
        <Hint>
          Refreshes on the channel's standard monitoring schedule or on demand. Automatic replies are disabled for research threads.
        </Hint>
        {refreshing.busy && <><Hint>Refreshing replies…</Hint><AiProgressPanel subject={study.id} /></>}
        <ErrorNote error={refreshing.error} />
        <LinkedThreads study={study} view={view} busy={refreshing.busy} stopped={stopped} onRefresh={(id) => void refreshThread(id)} reload={query.reload} />
      </Card>
      <ManualLinkCard study={study} view={view} stopped={stopped} reload={query.reload} />
    </div>
  )
}

function LinkedThreads({ study, view, busy, stopped, onRefresh, reload }: {
  study: ResearchStudy; view: ResearchRepliesView; busy: boolean; stopped: string | null; onRefresh: (linkedThreadId: Id) => void; reload: () => void
}) {
  if (view.threads.length === 0) {
    return <Hint>Link an existing Reddit thread above to collect replies here, or attach a verifiable link manually below.</Hint>
  }
  return (
    <div className="stack">
      {view.threads.map((thread) => (
        <LinkedThreadCard
          key={thread.id}
          study={study}
          thread={thread}
          suggestion={thread.clarificationSuggestion ?? view.clarificationSuggestion}
          busy={busy}
          stopped={stopped}
          onRefresh={() => onRefresh(thread.id)}
          reload={reload}
        />
      ))}
    </div>
  )
}

interface LinkedThreadCardProps {
  study: ResearchStudy
  thread: ResearchLinkedThreadStatus
  suggestion: string
  busy: boolean
  /** Why the study starts no new work (paused or ended), or null: disables the refresh and is shown beside it. */
  stopped: string | null
  onRefresh: () => void
  reload: () => void
}

export function LinkedThreadCard({ study, thread, suggestion, busy, stopped, onRefresh, reload }: LinkedThreadCardProps) {
  const stories = usePaging(thread.stories, thread.id)
  return (
    <section className="stack source-row" data-testid="research-reply-thread">
      <div className="row source-top">
        <Badge tone={thread.threadState === 'removed' ? 'warn' : 'good'}>{thread.threadState === 'removed' ? 'Original deleted · no longer verifiable' : 'Verified existing thread'}</Badge>
        {thread.incompleteLastRead && <Badge tone="warn">Incomplete read</Badge>}
        <span className="muted small"><span>Question version</span> {thread.questionVersion}</span>
        <span className="source-actions">
          <Button type="button" disabled={busy || !!stopped} onClick={onRefresh} data-testid="research-replies-refresh">
            Refresh replies
          </Button>
        </span>
      </div>
      {stopped && <Hint data-testid="research-replies-refresh-reason">{stopped}</Hint>}
      <ThreadCounts thread={thread} />
      <ResearchAddressLink url={thread.url} />
      <DraftAuthor target={thread.target} />
      <ReadProblems thread={thread} />
      {thread.stories.length === 0 ? (
        <Hint>No buyer replies collected from this thread yet.</Hint>
      ) : (
        <ul className="source-list" data-testid="research-reply-stories">
          {stories.visible.map((story) => (
            <ReplyStoryRow key={story.storyKey} study={study} thread={thread} story={story} suggestion={suggestion} reload={reload} />
          ))}
        </ul>
      )}
      <ShowMore hidden={stories.hidden} total={stories.total} onMore={stories.more} testId="research-reply-stories-more" />
    </section>
  )
}

/** When the thread was read and what was found in it. */
function ThreadCounts({ thread }: { thread: ResearchLinkedThreadStatus }) {
  return (
    <div className="row muted small source-counts" data-testid="research-reply-thread-meta">
      <span><span>Last verified</span> · {formatTime(thread.verifiedAt)}</span>
      <span><span>Last successful read</span> · {thread.lastSuccessAt ? formatTime(thread.lastSuccessAt) : <span>Not refreshed yet</span>}</span>
      <span><span>New replies</span> · {thread.newReplies}</span>
      <span><span>Stories</span> · {thread.storyCount}</span>
      <span><span>Unique messages</span> · {thread.activeMessages}</span>
      {thread.ownMessages > 0 && <span><span>Own messages excluded</span> · {thread.ownMessages}</span>}
      {thread.deletedMessages > 0 && <span><span>Deleted or unavailable</span> · {thread.deletedMessages}</span>}
    </div>
  )
}

/** What went wrong in the last read of the thread. */
function ReadProblems({ thread }: { thread: ResearchLinkedThreadStatus }) {
  return (
    <>
      {thread.lastError && (
        <div data-testid="research-reply-error">
          <Hint tone="warn"><span>{thread.lastError}</span></Hint>
        </div>
      )}
      {thread.incompleteLastRead && (
        <Hint tone="warn">Some replies could not be expanded in the last read. Missing replies were not marked deleted.</Hint>
      )}
    </>
  )
}

function ReplyStoryRow({ study, thread, story, suggestion, reload }: {
  study: ResearchStudy
  thread: ResearchLinkedThreadStatus
  story: ResearchReplyStory
  suggestion: string
  reload: () => void
}) {
  const gone = story.evidence.source === 'unverifiable'
  const activeMessages = story.messages.filter((message) => message.state === 'active' && !message.isOwn).length
  return (
    <li className={`source-row${story.evidence.counts ? '' : ' source-out'}`} data-testid="research-reply-story">
      <div className="row source-top">
        <Badge tone="info">Reply to your question</Badge>
        <strong><EvidenceSummary text={story.evidence.summary} /></strong>
        {activeMessages > 1 && <Badge>{activeMessages} <span>messages in one story</span></Badge>}
        {gone && <Badge tone="warn">No longer verifiable</Badge>}
        {!story.evidence.included && <Badge>Excluded by you</Badge>}
      </div>
      {story.evidence.quote && (
        <p className="source-quote">
          <span translate="no">“{story.evidence.quote}”</span>{' '}
          <span className="muted small">key quote, personal data removed</span>
        </p>
      )}
      <Disclosure title="Reply context" aside={String(story.context.length)} testId="research-reply-context">
        <div className="stack">
          <ol className="reply-context-list">
            {story.context.map((message) => <ContextMessage key={message.id} message={message} />)}
          </ol>
          <ClarificationEditor
            key={clarificationEditorKey(story)}
            study={study}
            thread={thread}
            story={story}
            suggestion={suggestion}
            reload={reload}
          />
        </div>
      </Disclosure>
    </li>
  )
}

/** One message of the conversation around a story, the owner's own included. */
function ContextMessage({ message }: { message: ResearchReplyMessage }) {
  return (
    <li className={`reply-context-item${message.isOwn ? ' reply-context-own' : ''}`} data-testid="research-reply-message">
      <div className="row">
        <Badge tone={message.isOwn ? 'good' : 'info'}>{message.isOwn ? 'Your message' : 'Buyer reply'}</Badge>
        {message.state === 'deleted' && <Badge tone="warn">Deleted</Badge>}
        {message.state === 'unavailable' && <Badge tone="warn">Unavailable</Badge>}
        <span className="muted small">{message.postedAt ? formatTime(message.postedAt) : formatTime(message.firstSeenAt)}</span>
        <ResearchAddressLink url={message.url} />
      </div>
      {message.excerpt ? (
        <p translate="no">{message.excerpt}</p>
      ) : (
        <p className="muted small">{message.state === 'active' ? 'Open the original for the full reply.' : 'Original text is no longer available.'}</p>
      )}
    </li>
  )
}
