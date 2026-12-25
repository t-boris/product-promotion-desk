import type { ResearchLinkedThreadStatus, ResearchRepliesView, ResearchReplyMessage, ResearchReplyStory, StudyDetail } from '../../../../shared/research'
import type { Id } from '../../../../shared/types'
import { Badge, Disclosure, formatTime } from '../../ui'
import { ResearchAddressLink } from './labels'
import { ClarificationEditor, clarificationEditorKey } from './RepliesPanel'

/** A reply story with the linked thread it was written in. */
export interface ReplyEntry {
  thread: ResearchLinkedThreadStatus
  story: ResearchReplyStory
}

/** The reply stories by their evidence, for the context and clarification drafts, and how many messages in the threads are the owner's own. */
export function readReplies(view: ResearchRepliesView | undefined): { byEvidence: Map<Id, ReplyEntry>; ownMessages: number } {
  const byEvidence = new Map<Id, ReplyEntry>()
  let ownMessages = 0
  for (const thread of view?.threads ?? []) {
    ownMessages += thread.ownMessages
    for (const story of thread.stories) byEvidence.set(story.evidenceId, { thread, story })
  }
  return { byEvidence, ownMessages }
}

function MessageText({ message }: { message: ResearchReplyMessage }) {
  if (message.excerpt) return <p translate="no">{message.excerpt}</p>
  return <p className="muted small">{message.state === 'active' ? 'Open the original for the full reply.' : 'Original text is no longer available.'}</p>
}

function ReplyMessage({ message }: { message: ResearchReplyMessage }) {
  return (
    <li className={`reply-context-item${message.isOwn ? ' reply-context-own' : ''}`} data-testid="research-reply-message">
      <div className="row">
        <Badge tone={message.isOwn ? 'good' : 'info'}>
          {message.isOwn ? 'Your message' : 'Buyer reply'}
        </Badge>
        {message.state === 'deleted' && <Badge tone="warn">Deleted</Badge>}
        {message.state === 'unavailable' && <Badge tone="warn">Unavailable</Badge>}
        <span className="muted small">{message.postedAt ? formatTime(message.postedAt) : formatTime(message.firstSeenAt)}</span>
        <ResearchAddressLink url={message.url} />
      </div>
      <MessageText message={message} />
    </li>
  )
}

/** The messages around a reply in its thread, and the draft of a question back to the buyer. */
export function StoryReplyContext({ study, entry, suggestion, onReload }: { study: StudyDetail; entry: ReplyEntry; suggestion: string; onReload: () => void }) {
  const { thread, story } = entry
  return (
    <Disclosure title="Reply context" aside={String(story.context.length)} testId="research-reply-context">
      <div className="stack">
        <ol className="reply-context-list">
          {story.context.map((message) => <ReplyMessage key={message.id} message={message} />)}
        </ol>
        <ClarificationEditor
          key={clarificationEditorKey(story)}
          study={study}
          thread={thread}
          story={story}
          suggestion={thread.clarificationSuggestion ?? suggestion}
          reload={onReload}
        />
      </div>
    </Disclosure>
  )
}
