import { useState } from 'react'
import { CORRECTABLE_FIELDS, EVIDENCE_FIELDS, EVIDENCE_LIMITS, type ConclusionSnapshot, type CorrectableField, type Evidence, type EvidenceCorrections, type EvidenceOrigin } from '../../../../shared/research'
import type { Id } from '../../../../shared/types'
import { getLocaleTag } from '../../i18n'
import { call, useAction, useQuery } from '../../hooks'
import { Badge, Button, Card, Disclosure, ErrorNote, Field, Hint, Loading, formatTime } from '../../ui'
import { AddressLink } from '../AddressLink'

const ORIGIN_LABELS: Record<EvidenceOrigin, string> = {
  web_search: 'Web search', community: 'Chosen community', reply: 'Reply to your question', owner_link: 'Link you added'
}

const FIELD_LABELS: Record<CorrectableField, string> = {
  summary: 'Summary', relevance: 'Why included', region: 'Region', situation: 'Situation', difficulty: 'Difficulty',
  action: 'Action', outcome: 'Outcome', spending: 'Spending', quote: 'Key quote'
}

const LIMITS: Record<CorrectableField, number> = {
  summary: EVIDENCE_LIMITS.summary, relevance: EVIDENCE_LIMITS.field, region: EVIDENCE_LIMITS.region, quote: EVIDENCE_LIMITS.quote,
  situation: EVIDENCE_LIMITS.field, difficulty: EVIDENCE_LIMITS.field, action: EVIDENCE_LIMITS.field, outcome: EVIDENCE_LIMITS.field, spending: EVIDENCE_LIMITS.field
}

export interface SourceActions {
  busy: boolean
  onInclude: (item: Evidence, included: boolean) => void
  onCorrect: (item: Evidence, changes: EvidenceCorrections) => Promise<boolean>
}

/** The sources of a study with the owner's curation. Loaded apart from the card, so a press here does not redraw the study. */
export function Sources({ productId, studyId, summary }: { productId: Id; studyId: Id; summary?: boolean }) {
  const ref = { productId, studyId }
  const view = useQuery('research.evidence', ref, ['research'])
  const [include, including] = useAction(async (item: Evidence, included: boolean) => {
    await call('research.evidence.setIncluded', { ...ref, evidenceId: item.id, included })
    view.reload()
  })
  const [correct, correcting] = useAction(async (item: Evidence, changes: EvidenceCorrections) => {
    await call('research.evidence.correct', { ...ref, evidenceId: item.id, changes })
    view.reload()
    return true
  })
  if (view.error) return <ErrorNote error={view.error} />
  if (!view.data) return <Loading what="Loading sources" />
  return (
    <>
      <ErrorNote error={including.error ?? correcting.error} />
      {summary && <ConclusionSources items={view.data.items} />}
      <SourceList
        items={view.data.items}
        busy={including.busy || correcting.busy}
        onInclude={(item, included) => void include(item, included)}
        onCorrect={async (item, changes) => (await correct(item, changes)) === true}
      />
      <Conclusions conclusions={view.data.conclusions} />
    </>
  )
}

/** Handoff to the summary stage, including when a search found nothing or could not finish. */
export function ConclusionSources({ items }: { items: Evidence[] }) {
  const usable = items.filter((item) => item.counts)
  return (
    <Card title="Conclusions">
      {usable.length ? <>
        <Hint>Only included stories with verifiable originals can support a new conclusion.</Hint>
        <ul className="study-history" data-testid="research-conclusion-sources">
          {usable.map((item) => (
            <li key={item.id}><span translate="no">{item.summary}</span>{' '}<AddressLink url={item.url}>Open the original</AddressLink></li>
          ))}
        </ul>
      </> : <Hint>No verifiable stories included yet. There is too little evidence to draw a conclusion.</Hint>}
    </Card>
  )
}

export function SourceList({ items, ...actions }: { items: Evidence[] } & SourceActions) {
  const [region, setRegion] = useState('*')
  const regions = [...new Set(items.map((item) => item.region))].sort()
  const selected = regions.includes(region) ? region : '*'
  const visible = selected === '*' ? items : items.filter((item) => item.region === selected)
  const gone = visible.filter((item) => item.source === 'unverifiable').length
  const excluded = visible.filter((item) => !item.included).length
  const counted = visible.filter((item) => item.counts).length
  return (
    <Card title="Sources">
      {items.length === 0 ? (
        <Hint>No sources yet. They appear here after a search or when replies arrive.</Hint>
      ) : (
        <>
          {selected !== '*' && <Hint>Counts reflect this region. Filtering does not change which stories support conclusions.</Hint>}
          <div className="row muted small source-counts" data-testid="research-source-counts">
            <span>{counted} <span>used in conclusions</span></span>
            <span>{excluded} <span>excluded by you</span></span>
            <span>{gone} <span>no longer verifiable</span></span>
          </div>
          <div className="source-region">
            <Field label="Filter by region">
              <select className="input" data-testid="research-region" value={selected} onChange={(event) => setRegion(event.target.value)}>
                <option value="*">All regions</option>
                {regions.map((name) => name
                  ? <option key={name} value={name} translate="no">{name}</option>
                  : <option key="" value="">Region unknown</option>)}
              </select>
            </Field>
          </div>
          <ul className="source-list" data-testid="research-sources">
            {visible.map((item) => <SourceRow key={item.id} item={item} {...actions} />)}
          </ul>
          <Hint>Only the summary, these fields, one short quote and the link are stored. Full text, children's names, contacts and exact birth dates are never kept.</Hint>
        </>
      )}
    </Card>
  )
}

