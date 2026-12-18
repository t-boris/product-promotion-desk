import { useState } from 'react'
import type { ResearchStudy, StudyDetail, StudyPost } from '../../../shared/research'
import type { Id } from '../../../shared/types'
import { call, useAction, useQuery } from '../hooks'
import { Badge, Button, Card, ConfirmAction, Disclosure, EmptyState, ErrorNote, Hint, Loading, ObjectHeader, formatTime } from '../ui'
import { ProductScreen } from './ProductScreen'
import { STATE_LABEL, STATE_TONE } from './review/labels'
import { AnalysisPanel } from './research/AnalysisPanel'
import { QuestionsPanel } from './research/QuestionsPanel'
import { RepliesPanel } from './research/RepliesPanel'
import { SearchPanel } from './research/SearchPanel'
import { Sources } from './research/Sources'
import { CONTEXT_FIELDS, STAGE_LABELS, StudyForm } from './research/StudyForm'
import './research.css'

export function ResearchPage() {
  return (
    <ProductScreen title="Research" subtitle="" nextStage={false}>
      {(product) => <Studies productId={product.id} />}
    </ProductScreen>
  )
}

// ProductScreen keys the entire subtree by product. A switch drops the selection, pending queries and unsaved form together.
function Studies({ productId }: { productId: Id }) {
  const [open, setOpen] = useState<Id | null>(null)
  const close = () => setOpen(null)
  if (open === 'new') return <StudyForm productId={productId} onCancel={close} onSaved={setOpen} />
  if (open) return <StudyCard productId={productId} studyId={open} onBack={close} />
  return <StudyList productId={productId} onOpen={setOpen} />
}

