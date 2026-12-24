import { useState } from 'react'
import { FACTS, SOURCE_TYPES, type Finding, type Kept, type ResearchBasis, type SourceType, type Stance } from '../../../../shared/outreach'
import { usePaging } from '../../list-paging'
import { outreachHref } from '../../route'
import { Badge, Button, Card, Disclosure, EmptyState, Hint, IconButton } from '../../ui'
import { ShowMore } from '../ShowMore'
import { FACT_LABEL, SOURCE_LABEL, STANCE_LABEL, STANCE_TONE } from './labels'
import { Choice, Fact, FormBox, Note, OutLink, Text, entries, moment, useDesk } from './parts'

/** Everything a study gave the campaign: the question, what it took for granted, and what it concluded. */
function Basis({ of, title }: { of: ResearchBasis; title: string }) {
  return (
    <div>
      <strong>{title}</strong>
      <dl className="kv outreach-kv-wide">
        <Fact label="Version" own={false}>{of.version}</Fact><Fact label="Question">{of.question}</Fact><Fact label="Assumptions">{of.assumptions.length > 0 && <ul>{of.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>}</Fact><Fact label="Conclusion">{of.conclusion && <span className="outreach-words">{of.conclusion}</span>}</Fact>
      </dl>
    </div>
  )
}

/** A finding speaks about its own direction and about every other one the same page was found for. */
const saysAbout = (f: Finding, direction: string): Stance | null => (f.direction === direction ? f.stance : f.also?.find((a) => a.direction === direction)?.stance ?? null)
const EMPTY_QUERY = { direction: '', question: '', query: '', sourceTypes: [] as SourceType[] }

export function MarketTab() {
  const { view, run, idle, locked, busy } = useDesk()
  const { queries, findings, researchNow, campaign } = view
  const [adding, setAdding] = useState<'query' | 'link' | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [query, setQuery] = useState(EMPTY_QUERY)
  const history = campaign.researchHistory ?? [], zone = campaign.watch.timezone
  const [link, setLink] = useState({ url: '', direction: '' })
  const left = queries.filter((q) => q.status !== 'done')
  const good = findings.filter((f) => !f.excluded && f.read !== 'unavailable')
  const directions = [...new Set(good.flatMap((f) => [f.direction, ...(f.also ?? []).map((a) => a.direction)]).filter(Boolean))]
  const unread = findings.filter((f) => !f.excluded && f.read !== 'full').length
  return (
    <>
      {researchNow && !locked && (
        <Note tone="warn" actions={<><Button disabled={busy} onClick={() => void run('outreach.research', { choice: 'accept' })}>Take the new version</Button><Button disabled={busy} onClick={() => void run('outreach.research', { choice: 'keep' })}>Keep the old version</Button></>}>
          The study has changed since this campaign took its conclusion. Letters that were sent keep what they were based on.
          <Disclosure title="Compare the versions"><div className="outreach-two">{campaign.research && <Basis of={campaign.research} title="In the campaign" />}<Basis of={researchNow} title="In the study now" /></div></Disclosure>
        </Note>
      )}
      {campaign.research && (
        <Disclosure title="The study the campaign rests on" aside={String(history.length + 1)} testId="outreach-basis">
          <Basis of={campaign.research} title="Now" />
          {[...history].reverse().map((b, i) => <Disclosure key={`${b.takenAt}-${i}`} title={`Version ${b.version}`} aside={moment(b.takenAt, zone)}><Basis of={b} title="Earlier" /><Hint><span>What was found and sent before this day rests on it:</span> <span>{moment(b.replacedAt, zone)}</span></Hint></Disclosure>)}
        </Disclosure>
      )}
      {queries.length === 0 && findings.length === 0 && adding === null ? (
        <EmptyState
          title="The market is not studied yet" art="list"
          action={!locked && <><Button variant="primary" disabled={idle} onClick={() => void run('outreach.plan')} data-testid="outreach-plan">Plan the search</Button><Button onClick={() => (window.location.hash = outreachHref(campaign.id, 'import'))}>Link sent letters</Button></>}
        >
          The AI proposes what to look for, and you see the plan before anything is searched. If the letters are sent already, this step can be left out.
        </EmptyState>
      ) : (
        <Card
          title="Plan of the search"
          actions={!locked && (
            <>
              <Button disabled={idle} onClick={() => void run('outreach.plan')}>Plan again</Button>
              <Button onClick={() => { setQuery(EMPTY_QUERY); setEditing(null); setAdding('query') }}>Add a query</Button>
              <Button variant={left.length ? 'primary' : 'ghost'} disabled={idle || left.length === 0} onClick={() => void run('outreach.search', {})} data-testid="outreach-search">{left.length ? `Search: ${left.length}` : 'Everything is searched'}</Button>
            </>
          )}
        >
          {adding === 'query' && (
            <FormBox onCancel={() => setAdding(null)} disabled={!query.query.trim()} onSubmit={() => run('outreach.record.save', { kind: 'query', id: editing, companyId: null, input: query })}>
              <Text label="Query" value={query.query} onChange={(v) => setQuery({ ...query, query: v })} />
              <div className="outreach-fields"><Text label="Direction of the offer" value={query.direction} onChange={(direction) => setQuery({ ...query, direction })} /><Text label="What it should tell" value={query.question} onChange={(question) => setQuery({ ...query, question })} /></div>
              <fieldset className="outreach-checks"><legend>Kinds of source to look for</legend>{SOURCE_TYPES.map((s) => <label key={s}><input type="checkbox" checked={query.sourceTypes.includes(s)} onChange={(e) => setQuery({ ...query, sourceTypes: e.target.checked ? [...query.sourceTypes, s] : query.sourceTypes.filter((x) => x !== s) })} /> <span>{SOURCE_LABEL[s]}</span></label>)}</fieldset>
            </FormBox>
          )}
          <ul className="outreach-lines" data-testid="outreach-queries">
            {queries.map((q) => (
              <li key={q.id}>
                <div><strong translate="no">{q.query}</strong><div className="muted small" translate="no">{[q.direction, q.question].filter(Boolean).join(' · ')}</div><div className="muted small">{q.sourceTypes.map((s, i) => <span key={s}>{i > 0 && ' · '}<span>{SOURCE_LABEL[s]}</span></span>)}{q.checkedAt && <span>{q.sourceTypes.length > 0 && ' · '}<span>Searched</span> <span>{moment(q.checkedAt, zone)}</span></span>}</div>{q.error && <Hint tone="warn">{q.error}</Hint>}</div>
                <div className="row">
                  <Badge tone={q.status === 'done' ? 'good' : q.status === 'failed' ? 'bad' : 'neutral'}>{q.status === 'done' ? `Found: ${q.found}` : q.status === 'failed' ? 'Failed' : q.status === 'running' ? 'Reading' : 'Waiting'}</Badge>
                  {!locked && q.status !== 'waiting' && <Button disabled={idle} onClick={() => void run('outreach.search', { queryIds: [q.id] })}>Repeat</Button>}
                  {!locked && <Button variant="quiet" disabled={idle} onClick={() => { setQuery({ direction: q.direction, question: q.question, query: q.query, sourceTypes: q.sourceTypes }); setEditing(q.id); setAdding('query') }}>Edit</Button>}
                  {!locked && <IconButton icon="close" label="Remove the query" disabled={idle} onClick={() => void run('outreach.record.remove', { kind: 'query', id: q.id })} />}
                </div>
              </li>
            ))}
          </ul>
          <Hint>Only open pages are read, and only a part of what exists: a search that finds nothing proves nothing.</Hint>
          <Hint>The search publishes nothing and sends nothing. What is private about your offer is not told to it.</Hint>
        </Card>
      )}
      {directions.length > 0 && (
        <Card title="Where there are grounds for a test">
          <div className="outreach-cards">
            {directions.map((d) => {
              const of = (s: Stance) => good.filter((f) => saysAbout(f, d) === s), cases = (s: Stance): number => new Set(of(s).map((f) => f.about.toLowerCase() || f.url)).size
              const apart = (['for', 'against', 'unclear'] as const).flatMap(of).filter((f) => !f.about.trim()).length
              return (
                <section key={d}>
                  <h4 translate="no">{d}</h4>
                  {([['for', 'Arguments for'], ['against', 'Arguments against'], ['unclear', 'Unclear']] as const).map(([s, label]) => (of(s).length === 0 ? <dl key={s} className="kv outreach-kv-short"><dt>{label}</dt><dd>0</dd></dl> : (
                    <Disclosure key={s} title={label} aside={String(cases(s))}><ul>{of(s).map((f) => <li key={f.id}><OutLink href={f.url}><span translate="no">{f.title || f.url}</span></OutLink> <span translate="no" className="muted small">{f.summary}</span></li>)}</ul></Disclosure>
                  )))}
                  {apart > 0 && <Hint tone="warn">Some pages do not say whom they are about. They are counted one by one, and two of them may tell of the same case.</Hint>}
                </section>
              )
            })}
          </div>
          <Hint>Companies and cases are counted, not pages. The numbers describe what was found, not the size of the market.</Hint>
        </Card>
      )}
      {(findings.length > 0 || adding === 'link') && (
        <Card title="Sources" actions={!locked && <Button onClick={() => setAdding('link')} data-testid="outreach-add-link">Add a link</Button>}>
          {adding === 'link' && (
            <FormBox saveLabel="Read the page" onCancel={() => setAdding(null)} disabled={idle || !link.url.trim()} onSubmit={() => run('outreach.link', { input: link })}>
              <Text label="Address of the page" type="url" value={link.url} onChange={(url) => setLink({ ...link, url })} />
              <Text label="Direction of the offer" value={link.direction} onChange={(direction) => setLink({ ...link, direction })} />
            </FormBox>
          )}
          {unread > 0 && <Hint tone="warn">Some pages were read in part or did not open. They are marked and are not taken for a "no".</Hint>}
          <Sources findings={findings} />
        </Card>
      )}
      {findings.length === 0 && queries.length > 0 && !locked && <div><Button onClick={() => setAdding('link')}>Add a link</Button></div>}
    </>
  )
}

function Sources({ findings }: { findings: Kept<'finding'>[] }) {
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
  const { view, run, busy, locked } = useDesk()
  const [mode, setMode] = useState<'edit' | 'exclude' | null>(null)
  const [reason, setReason] = useState('')
  const [form, setForm] = useState<Partial<Finding>>({})
  const v = { ...f, ...form }
  return (
    <li className={f.excluded ? 'outreach-out' : undefined}>
      <div className="outreach-grow">
        <div className="row"><strong translate="no"><OutLink href={f.url}>{f.title || f.url}</OutLink></strong><Badge>{SOURCE_LABEL[f.sourceType]}</Badge>{f.read !== 'full' && <Badge tone="warn">{f.read === 'partial' ? 'Read in part' : 'Not read'}</Badge>}{f.read !== 'unavailable' && <Badge tone={STANCE_TONE[f.stance]}>{STANCE_LABEL[f.stance]}</Badge>}{f.corrected && <Badge>Corrected by you</Badge>}</div>
        {f.summary && <p translate="no" className="outreach-words">{f.summary}</p>}
        <div className="row small">{f.facts.map((x) => <Badge key={x} tone="neutral">{FACT_LABEL[x]}</Badge>)}</div>
        {f.excluded && <Hint><span>Left out:</span> <span translate="no">{f.excluded}</span></Hint>}
        <Disclosure title="Details">
          <dl className="kv">
            <Fact label="Who says it">{f.authorRole}</Fact><Fact label="Who it is about">{f.about}</Fact><Fact label="Place">{f.region}</Fact><Fact label="Published">{f.publishedAt}</Fact><Fact label="Task">{f.task}</Fact><Fact label="Difficulty">{f.difficulty}</Fact><Fact label="Used before">{f.before}</Fact><Fact label="What it led to">{f.consequence}</Fact><Fact label="Who pays">{f.payer}</Fact><Fact label="Direction">{[f.direction, ...(f.also ?? []).map((a) => a.direction)].filter(Boolean).join(', ')}</Fact><Fact label="Checked" own={false}>{moment(f.checkedAt, view.campaign.watch.timezone)}</Fact>
            {f.estimate && <><Fact label="Number">{f.estimate.value}</Fact><Fact label="Unit">{f.estimate.unit}</Fact><Fact label="Who measured it and how">{f.estimate.basis}</Fact><Fact label="How many were asked">{f.estimate.sample}</Fact><Fact label="What it does not show">{f.estimate.limits}</Fact></>}
          </dl>
          {f.estimate && [f.estimate.unit, f.estimate.basis, f.estimate.sample, f.estimate.limits].some((x) => !x.trim()) && <Hint tone="warn">The page does not say everything about this number, so it cannot carry a conclusion.</Hint>}
        </Disclosure>
        {mode === 'edit' && (
          <FormBox onCancel={() => { setMode(null); setForm({}) }} onSubmit={() => run('outreach.finding', { id: f.id, input: form })}>
            <Text label="What the source says" rows={2} value={v.summary} onChange={(summary) => setForm({ ...form, summary })} />
            <div className="outreach-fields">
              <Choice label="Speaks" value={v.stance} onChange={(stance) => setForm({ ...form, stance })} options={entries(STANCE_LABEL)} />
              <Choice label="Kind of source" value={v.sourceType} onChange={(sourceType) => setForm({ ...form, sourceType })} options={SOURCE_TYPES.map((s) => [s, SOURCE_LABEL[s]])} />
              <Text label="Direction of the offer" value={v.direction} onChange={(direction) => setForm({ ...form, direction })} />
              <Text label="Company or case it is about" value={v.about} onChange={(about) => setForm({ ...form, about })} />
              {([['task', 'Task'], ['difficulty', 'Difficulty'], ['before', 'Used before'], ['consequence', 'What it led to'], ['payer', 'Who pays'], ['authorRole', 'Who says it'], ['region', 'Place']] as const).map(([key, label]) => <Text key={key} label={label} value={v[key]} onChange={(value) => setForm({ ...form, [key]: value })} />)}
            </div>
            <fieldset className="outreach-checks"><legend>What it shows</legend>{FACTS.map((x) => <label key={x}><input type="checkbox" checked={v.facts.includes(x)} onChange={(e) => setForm({ ...form, facts: e.target.checked ? [...v.facts, x] : v.facts.filter((y) => y !== x) })} /> <span>{FACT_LABEL[x]}</span></label>)}</fieldset>
          </FormBox>
        )}
        {mode === 'exclude' && <FormBox saveLabel="Leave out" onCancel={() => setMode(null)} disabled={!reason.trim()} onSubmit={() => run('outreach.finding', { id: f.id, input: { excluded: reason } })}><Text label="Why it is left out" value={reason} onChange={setReason} /></FormBox>}
      </div>
      {!locked && mode === null && (
        <div className="row">
          <Button variant="quiet" disabled={busy} onClick={() => setMode('edit')}>Correct</Button>
          {f.excluded ? <Button variant="quiet" disabled={busy} onClick={() => void run('outreach.finding', { id: f.id, input: { excluded: null } })}>Bring back</Button> : <Button variant="quiet" disabled={busy} onClick={() => setMode('exclude')}>Leave out</Button>}
        </div>
      )}
    </li>
  )
}