function publicationDate(value: string): string {
  return value.length === 10
    ? new Date(value).toLocaleDateString(getLocaleTag(), { dateStyle: 'medium', timeZone: 'UTC' })
    : formatTime(value)
}

function SourceRow({ item, busy, onInclude, onCorrect }: { item: Evidence } & SourceActions) {
  const [editing, setEditing] = useState(false)
  const gone = item.source === 'unverifiable'
  return (
    <li className={`source-row${item.counts ? '' : ' source-out'}`} data-testid="research-source">
      <div className="row source-top">
        <Badge tone="info">{ORIGIN_LABELS[item.origin]}</Badge>
        <strong translate="no">{item.title || item.summary}</strong>
        {gone && <Badge tone="warn">Original deleted · no longer verifiable</Badge>}
        {!item.included && <Badge>Excluded by you</Badge>}
        {item.corrected.length > 0 && <Badge tone="good">Corrected by you</Badge>}
        <span className="source-actions">
          {item.included
            ? <Button variant="quiet" disabled={busy} onClick={() => onInclude(item, false)} data-testid="research-source-exclude">Exclude</Button>
            : <Button variant="quiet" disabled={busy} onClick={() => onInclude(item, true)} data-testid="research-source-restore">Restore</Button>}
        </span>
      </div>
      <div className="muted small">
        {item.region ? <span translate="no">{item.region}</span> : <span>Region unknown</span>}
        {' · '}
        {item.publishedAt ? publicationDate(item.publishedAt) : <span>Date unknown</span>}
        {item.channel && <>{' · '}<span translate="no">{item.channel}</span></>}
      </div>
      {gone && <Hint tone="warn">Not used in new conclusions. Earlier conclusions are unchanged.</Hint>}
      {editing ? (
        <CorrectionForm item={item} busy={busy} onCancel={() => setEditing(false)} onSave={async (changes) => { if (await onCorrect(item, changes)) setEditing(false) }} />
      ) : (
        <Disclosure title="Details" testId="research-source-details">
          <p translate="no">{item.summary}</p>
          {item.relevance && <p><strong>Why included</strong>: <span translate="no">{item.relevance}</span></p>}
          {item.quote && <p className="source-quote"><span translate="no">“{item.quote}”</span> <span className="muted small">key quote, personal data removed</span></p>}
          <dl className="study-context">
            {EVIDENCE_FIELDS.map((field) => (
              <div key={field}>
                <dt className="muted small">{FIELD_LABELS[field]}</dt>
                <dd>{item[field] ? <span translate="no">{item[field]}</span> : <span className="muted">Not stated</span>}</dd>
              </div>
            ))}
          </dl>
          <div className="row source-foot">
            <AddressLink url={item.url} testId="research-source-link">Open the original</AddressLink>
            <Button variant="quiet" disabled={busy} onClick={() => setEditing(true)} data-testid="research-source-correct">Correct</Button>
          </div>
        </Disclosure>
      )}
    </li>
  )
}

export function CorrectionForm({ item, busy, onCancel, onSave }: { item: Evidence; busy: boolean; onCancel: () => void; onSave: (changes: EvidenceCorrections) => Promise<void> }) {
  const [changes, setChanges] = useState<EvidenceCorrections>({})
  const value = (field: CorrectableField): string => (changes[field] === undefined || changes[field] === null ? item[field] : (changes[field] as string))
  const undo = Object.fromEntries(item.corrected.map((field) => [field, null])) as EvidenceCorrections
  return (
    <form className="source-form" onSubmit={(event) => { event.preventDefault(); if (!busy) void onSave(changes) }} data-testid="research-source-form">
      <div className="study-fields">
        {CORRECTABLE_FIELDS.map((field) => (
          <Field key={field} label={FIELD_LABELS[field]}>
            {field === 'summary'
              ? <textarea className="input" rows={3} maxLength={LIMITS[field]} value={value(field)} disabled={busy} onChange={(event) => setChanges({ ...changes, [field]: event.target.value })} />
              : <input className="input" name={field} maxLength={LIMITS[field]} value={value(field)} disabled={busy} onChange={(event) => setChanges({ ...changes, [field]: event.target.value })} />}
          </Field>
        ))}
      </div>
      <Hint>Your corrections stay when the search runs again. Names of children, contacts and exact dates are removed from them too.</Hint>
      <div className="row study-form-actions">
        {item.corrected.length > 0 && <Button variant="quiet" disabled={busy} onClick={() => void onSave(undo)} data-testid="research-source-undo">Undo my corrections</Button>}
        <Button onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy || !value('summary').trim()} data-testid="research-source-save">Save corrections</Button>
      </div>
    </form>
  )
}

export function Conclusions({ conclusions }: { conclusions: ConclusionSnapshot[] }) {
  if (!conclusions.length) return null
  return (
    <Disclosure title="Earlier conclusions" aside={String(conclusions.length)} testId="research-conclusions">
      <Hint>Each conclusion is kept as it was made, with the sources it stood on then.</Hint>
      <ol className="study-history">
        {conclusions.map((snapshot) => (
          <li key={snapshot.id}>
            <div translate="no">{snapshot.text}</div>
            <span className="muted small">{formatTime(snapshot.createdAt)} · {snapshot.evidence.length} <span>sources</span></span>
          </li>
        ))}
      </ol>
    </Disclosure>
  )
}
