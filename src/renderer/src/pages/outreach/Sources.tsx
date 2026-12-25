// The pages a campaign rests on: what each one says, and the owner's corrections to it.
import { useState } from 'react'
import { FACTS, SOURCE_TYPES, type Finding, type Kept, type SourceType } from '../../../../shared/outreach'
import { usePaging } from '../../list-paging'
import { Badge, Button, Disclosure, Hint } from '../../ui'
import { ShowMore } from '../ShowMore'
import { Checks } from './Checks'
import { directionsOf } from './GroundsCard'
import { FACT_LABEL, SOURCE_LABEL, STANCE_LABEL, STANCE_TONE } from './labels'
import { Choice, Fact, FormBox, OutLink, Text, entries, moment, useDesk } from './parts'

export function Sources({ findings }: { findings: Kept<'finding'>[] }) {
  const [kind, setKind] = useState<SourceType | 'all'>('all')
  const kinds = SOURCE_TYPES.filter((s) => findings.some((f) => f.sourceType === s))
  const paged = usePaging(findings.filter((f) => kind === 'all' || f.sourceType === kind), kind)
  return (
    <>
      {kinds.length > 1 && (
        <div className="row outreach-filter" data-testid="outreach-kinds">
          <Button variant={kind === 'all' ? 'secondary' : 'quiet'} aria-pressed={kind === 'all'} onClick={() => setKind('all')}>All</Button>
          {kinds.map((s) => <Button key={s} variant={kind === s ? 'secondary' : 'quiet'} aria-pressed={kind === s} onClick={() => setKind(s)}>{SOURCE_LABEL[s]}</Button>)}
        </div>
      )}
      <ul className="outreach-lines" data-testid="outreach-findings">{paged.visible.map((f) => <Source key={f.id} f={f} />)}</ul>
      <ShowMore hidden={paged.hidden} total={paged.total} onMore={paged.more} testId="outreach-findings-more" />
    </>
  )
}

function Source({ f }: { f: Kept<'finding'> }) {
  const { run, locked } = useDesk()
  const [mode, setMode] = useState<'edit' | 'exclude' | null>(null)
  const [reason, setReason] = useState('')
  const [form, setForm] = useState<Partial<Finding>>({})
  const stopCorrecting = (): void => { setMode(null); setForm({}) }
  const leaveOut = (): Promise<boolean> => run('outreach.finding', { id: f.id, input: { excluded: reason } })
  return (
    <li className={f.excluded ? 'outreach-out' : undefined}>
      <div className="outreach-grow">
        <SourceHead f={f} />
        {f.summary && <p translate="no" className="outreach-words">{f.summary}</p>}
        <div className="row small">{f.facts.map((x) => <Badge key={x} tone="neutral">{FACT_LABEL[x]}</Badge>)}</div>
        {f.excluded && <Hint><span>Left out:</span> <span translate="no">{f.excluded}</span></Hint>}
        <SourceDetails f={f} />
        {mode === 'edit' && <CorrectForm f={f} form={form} onChange={setForm} onClose={stopCorrecting} />}
        {mode === 'exclude' && <FormBox saveLabel="Leave out" onCancel={() => setMode(null)} disabled={!reason.trim()} onSubmit={leaveOut}><Text label="Why it is left out" value={reason} onChange={setReason} /></FormBox>}
      </div>
      {!locked && mode === null && <SourceActions f={f} onOpen={setMode} />}
    </li>
  )
}

function SourceHead({ f }: { f: Finding }) {
  return (
    <div className="row">
      <strong translate="no"><OutLink href={f.url}>{f.title || f.url}</OutLink></strong>
      <Badge>{SOURCE_LABEL[f.sourceType]}</Badge>
      {f.read !== 'full' && <Badge tone="warn">{f.read === 'partial' ? 'Read in part' : 'Not read'}</Badge>}
      {f.read !== 'unavailable' && <Badge tone={STANCE_TONE[f.stance]}>{STANCE_LABEL[f.stance]}</Badge>}
      {f.corrected && <Badge>Corrected by you</Badge>}
    </div>
  )
}

