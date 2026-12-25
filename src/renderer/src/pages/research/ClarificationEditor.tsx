import type { ResearchClarificationDraft, ResearchDraftTarget } from '../../../../shared/research'
import { Badge, Button, Disclosure, ErrorNote, Field, Hint, formatTime } from '../../ui'
import { useClarificationDraft, type ClarificationDraft, type ClarificationEditorProps } from './clarification-draft'

function ClarificationStatus({ draft }: { draft: ResearchClarificationDraft }) {
  if (draft.rejectedAt) return <Badge tone="warn">Rejected</Badge>
  if (!draft.authorCurrent || !draft.targetActive || draft.review?.invalidatedAt) return <Badge tone="warn">Review again</Badge>
  return draft.review ? <Badge tone="good">Reviewed locally</Badge> : <Badge tone="info">Draft</Badge>
}

export function ClarificationEditor(props: ClarificationEditorProps) {
  const { thread, story } = props
  const draft = useClarificationDraft(props)
  return (
    <div className="stack reply-clarification" data-testid="research-clarification">
      <div className="row source-top">
        <strong>Clarification draft</strong>
        {draft.edited ? <Badge tone="warn">Unsaved edits</Badge> : draft.latest && <ClarificationStatus draft={draft.latest} />}
      </div>
      <Hint>
        Clarification sending is disabled. Drafts are reviewed locally from the original author account only; automatic replies are disabled.
      </Hint>
      {!thread.canClarify ? (
        <Hint tone="warn">{thread.canClarifyReason}</Hint>
      ) : !story.clarifyTargetMessageId ? (
        <Hint tone="warn">No active reply available to clarify.</Hint>
      ) : (
        <ClarificationForm author={thread.target} draft={draft} />
      )}
      {story.clarifications.length > 0 && <ClarificationHistory drafts={story.clarifications} />}
    </div>
  )
}

function ClarificationForm({ author, draft }: { author: ResearchDraftTarget; draft: ClarificationDraft }) {
  const { busy, saveReason, reviewReason, invoke } = draft
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy && !saveReason) void invoke('save')
      }}
    >
      <div className="muted small">
        <span>Original author</span> · <strong translate="no">{author.author}</strong>
        {author.role && <> · <span translate="no">{author.role}</span></>}
        {' · '}<span translate="no">{author.target}</span>
      </div>
      <Field label="Clarification question">
        <textarea
          className="input"
          name="clarificationText"
          rows={3}
          maxLength={10000}
          value={draft.text}
          disabled={busy}
          data-testid="research-clarification-text"
          onChange={(event) => draft.setText(event.target.value)}
        />
      </Field>
      <ErrorNote error={draft.error} />
      <ClarificationActions draft={draft} />
      {saveReason && <Hint>{saveReason}</Hint>}
      {reviewReason && <Hint>{reviewReason}</Hint>}
    </form>
  )
}

function ClarificationActions({ draft: { latest, busy, saveReason, reviewReason, invoke } }: { draft: ClarificationDraft }) {
  return (
    <div className="row study-form-actions research-draft-actions">
      {latest && !latest.rejectedAt && (
        <Button type="button" variant="quiet" disabled={busy} onClick={() => void invoke('reject')} data-testid="research-clarification-reject">
          Reject draft
        </Button>
      )}
      <Button type="submit" disabled={busy || !!saveReason} data-testid="research-clarification-save">
        Save clarification version
      </Button>
      <Button type="button" disabled={busy || !!reviewReason} onClick={() => void invoke('review')} data-testid="research-clarification-review">
        Mark reviewed
      </Button>
    </div>
  )
}

function ClarificationHistory({ drafts }: { drafts: ResearchClarificationDraft[] }) {
  return (
    <Disclosure title="Clarification history" aside={String(drafts.length)} testId="research-clarification-history">
      <ol className="study-history" reversed>
        {drafts.map((draft) => (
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
  )
}