function StudyList({ productId, onOpen }: { productId: Id; onOpen: (id: Id) => void }) {
  const studies = useQuery('research.list', { productId }, ['research'])
  const add = <Button variant="primary" icon="plus" onClick={() => onOpen('new')} data-testid="research-new">New study</Button>
  if (studies.error) return <ErrorNote error={studies.error} />
  if (!studies.data) return <Loading what="Loading studies" />
  if (!studies.data.length) {
    return (
      <EmptyState title="No studies yet" art="list" action={add}>
        Start with a question about your buyers. You can add the audience and the decision later.
      </EmptyState>
    )
  }
  return (
    <Card title="Studies" actions={add}>
      <table className="table study-list" data-testid="research-list">
        <thead><tr><th>Question</th><th>Stage</th><th className="study-count">New replies</th><th>Last update</th></tr></thead>
        <tbody>
          {studies.data.map((study) => (
            <tr key={study.id}>
              <td><button className="link-btn" translate="no" onClick={() => onOpen(study.id)}>{study.question}</button></td>
              <td><StudyStatus study={study} /></td>
              <td className="study-count">{study.newReplies}</td>
              <td className="muted">{formatTime(study.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

function StudyStatus({ study }: { study: ResearchStudy }) {
  return (
    <div className="row">
      <Badge tone="info">{STAGE_LABELS[study.stage]}</Badge>
      {study.paused && <Badge tone="warn">Paused</Badge>}
      {study.summaryStale && <Badge tone="warn">Summary needs review</Badge>}
    </div>
  )
}

function StudyCard({ productId, studyId, onBack }: { productId: Id; studyId: Id; onBack: () => void }) {
  const ref = { productId, studyId }
  const detail = useQuery('research.get', ref, ['research', 'opportunities', 'channels', 'accounts'])
  const [editing, setEditing] = useState<StudyDetail | null>(null)
  const [pause, pausing] = useAction(async (paused: boolean) => {
    await call('research.setPaused', { ...ref, paused })
    detail.reload()
  })
  const [cancel, cancelling] = useAction(async (post: StudyPost) => {
    await call('research.cancelScheduled', { ...ref, opportunityId: post.opportunityId, scheduledAt: post.scheduledAt })
    detail.reload()
  })
  const study = detail.data
  const back = <Button variant="quiet" onClick={onBack} data-testid="research-back">All studies</Button>
  if (detail.error) return <div className="stack"><div>{back}</div><ErrorNote error={detail.error} /></div>
  if (!study) return <Loading what="Loading study" />
  if (editing) {
    return <StudyForm productId={productId} study={editing} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); detail.reload() }} />
  }
  const busy = pausing.busy || cancelling.busy
  const fields = CONTEXT_FIELDS.filter(([key]) => study[key])
  return (
    <div className="stack study-card" data-testid="research-card">
      <div>{back}</div>
      <ObjectHeader
        title={<span translate="no">{study.question}</span>}
        meta={<>
          <StudyStatus study={study} />
          <span><span>New replies</span> · {study.newReplies}</span>
          <span><span>Last update</span> · {formatTime(study.updatedAt)}</span>
        </>}
        actions={<>
          <Button icon={study.paused ? 'play' : 'pause'} disabled={busy} onClick={() => void pause(!study.paused)} data-testid="research-pause">
            {study.paused ? 'Resume' : 'Pause'}
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => setEditing(study)} data-testid="research-edit">Edit study</Button>
        </>}
      />
      <ErrorNote error={pausing.error ?? cancelling.error} />
      {study.paused && <Hint tone="warn">Study paused. No new searches or reply reads will start.</Hint>}
      {study.summaryStale && (
        <Hint tone="warn">{study.summaryVersion !== study.version
          ? 'The question changed. Review the summary against the new wording.'
          : 'The evidence has changed since the last summary.'}</Hint>
      )}
      {study.scheduledPosts.length > 0 && (
        <Card title="Scheduled sends">
          <Hint tone="warn">Pausing the study leaves these sends on the schedule.</Hint>
          {study.scheduledPosts.map((post) => (
            <div className="row study-post" key={post.opportunityId}>
              <Badge tone={STATE_TONE[post.state]}>{post.state === 'ready' ? 'Scheduled' : STATE_LABEL[post.state]}</Badge>
              <strong translate="no">{post.target}</strong>
              <span translate="no">{post.account}</span>
              <span>{formatTime(post.scheduledAt)}</span>
              <ConfirmAction
                key={post.scheduledAt}
                label="Cancel send"
                question="Remove this send from the schedule?"
                confirmLabel="Remove from schedule"
                disabled={busy}
                onConfirm={() => cancel(post)}
                testId="research-cancel-send"
              />
            </div>
          ))}
        </Card>
      )}
      <Card title="Study details">
        {fields.length ? (
          <dl className="study-context">
            {fields.map(([key, label]) => <div key={key}><dt className="muted small">{label}</dt><dd translate="no">{study[key]}</dd></div>)}
          </dl>
        ) : <Hint>Use Edit study to add an audience, place, time period, hypothesis or decision.</Hint>}
      </Card>
      <SearchPanel key={study.version} study={study} onContinue={async () => {
        if (study.stage !== 'summary') {
          await call('research.update', { ...ref, version: study.version, changes: { stage: 'summary' } })
          detail.reload()
        }
        document.getElementById('study-evidence')?.focus()
      }} />
      <QuestionsPanel key={`questions:${study.version}`} study={study} />
      <RepliesPanel key={`replies:${study.version}`} study={study} />
      <div id="study-evidence" tabIndex={-1} className="stack">
        <Sources productId={productId} studyId={studyId} summary={study.stage === 'summary'} />
        <AnalysisPanel study={study} />
      </div>
      {study.history.length > 1 && (
        <Disclosure title="Question history" aside={String(study.history.length)} testId="research-history">
          <ol className="study-history" reversed>
            {study.history.map((entry) => (
              <li key={entry.version} value={entry.version}>
                <div translate="no">{entry.question}</div>
                <span className="muted small">{formatTime(entry.createdAt)}</span>
                {entry.version === study.version && <Badge>Current</Badge>}
              </li>
            ))}
          </ol>
        </Disclosure>
      )}
    </div>
  )
}
