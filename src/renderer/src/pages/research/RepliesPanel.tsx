import { useState } from 'react'
import {
  EVIDENCE_LIMITS,
  type ResearchClarificationDraft,
  type ResearchLinkedThreadStatus,
  type ResearchRepliesView,
  type ResearchReplyStory,
  type ResearchStudy
} from '../../../../shared/research'
import type { Id } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { usePaging } from '../../list-paging'
import { AiProgressPanel } from '../../AiProgress'
import { Badge, Button, Card, Disclosure, ErrorNote, Field, Hint, Loading, formatTime } from '../../ui'
import { EvidenceSummary, ResearchAddressLink, studyStoppedReason } from './labels'
import { ShowMore } from '../ShowMore'
import { DraftAuthor } from './QuestionsPanel'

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
          <Button
            type="button"
            disabled={refreshing.busy || !!stopped}
            onClick={() => void refreshThread()}
            data-testid="research-replies-refresh-all"
          >
            Refresh all threads
          </Button>
        )}
      >
        <Hint>
          Refreshes on the channel's standard monitoring schedule or on demand. Automatic replies are disabled for research threads.
        </Hint>
        {refreshing.busy && <><Hint>Refreshing replies…</Hint><AiProgressPanel subject={study.id} /></>}
        <ErrorNote error={refreshing.error} />
        {view.threads.length === 0 ? (
          <Hint>Link an existing Reddit thread above to collect replies here, or attach a verifiable link manually below.</Hint>
        ) : (
          <div className="stack">
            {view.threads.map((thread) => (
              <LinkedThreadCard
                key={thread.id}
                study={study}
                thread={thread}
                suggestion={thread.clarificationSuggestion ?? view.clarificationSuggestion}
                busy={refreshing.busy}
                stopped={stopped}
                onRefresh={() => void refreshThread(thread.id)}
                reload={query.reload}
              />
            ))}
          </div>
        )}
      </Card>
      <ManualLinkCard study={study} view={view} stopped={stopped} reload={query.reload} />
    </div>
  )
}

export function LinkedThreadCard({
  study,
  thread,
  suggestion,
  busy,
  stopped,
  onRefresh,
  reload
}: {
  study: ResearchStudy
  thread: ResearchLinkedThreadStatus
  suggestion: string
  busy: boolean
  /** Why the study starts no new work (paused or ended), or null: disables the refresh and is shown beside it. */
  stopped: string | null
  onRefresh: () => void
  reload: () => void
}) {
  const stories = usePaging(thread.stories, thread.id)
  return (
    <section className="stack source-row" data-testid="research-reply-thread">
      <div className="row source-top">
        <Badge tone={thread.threadState === 'removed' ? 'warn' : 'good'}>{thread.threadState === 'removed' ? 'Original deleted · no longer verifiable' : 'Verified existing thread'}</Badge>
        {thread.incompleteLastRead && <Badge tone="warn">Incomplete read</Badge>}
        <span className="muted small"><span>Question version</span> {thread.questionVersion}</span>
        <span className="source-actions">
          <Button
            type="button"
            disabled={busy || !!stopped}
            onClick={onRefresh}
            data-testid="research-replies-refresh"
          >
            Refresh replies
          </Button>
        </span>
      </div>
      {stopped && <Hint data-testid="research-replies-refresh-reason">{stopped}</Hint>}
      <div className="row muted small source-counts" data-testid="research-reply-thread-meta">
        <span><span>Last verified</span> · {formatTime(thread.verifiedAt)}</span>
        <span><span>Last successful read</span> · {thread.lastSuccessAt ? formatTime(thread.lastSuccessAt) : <span>Not refreshed yet</span>}</span>
        <span><span>New replies</span> · {thread.newReplies}</span>
        <span><span>Stories</span> · {thread.storyCount}</span>
        <span><span>Unique messages</span> · {thread.activeMessages}</span>
        {thread.ownMessages > 0 && <span><span>Own messages excluded</span> · {thread.ownMessages}</span>}
        {thread.deletedMessages > 0 && <span><span>Deleted or unavailable</span> · {thread.deletedMessages}</span>}
      </div>
      <ResearchAddressLink url={thread.url} />
      <DraftAuthor target={thread.target} />
      {thread.lastError && (
        <div data-testid="research-reply-error">
          <Hint tone="warn"><span>{thread.lastError}</span></Hint>
        </div>
      )}
      {thread.incompleteLastRead && (
        <Hint tone="warn">Some replies could not be expanded in the last read. Missing replies were not marked deleted.</Hint>
      )}
      {thread.stories.length === 0 ? (
        <Hint>No buyer replies collected from this thread yet.</Hint>
      ) : (
        <ul className="source-list" data-testid="research-reply-stories">
          {stories.visible.map((story) => (
            <ReplyStoryRow
              key={story.storyKey}
              study={study}
              thread={thread}
              story={story}
              suggestion={suggestion}
              reload={reload}
            />
          ))}
        </ul>
      )}
      <ShowMore hidden={stories.hidden} total={stories.total} onMore={stories.more} testId="research-reply-stories-more" />
    </section>
  )
}

