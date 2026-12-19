import { useState } from 'react'
import type {
  ExpansionView, ResearchDraftTarget, ResearchDraftVersion, ResearchQuestionsView, ResearchStudy
} from '../../../../shared/research'
import { call, useAction, useQuery } from '../../hooks'
import { Badge, Button, Card, Disclosure, ErrorNote, Field, Hint, Loading, formatTime } from '../../ui'
import { ResearchAddressLink, studyStoppedReason } from './labels'

export function QuestionsPanel({ study }: { study: ResearchStudy }) {
  const ref = { productId: study.productId, studyId: study.id }
  const query = useQuery('research.questions', ref, ['research', 'products', 'channels', 'accounts'])
  const expansion = useQuery('research.expansion', ref, ['research'])
  if (query.error) return <ErrorNote error={query.error} />
  const view = query.data
  if (!view || view.questionVersion !== study.version) return <Loading what="Loading research questions" />
  const latest = view.drafts[0]
  return (
    <>
      <DraftEditor key={`${study.version}:${latest?.id ?? ''}:${latest?.rejectedAt ?? ''}`}
        study={study} view={view} reload={query.reload} proposals={expansion.data?.proposals ?? []} />
      <ThreadLinks study={study} view={view} reload={query.reload} />
    </>
  )
}

function TargetSelect({ targets, value, onChange }: {
  targets: ResearchDraftTarget[]; value: string; onChange: (value: string) => void
}) {
  return (
    <Field label="Community and author">
      <select className="input" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Choose a community and account</option>
        {value && !targets.some((target) => target.key === value) && <option value={value}>Previous choice unavailable</option>}
        {targets.map((target) => (
          <option key={target.key} value={target.key} translate="no">{target.target} · {target.author}{target.role ? ` · ${target.role}` : ''}</option>
        ))}
      </select>
    </Field>
  )
}

export function DraftAuthor({ target }: { target: ResearchDraftTarget }) {
  return (
    <dl className="study-context research-author" data-testid="research-draft-author">
      <div><dt className="muted small">Platform</dt><dd>Reddit</dd></div>
      <div><dt className="muted small">Community</dt><dd translate="no">{target.target}</dd></div>
      <div><dt className="muted small">Author</dt><dd translate="no">{target.author}</dd></div>
      <div><dt className="muted small">Role</dt><dd className="row">
        {target.profileKind && <Badge>{target.profileKind === 'personal' ? 'Personal profile' : 'Business profile'}</Badge>}
        {target.role ? <span translate="no">{target.role}</span> : <span>Role not specified</span>}
      </dd></div>
    </dl>
  )
}

function DraftStatus({ draft, version }: { draft: ResearchDraftVersion; version: number }) {
  if (draft.rejectedAt) return <Badge tone="warn">Rejected</Badge>
  if (draft.questionVersion !== version || !draft.targetCurrent || draft.review?.invalidatedAt) return <Badge tone="warn">Review again</Badge>
  return draft.review ? <Badge tone="good">Reviewed locally</Badge> : <Badge tone="info">Draft</Badge>
}

/** The questions Continue research proposed for the gaps only buyers can fill (DEC-079): the owner takes one into the draft, or none. */
function ProposedQuestions({ proposals, disabled, onUse }: {
  proposals: ExpansionView['proposals']; disabled: boolean; onUse: (proposal: ExpansionView['proposals'][number]) => void
}) {
  if (!proposals.length) return null
  return (
    <Disclosure title="Questions proposed by Continue research" aside={String(proposals.length)} defaultOpen testId="research-proposed-questions">
      <Hint>Each question asks about a gap that public discussions did not fill. Nothing was posted. Use one to fill the draft, then edit it.</Hint>
      <ul className="study-history">
        {proposals.map((proposal) => (
          <li key={proposal.title} className="stack" data-testid="research-proposed-question">
            <span className="muted small"><span>For the gap</span>: <span translate="no">{proposal.gap}</span></span>
            <strong translate="no">{proposal.title}</strong>
            <div className="research-draft-copy" translate="no">{proposal.text}</div>
            <div className="row">
              <Button disabled={disabled} onClick={() => onUse(proposal)} data-testid="research-use-proposed-question">Use this question</Button>
            </div>
          </li>
        ))}
      </ul>
    </Disclosure>
  )
}

