// What is looked for in the open pages: the queries of a campaign, each with what became of it.
import { SOURCE_TYPES, type Kept, type Query } from '../../../../shared/outreach'
import type { Tone } from '../../tone'
import { Badge, Button, Card, Hint, IconButton } from '../../ui'
import { Checks } from './Checks'
import { SOURCE_LABEL } from './labels'
import { FormBox, Text, moment, useDesk } from './parts'

/** A query while the owner writes it; `id` is empty for a new one. */
export interface QueryDraft { id: string | null; data: Pick<Query, 'direction' | 'question' | 'query' | 'sourceTypes'> }
export const NEW_QUERY: QueryDraft = { id: null, data: { direction: '', question: '', query: '', sourceTypes: [] } }

/** `draft` is the query being written, null while the form is closed. */
export function SearchPlan({ draft, onOpen, onChange, onClose }: { draft: QueryDraft | null; onOpen: (draft: QueryDraft) => void; onChange: (next: QueryDraft) => void; onClose: () => void }) {
  const { view: { queries }, locked } = useDesk()
  return (
    <Card title="Plan of the search" actions={!locked && <PlanActions onAdd={() => onOpen(NEW_QUERY)} />}>
      {draft && <QueryForm draft={draft} onChange={onChange} onClose={onClose} />}
      <ul className="outreach-lines" data-testid="outreach-queries">{queries.map((q) => <QueryLine key={q.id} q={q} onOpen={onOpen} />)}</ul>
      <Hint>Only open pages are read, and only a part of what exists: a search that finds nothing proves nothing.</Hint>
      <Hint>The search publishes nothing and sends nothing. What is private about your offer is not told to it.</Hint>
    </Card>
  )
}

function PlanActions({ onAdd }: { onAdd: () => void }) {
  const { view: { queries }, run, idle } = useDesk()
  const left = queries.filter((q) => q.status !== 'done').length
  return (
    <>
      <Button disabled={idle} onClick={() => void run('outreach.plan')}>Plan again</Button>
      <Button onClick={onAdd}>Add a query</Button>
      <Button variant={left ? 'primary' : 'ghost'} disabled={idle || left === 0} onClick={() => void run('outreach.search', {})} data-testid="outreach-search">{left ? `Search: ${left}` : 'Everything is searched'}</Button>
    </>
  )
}

function QueryForm({ draft: { id, data }, onChange, onClose }: { draft: QueryDraft; onChange: (next: QueryDraft) => void; onClose: () => void }) {
  const { run } = useDesk()
  const change = (patch: Partial<QueryDraft['data']>): void => onChange({ id, data: { ...data, ...patch } })
  return (
    <FormBox onCancel={onClose} disabled={!data.query.trim()} onSubmit={() => run('outreach.record.save', { kind: 'query', id, companyId: null, input: data })}>
      <Text label="Query" value={data.query} onChange={(query) => change({ query })} />
      <div className="outreach-fields">
        <Text label="Direction of the offer" value={data.direction} onChange={(direction) => change({ direction })} />
        <Text label="What it should tell" value={data.question} onChange={(question) => change({ question })} />
      </div>
      <Checks legend="Kinds of source to look for" options={SOURCE_TYPES} labels={SOURCE_LABEL} chosen={data.sourceTypes} onChange={(sourceTypes) => change({ sourceTypes })} />
    </FormBox>
  )
}

const QUERY_TONE: Record<Query['status'], Tone> = { done: 'good', failed: 'bad', running: 'neutral', waiting: 'neutral' }
const QUERY_STATE: Record<Exclude<Query['status'], 'done'>, string> = { failed: 'Failed', running: 'Reading', waiting: 'Waiting' }

function QueryLine({ q, onOpen }: { q: Kept<'query'>; onOpen: (draft: QueryDraft) => void }) {
  const { run, idle, locked } = useDesk()
  const { direction, question, query, sourceTypes } = q
  const draft: QueryDraft = { id: q.id, data: { direction, question, query, sourceTypes } }
  return (
    <li>
      <QueryWords q={q} />
      <div className="row">
        <Badge tone={QUERY_TONE[q.status]}>{q.status === 'done' ? `Found: ${q.found}` : QUERY_STATE[q.status]}</Badge>
        {!locked && q.status !== 'waiting' && <Button disabled={idle} onClick={() => void run('outreach.search', { queryIds: [q.id] })}>Repeat</Button>}
        {!locked && <Button variant="quiet" disabled={idle} onClick={() => onOpen(draft)}>Edit</Button>}
        {!locked && <IconButton icon="close" label="Remove the query" disabled={idle} onClick={() => void run('outreach.record.remove', { kind: 'query', id: q.id })} />}
      </div>
    </li>
  )
}

function QueryWords({ q }: { q: Kept<'query'> }) {
  const { view: { campaign } } = useDesk()
  return (
    <div>
      <strong translate="no">{q.query}</strong>
      <div className="muted small" translate="no">{[q.direction, q.question].filter(Boolean).join(' · ')}</div>
      <div className="muted small">
        {q.sourceTypes.map((s, i) => <span key={s}>{i > 0 && ' · '}<span>{SOURCE_LABEL[s]}</span></span>)}
        {q.checkedAt && <span>{q.sourceTypes.length > 0 && ' · '}<span>Searched</span> <span>{moment(q.checkedAt, campaign.watch.timezone)}</span></span>}
      </div>
      {q.error && <Hint tone="warn">{q.error}</Hint>}
    </div>
  )
}