function SourceDetails({ f }: { f: Finding }) {
  const { view: { campaign } } = useDesk()
  const e = f.estimate
  return (
    <Disclosure title="Details">
      <dl className="kv">
        <Fact label="Who says it">{f.authorRole}</Fact>
        <Fact label="Who it is about">{f.about}</Fact>
        <Fact label="Place">{f.region}</Fact>
        <Fact label="Published">{f.publishedAt}</Fact>
        <Fact label="Task">{f.task}</Fact>
        <Fact label="Difficulty">{f.difficulty}</Fact>
        <Fact label="Used before">{f.before}</Fact>
        <Fact label="What it led to">{f.consequence}</Fact>
        <Fact label="Who pays">{f.payer}</Fact>
        <Fact label="Direction">{directionsOf(f).join(', ')}</Fact>
        <Fact label="Checked" own={false}>{moment(f.checkedAt, campaign.watch.timezone)}</Fact>
        {e && (
          <>
            <Fact label="Number">{e.value}</Fact>
            <Fact label="Unit">{e.unit}</Fact>
            <Fact label="Who measured it and how">{e.basis}</Fact>
            <Fact label="How many were asked">{e.sample}</Fact>
            <Fact label="What it does not show">{e.limits}</Fact>
          </>
        )}
      </dl>
      {e && [e.unit, e.basis, e.sample, e.limits].some((x) => !x.trim()) && <Hint tone="warn">The page does not say everything about this number, so it cannot carry a conclusion.</Hint>}
    </Disclosure>
  )
}

/** What a page tells of a case, field by field, as the owner may correct it. */
const CASE_FIELDS = [['task', 'Task'], ['difficulty', 'Difficulty'], ['before', 'Used before'], ['consequence', 'What it led to'], ['payer', 'Who pays'], ['authorRole', 'Who says it'], ['region', 'Place']] as const

/** `form` holds only what the owner has changed; the rest is shown as it was found. */
function CorrectForm({ f, form, onChange, onClose }: { f: Kept<'finding'>; form: Partial<Finding>; onChange: (next: Partial<Finding>) => void; onClose: () => void }) {
  const { run } = useDesk()
  const v = { ...f, ...form }
  const change = (patch: Partial<Finding>): void => onChange({ ...form, ...patch })
  return (
    <FormBox onCancel={onClose} onSubmit={() => run('outreach.finding', { id: f.id, input: form })}>
      <Text label="What the source says" rows={2} value={v.summary} onChange={(summary) => change({ summary })} />
      <div className="outreach-fields">
        <Choice label="Speaks" value={v.stance} onChange={(stance) => change({ stance })} options={entries(STANCE_LABEL)} />
        <Choice label="Kind of source" value={v.sourceType} onChange={(sourceType) => change({ sourceType })} options={SOURCE_TYPES.map((s) => [s, SOURCE_LABEL[s]])} />
        <Text label="Direction of the offer" value={v.direction} onChange={(direction) => change({ direction })} />
        <Text label="Company or case it is about" value={v.about} onChange={(about) => change({ about })} />
        {CASE_FIELDS.map(([key, label]) => <Text key={key} label={label} value={v[key]} onChange={(value) => change({ [key]: value })} />)}
      </div>
      <Checks legend="What it shows" options={FACTS} labels={FACT_LABEL} chosen={v.facts} onChange={(facts) => change({ facts })} />
    </FormBox>
  )
}

function SourceActions({ f, onOpen }: { f: Kept<'finding'>; onOpen: (mode: 'edit' | 'exclude') => void }) {
  const { run, busy } = useDesk()
  const bringBack = (): void => void run('outreach.finding', { id: f.id, input: { excluded: null } })
  return (
    <div className="row">
      <Button variant="quiet" disabled={busy} onClick={() => onOpen('edit')}>Correct</Button>
      {f.excluded
        ? <Button variant="quiet" disabled={busy} onClick={bringBack}>Bring back</Button>
        : <Button variant="quiet" disabled={busy} onClick={() => onOpen('exclude')}>Leave out</Button>}
    </div>
  )
}