function DraftEditor({ study, view, reload, proposals }: {
  study: ResearchStudy; view: ResearchQuestionsView; reload: () => void; proposals: ExpansionView['proposals']
}) {
  const ref = { productId: study.productId, studyId: study.id }
  const latest = view.drafts[0]
  const current = latest && !latest.rejectedAt && latest.questionVersion === study.version ? latest : undefined
  const [key, setKey] = useState(current?.target.key ?? '')
  const [title, setTitle] = useState(current?.title ?? view.suggestion.title)
  const [text, setText] = useState(current?.text ?? view.suggestion.text)
  const [disclosure, setDisclosure] = useState(current?.target.disclosure ?? "")
  const target = view.targets.find((choice) => choice.key === key)
  const selectTarget = (nextKey: string) => {
    const previous = target?.suggestion ?? view.suggestion
    const next = view.targets.find((choice) => choice.key === nextKey)?.suggestion ?? view.suggestion
    // Once saved or edited, the draft remains the owner's text.
    if (!current && title === previous.title) setTitle(next.title)
    if (!current && text === previous.text) setText(next.text)
    setDisclosure(view.targets.find((choice) => choice.key === nextKey)?.disclosure ?? "")
    setKey(nextKey)
  }
  const effectiveDisclosure = target?.disclosureRequired ? disclosure.trim() : target?.disclosure ?? ""
  const unchanged = !!current && current.target.key === key && current.title === title.trim() && current.text === text.trim() && current.target.disclosure === effectiveDisclosure
  const [invoke, action] = useAction(async (operation: 'save' | 'review' | 'reject') => {
    if (operation === 'save') {
      if (!target) return
      await call('research.questions.save', {
        ...ref, questionVersion: study.version, expectedDraftId: latest?.id ?? null,
        draft: { channelId: target.channelId, targetKey: target.key, title, text, ...(target.disclosureRequired ? { disclosure } : {}) }
      })
    } else if (operation === 'review' && current) {
      await call('research.questions.review', { ...ref, draftId: current.id })
    } else if (operation === 'reject' && latest) {
      await call('research.questions.reject', { ...ref, draftId: latest.id })
    }
    reload()
  })
  const busy = action.busy
  const missing = !target ? 'Choose a community and account' : !title.trim() ? 'Enter a title.' : !text.trim() ? 'Enter the question text.' :
    !effectiveDisclosure ? 'Write your affiliation disclosure in the channel language.' : null
  const saveReason = missing ?? (unchanged ? 'No changes to save.' : null)
  const reviewReason = missing ?? (!unchanged ? 'Save a draft version before marking it reviewed.' : current?.review && !current.review.invalidatedAt ? 'This version is already reviewed locally.' : null)
  return (
    <Card title="Research question draft" actions={current && !unchanged ? <Badge tone="warn">Unsaved edits</Badge> : latest && <DraftStatus draft={latest} version={study.version} />}>
      <Hint>Prepare a question about past experience. Local review is available. Research publishing is disabled.</Hint>
      <ProposedQuestions proposals={proposals} disabled={busy || !view.targets.length} onUse={(proposal) => { setTitle(proposal.title); setText(proposal.text) }} />
      {view.targets.length ? (
        <fieldset className="search-fields" disabled={busy}>
          <TargetSelect targets={view.targets} value={key} onChange={selectTarget} />
          {(target ?? current?.target) && <DraftAuthor target={(target ?? current?.target)!} />}
          {key && !target && <Hint tone="warn">The community or author changed. Select the current account and community again.</Hint>}
          {target && !target.identity && <Hint tone="warn">Account identity has not been confirmed yet.</Hint>}
          <Field label="Title"><input className="input" value={title} maxLength={300} data-testid="research-draft-title" onChange={(event) => setTitle(event.target.value)} /></Field>
          <Field label="Text"><textarea className="input" value={text} rows={5} maxLength={39000} data-testid="research-draft-text" onChange={(event) => setText(event.target.value)} /></Field>
          {target && <Field label="Affiliation disclosure" hint="Included at the end of the question.">
            {target.disclosureRequired ? <textarea className="input" value={disclosure} rows={2} maxLength={1000} required
              onChange={(event) => setDisclosure(event.target.value)} data-testid="research-disclosure" placeholder="State your connection to this product in the channel language." />
              : <div className="research-disclosure" translate="no" data-testid="research-disclosure">{target.disclosure}</div>}
          </Field>}
        </fieldset>
      ) : <Hint>Add a Reddit community and account to this product to prepare a draft.</Hint>}
      <ErrorNote error={action.error} />
      <div className="row study-form-actions research-draft-actions">
        {latest && !latest.rejectedAt && <Button variant="quiet" disabled={busy} onClick={() => void invoke('reject')} data-testid="research-draft-reject">Reject draft</Button>}
        <Button disabled={busy || !!saveReason} onClick={() => void invoke('save')} data-testid="research-draft-save">Save draft version</Button>
        <Button variant="primary" disabled={busy || !!reviewReason} onClick={() => void invoke('review')} data-testid="research-draft-review">Mark reviewed</Button>
      </div>
      {saveReason && saveReason !== reviewReason && <Hint>{saveReason}</Hint>}
      {reviewReason && <Hint>{reviewReason}</Hint>}
      {!!view.drafts.length && <Disclosure title="Draft history" aside={String(view.drafts.length)} testId="research-draft-history">
        <ol className="study-history" reversed>
          {view.drafts.map((draft) => (
            <li key={draft.id} value={draft.version} className="stack">
              <div className="row">
                <span>Question version</span> {draft.questionVersion}
                <DraftStatus draft={draft} version={study.version} />
                <span className="muted small">{formatTime(draft.createdAt)}</span>
              </div>
              <DraftAuthor target={draft.target} />
              <strong translate="no">{draft.title}</strong>
              <div className="research-draft-copy" translate="no">{draft.text}{'\n\n'}{draft.target.disclosure}</div>
            </li>
          ))}
        </ol>
      </Disclosure>}
    </Card>
  )
}