function ClarificationStatus({ draft }: { draft: ResearchClarificationDraft }) {
  if (draft.rejectedAt) return <Badge tone="warn">Rejected</Badge>
  if (!draft.authorCurrent || !draft.targetActive || draft.review?.invalidatedAt) return <Badge tone="warn">Review again</Badge>
  return draft.review ? <Badge tone="good">Reviewed locally</Badge> : <Badge tone="info">Draft</Badge>
}

function ReplyStoryRow({
  study,
  thread,
  story,
  suggestion,
  reload
}: {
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
            {story.context.map((msg) => (
              <li key={msg.id} className={`reply-context-item${msg.isOwn ? ' reply-context-own' : ''}`} data-testid="research-reply-message">
                <div className="row">
                  <Badge tone={msg.isOwn ? 'good' : 'info'}>{msg.isOwn ? 'Your message' : 'Buyer reply'}</Badge>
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

export function latestClarification(story: ResearchReplyStory) {
  return story.clarifications.find((draft) => draft.targetMessageId === story.clarifyTargetMessageId)
}

export function clarificationEditorKey(story: ResearchReplyStory): string {
  const latest = latestClarification(story)
  return `${story.evidenceId}:${story.clarifyTargetMessageId ?? ''}:${latest?.id ?? ''}:${latest?.rejectedAt ?? ''}`
}

export function ClarificationEditor({
  study,
  thread,
  story,
  suggestion,
  reload
}: {
  study: ResearchStudy
  thread: ResearchLinkedThreadStatus
  story: ResearchReplyStory
  suggestion: string
  reload: () => void
}) {
  const ref = { productId: study.productId, studyId: study.id }
  const latest = latestClarification(story)
  const current = latest && !latest.rejectedAt && latest.targetActive ? latest : undefined
  const [text, setText] = useState(current?.text ?? thread.clarificationSuggestion ?? suggestion)
  const unchanged = !!current && current.text === text.trim()
  const saveReason = !text.trim() ? 'Enter a clarification question.' : unchanged ? 'No changes to save.' : null
  const reviewReason = !current || !unchanged
    ? 'Save a clarification version before marking it reviewed.'
    : current.review && !current.review.invalidatedAt ? 'This version is already reviewed locally.' : null

  const [invoke, action] = useAction(async (operation: 'save' | 'review' | 'reject') => {
    if (operation === 'save') {
      if (!story.clarifyTargetMessageId) return
      await call('research.clarifications.save', {
        ...ref,
        linkedThreadId: thread.id,
        targetMessageId: story.clarifyTargetMessageId,
        expectedDraftId: latest?.id ?? null,
        text
      })
    } else if (operation === 'review' && current) {
      await call('research.clarifications.review', { ...ref, clarificationId: current.id })
    } else if (operation === 'reject' && latest) {
      await call('research.clarifications.reject', { ...ref, clarificationId: latest.id })
    }
    reload()
  })

  return (
    <div className="stack reply-clarification" data-testid="research-clarification">
      <div className="row source-top">
        <strong>Clarification draft</strong>
        {current && !unchanged ? <Badge tone="warn">Unsaved edits</Badge> : latest && <ClarificationStatus draft={latest} />}
      </div>
      <Hint>
        Clarification sending is disabled. Drafts are reviewed locally from the original author account only; automatic replies are disabled.
      </Hint>
      {!thread.canClarify ? (
        <Hint tone="warn">{thread.canClarifyReason}</Hint>
      ) : !story.clarifyTargetMessageId ? (
        <Hint tone="warn">No active reply available to clarify.</Hint>
      ) : (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault()
            if (!action.busy && !saveReason) void invoke('save')
          }}
        >
          <div className="muted small">
            <span>Original author</span> · <strong translate="no">{thread.target.author}</strong>
            {thread.target.role && <> · <span translate="no">{thread.target.role}</span></>}
            {' · '}<span translate="no">{thread.target.target}</span>
          </div>
          <Field label="Clarification question">
            <textarea
              className="input"
              name="clarificationText"
              rows={3}
              maxLength={10000}
              value={text}
              disabled={action.busy}
              data-testid="research-clarification-text"
              onChange={(event) => setText(event.target.value)}
            />
          </Field>
          <ErrorNote error={action.error} />
          <div className="row study-form-actions research-draft-actions">
            {latest && !latest.rejectedAt && (
              <Button
                type="button"
                variant="quiet"
                disabled={action.busy}
                onClick={() => void invoke('reject')}
                data-testid="research-clarification-reject"
              >
                Reject draft
              </Button>
            )}
            <Button
              type="submit"
              disabled={action.busy || !!saveReason}
              data-testid="research-clarification-save"
            >
              Save clarification version
            </Button>
            <Button
              type="button"
              disabled={action.busy || !!reviewReason}
              onClick={() => void invoke('review')}
              data-testid="research-clarification-review"
            >
              Mark reviewed
            </Button>
          </div>
          {saveReason && <Hint>{saveReason}</Hint>}
          {reviewReason && <Hint>{reviewReason}</Hint>}
        </form>
      )}
      {story.clarifications.length > 0 && (
        <Disclosure title="Clarification history" aside={String(story.clarifications.length)} testId="research-clarification-history">
          <ol className="study-history" reversed>
            {story.clarifications.map((draft) => (
              <li key={draft.id} value={draft.version} className="stack">
                <div className="row">
                  <ClarificationStatus draft={draft} />
                  <span translate="no">{draft.author.author}</span>
                  <span className="muted small">{formatTime(draft.createdAt)}</span>
                </div>
                <div className="research-draft-copy" translate="no">{draft.text}</div>
              </li>
            ))}
          </ol>
        </Disclosure>
      )}
    </div>
  )
}

export function ManualLinkCard({
  study,
  view,
  stopped,
  reload
}: {
  study: ResearchStudy
  view: ResearchRepliesView
  /** Why the study starts no new work (paused or ended), or null. */
  stopped: string | null
  reload: () => void
}) {
  const ref = { productId: study.productId, studyId: study.id }
  const [channelId, setChannelId] = useState('')
  const [channelName, setChannelName] = useState('')
  const [url, setUrl] = useState('')
  const [summary, setSummary] = useState('')
  const [quote, setQuote] = useState('')
  const [region, setRegion] = useState('')
  const attachReason = stopped ?? (!url.trim() ? 'Enter a verifiable URL.' : !summary.trim() ? 'Enter a summary.' : null)
  const links = usePaging(view.manualLinks, '')

  const [attach, action] = useAction(async () => {
    await call('research.replies.attachManualLink', {
      ...ref,
      input: {
        channelId: channelId || null,
        channel: channelId ? undefined : channelName,
        url,
        summary,
        quote,
        region
      }
    })
    setUrl('')
    setSummary('')
    setQuote('')
    setRegion('')
    reload()
  })

  const selectedChannel = view.manualChannels.find((ch) => ch.id === channelId)
  return (
    <Card title="Manual verifiable links">
      <Hint>
        For a channel without comment reading, attach a verifiable link manually. Only the summary, one short quote without personal data and the link are stored.
      </Hint>
      {view.manualLinks.length > 0 && (
        <ul className="source-list" data-testid="research-manual-links">
          {links.visible.map((item) => (
            <li key={item.id} className="source-row">
              <div className="row source-top">
                <Badge tone="info">Link you added</Badge>
                <strong><EvidenceSummary text={item.summary} /></strong>
                {item.source === 'unverifiable' && <Badge tone="warn">No longer verifiable</Badge>}
                {item.channel && <span className="muted small" translate="no">{item.channel}</span>}
              </div>
              <ResearchAddressLink url={item.url} />
            </li>
          ))}
        </ul>
      )}
      <ShowMore hidden={links.hidden} total={links.total} onMore={links.more} testId="research-manual-links-more" />
      <form
        className="stack"
        data-testid="research-manual-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (!action.busy && !attachReason) void attach()
        }}
      >
        <fieldset className="search-fields" disabled={action.busy || !!stopped}>
          <div className="form-row search-pair">
            <Field label="Channel">
              <select
                className="input"
                name="manualChannel"
                value={channelId}
                data-testid="research-manual-channel"
                onChange={(event) => setChannelId(event.target.value)}
              >
                <option value="">Other public source</option>
                {view.manualChannels.map((ch) => (
                  <option key={ch.id} value={ch.id} translate="no">
                    {ch.target} · {ch.account}
                  </option>
                ))}
              </select>
            </Field>
            {!channelId && (
              <Field label="Source name (optional)">
                <input
                  className="input"
                  name="manualChannelName"
                  maxLength={EVIDENCE_LIMITS.channel}
                  value={channelName}
                  onChange={(event) => setChannelName(event.target.value)}
                />
              </Field>
            )}
          </div>
          {selectedChannel && !selectedChannel.readsComments && (
            <Hint>This channel does not support automated comment reading; attaching links manually keeps them verifiable.</Hint>
          )}
          <Field label="Verifiable URL">
            <input
              className="input"
              name="manualUrl"
              type="url"
              required
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="https://…"
              maxLength={2000}
              value={url}
              data-testid="research-manual-url"
              onChange={(event) => setUrl(event.target.value)}
            />
          </Field>
          <Field label="Summary">
            <textarea
              className="input"
              name="manualSummary"
              rows={3}
              required
              maxLength={EVIDENCE_LIMITS.summary}
              value={summary}
              data-testid="research-manual-summary"
              onChange={(event) => setSummary(event.target.value)}
            />
          </Field>
          <div className="form-row search-pair">
            <Field label="Key quote (optional)">
              <input
                className="input"
                name="manualQuote"
                maxLength={EVIDENCE_LIMITS.quote}
                value={quote}
                data-testid="research-manual-quote"
                onChange={(event) => setQuote(event.target.value)}
              />
            </Field>
            <Field label="Region (optional)">
              <input
                className="input"
                name="manualRegion"
                maxLength={EVIDENCE_LIMITS.region}
                value={region}
                data-testid="research-manual-region"
                onChange={(event) => setRegion(event.target.value)}
              />
            </Field>
          </div>
        </fieldset>
        {action.busy && <><Hint>Attaching link…</Hint><AiProgressPanel subject={study.id} /></>}
        <ErrorNote error={action.error} />
        <div className="row study-form-actions">
          <Button
            type="submit"
            disabled={action.busy || !!attachReason}
            data-testid="research-manual-attach"
          >
            Attach verifiable link
          </Button>
        </div>
        {attachReason && <Hint>{attachReason}</Hint>}
      </form>
    </Card>
  )
}