export function ThreadLinks({ study, view, reload }: { study: ResearchStudy; view: ResearchQuestionsView; reload: () => void }) {
  const [key, setKey] = useState('')
  const [url, setUrl] = useState('')
  const target = view.targets.find((choice) => choice.key === key)
  const stopped = studyStoppedReason(study)
  const linkReason = stopped ?? (!target ? 'Choose a community and account' : !url.trim() ? 'Enter the link of the thread.' : null)
  const [link, action] = useAction(async () => {
    if (!target) return
    await call('research.questions.link', {
      productId: study.productId, studyId: study.id, questionVersion: study.version,
      channelId: target.channelId, targetKey: target.key, url
    })
    setUrl('')
    reload()
  })
  return (
    <Card title="Linked question threads">
      <Hint>Attach an existing Reddit thread by verifying its link through a product account.</Hint>
      {view.threads.map((thread) => (
        <div className="stack source-row" key={thread.id}>
          <div className="row">
            <Badge tone={thread.threadState === 'removed' ? 'warn' : 'good'}>{thread.threadState === 'removed' ? 'Original deleted · no longer verifiable' : 'Verified existing thread'}</Badge>
            <span>Question version</span> {thread.questionVersion}
            <span className="muted small"><span>Last verified</span> · {formatTime(thread.verifiedAt)}</span>
          </div>
          <ResearchAddressLink url={thread.url} />
          <DraftAuthor target={thread.target} />
          <Hint>{thread.originalAuthorMatches ? 'The selected account wrote the original post.' : 'Original author differs or could not be matched to the selected account.'}</Hint>
        </div>
      ))}
      <fieldset className="search-fields" disabled={action.busy || !!stopped}>
        <TargetSelect targets={view.targets} value={key} onChange={setKey} />
        <Field label="Existing thread URL"><input className="input" value={url} type="url" placeholder="https://…" maxLength={2000}
          data-testid="research-question-link" onChange={(event) => setUrl(event.target.value)} /></Field>
        <Button disabled={!!linkReason} onClick={() => void link()} data-testid="research-question-link-verify">
          Verify and link thread
        </Button>
      </fieldset>
      {linkReason && <Hint data-testid="research-question-link-reason">{linkReason}</Hint>}
      {action.busy && <Hint>Verifying thread…</Hint>}
      <ErrorNote error={action.error} />
    </Card>
  )
}
