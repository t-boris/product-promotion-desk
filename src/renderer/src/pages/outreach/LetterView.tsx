// One letter of a campaign: whom it goes to, its text, its draft in Gmail, what confirms its statements, and its versions.
import { useState } from 'react'
import type { Company, DraftState, Letter, LetterFact, LetterVersion } from '../../../../shared/outreach'
import { difference, letterEnd } from '../../../../shared/outreach-letters'
import { call, useAction } from '../../hooks'
import { Badge, Button, ConfirmAction, Disclosure, ErrorNote, Hint } from '../../ui'
import { ORIGIN_LABEL, PROBLEM_LABEL } from './labels'
import { FormBox, Note, Text, moment, useDesk } from './parts'

/** The version of a letter that stands now. */
export const latest = (l: Letter): LetterVersion => l.versions.at(-1)!

export function LetterView({ l }: { l: Letter }) {
  const { view: { brand }, locked } = useDesk()
  const last = latest(l)
  const [form, setForm] = useState<LetterText | null>(null)
  return (
    <article className="outreach-letter" data-testid="outreach-letter">
      <LetterHead l={l} />
      <LetterDraft l={l} />
      {form ? <LetterForm l={l} form={form} onChange={setForm} onClose={() => setForm(null)} /> : <div className="outreach-body" translate="no"><Marked body={last.body} marks={l.problems.map((p) => p.text)} /></div>}
      {l.problems.length > 0 && <LetterProblems problems={l.problems} />}
      {l.problems.some((p) => p.code === 'postal_missing' || p.code === 'opt_out_missing') && !form && <Hint><span>Will stand at the end:</span> <span translate="no" className="outreach-words">{letterEnd(brand)}</span></Hint>}
      {!locked && !isSent(l) && !form && <LetterActions l={l} onEdit={() => setForm({ subject: last.subject, body: last.body })} />}
      <LetterFacts l={l} />
      <LetterGrounds reasons={l.reasons} />
      <LetterVersions l={l} />
    </article>
  )
}

type LetterText = Pick<LetterVersion, 'subject' | 'body'>
const isSent = (l: Letter): boolean => l.draft?.state === 'sent'

/** The name and the address of the person the letter is written to. */
function recipientOf(companies: Company[], l: Letter): string {
  const contact = companies.find((c) => c.id === l.companyId)?.contacts.find((p) => p.id === l.contactId)
  return [contact?.name, contact?.email].filter(Boolean).join(' · ')
}

function LetterHead({ l }: { l: Letter }) {
  const { view: { mailbox, brand, companies } } = useDesk()
  const last = latest(l), from = mailbox.alias || mailbox.connected
  return (
    <>
      <dl className="kv">
        <dt>From</dt><dd translate="no">{from || brand.sender || '—'}</dd>
        <dt>To</dt><dd translate="no">{recipientOf(companies, l)}</dd>
        <dt>Subject</dt><dd translate="no"><strong>{last.subject}</strong></dd>
        <dt>Version of the offer</dt><dd>{last.offerVersion ?? <span className="muted">Not known</span>}</dd>
      </dl>
      {mailbox.state === 'connected' && brand.sender && brand.sender !== from && <Note tone="warn"><span>The draft goes out from the connected mailbox, not from the address on the card of the brand:</span> <span translate="no">{brand.sender}</span></Note>}
    </>
  )
}

// ───────────────────────────── the draft in Gmail ─────────────────────────────

type DiffLine = ReturnType<typeof difference>[number]
type Resolve = (decision: 'gmail' | 'mine' | 'gone') => Promise<void>
const DIFF_SIGN: Record<DiffLine['kind'], string> = { same: '  ', mine: '− ', other: '+ ' }
const DRAFT_TROUBLE: Partial<Record<DraftState, string>> = {
  missing: 'The draft is no longer in Gmail. It is not brought back without your word.',
  unknown: 'The connection broke while the draft was written. Next time it is looked for in Gmail first, so there are no two.',
  failed: 'The draft was not saved. It can be saved again.'
}

function Diff({ lines }: { lines: DiffLine[] }) {
  return <pre className="outreach-diff" translate="no">{lines.map((x, i) => <span key={i} className={x.kind}>{DIFF_SIGN[x.kind]}{x.text}{'\n'}</span>)}</pre>
}

/** What became of the draft in Gmail, and the owner's word on it when it is not what was written. */
function LetterDraft({ l }: { l: Letter }) {
  const { campaign, run, idle } = useDesk()
  const [compared, setCompared] = useState<{ found: boolean; subject: string; lines: DiffLine[] } | null>(null)
  const [compare, comparing] = useAction(async () => setCompared(await call('outreach.drafts.compare', { ...campaign, id: l.id })))
  const resolve: Resolve = (decision) => run('outreach.drafts.resolve', { id: l.id, decision }).then(() => setCompared(null))
  const state = l.draft?.state, trouble = state && DRAFT_TROUBLE[state]
  return (
    <>
      {state === 'conflict' && <DraftConflict approved={Boolean(latest(l).approvedAt)} comparing={comparing.busy} onCompare={() => void compare()} onResolve={resolve} />}
      {trouble && <Note tone="warn" actions={state === 'missing' && <Button disabled={idle} onClick={() => void resolve('gone')}>Write a new draft next time</Button>}>{trouble}</Note>}
      <ErrorNote error={comparing.error} />
      {compared && (compared.found ? <Diff lines={compared.lines} /> : <Hint>The draft is no longer in Gmail.</Hint>)}
      {compared?.found && <Hint>Minus: the text here. Plus: the text in Gmail.</Hint>}
    </>
  )
}

function DraftConflict({ approved, comparing, onCompare, onResolve }: { approved: boolean; comparing: boolean; onCompare: () => void; onResolve: Resolve }) {
  const { idle } = useDesk()
  const actions = (
    <>
      <Button disabled={comparing || idle} onClick={onCompare} data-testid="outreach-compare">Compare</Button>
      <Button disabled={idle} onClick={() => void onResolve('gmail')}>Keep the text of Gmail</Button>
      <Button disabled={idle || !approved} title={approved ? undefined : 'Approve this version first'} onClick={() => void onResolve('mine')}>Replace with this version</Button>
    </>
  )
  return <Note tone="warn" actions={actions}>The draft was changed in Gmail, so it is not written over. The other letters are not affected.</Note>
}

// ───────────────────────────── the text ─────────────────────────────

function LetterForm({ l, form, onChange, onClose }: { l: Letter; form: LetterText; onChange: (next: LetterText) => void; onClose: () => void }) {
  const { run } = useDesk()
  return (
    <FormBox testId="outreach-letter-edit" disabled={!form.body.trim() || !form.subject.trim()} onCancel={onClose} onSubmit={() => run('outreach.letters.edit', { id: l.id, input: form })}>
      <Text label="Subject" value={form.subject} onChange={(subject) => onChange({ ...form, subject })} />
      <Text label="Text" rows={16} value={form.body} onChange={(body) => onChange({ ...form, body })} testId="outreach-letter-body" />
    </FormBox>
  )
}

/** The body with the places to correct marked where they stand. */
function Marked({ body, marks }: { body: string; marks: string[] }) {
  const places = [...new Set(marks.filter((m) => m && body.includes(m)))].sort((a, b) => b.length - a.length)
  if (places.length === 0) return <>{body}</>
  const split = body.split(new RegExp(`(${places.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`))
  return <>{split.map((part, i) => (places.includes(part) ? <mark key={i}>{part}</mark> : part))}</>
}

function LetterProblems({ problems }: { problems: Letter['problems'] }) {
  return (
    <Note tone="warn" testId="outreach-problems">This letter cannot be saved as a draft yet:<ul>{problems.map((p, i) => <li key={i}>{PROBLEM_LABEL[p.code]}{p.text && <>: <span translate="no">{p.text}</span></>}</li>)}</ul></Note>
  )
}

function LetterActions({ l, onEdit }: { l: Letter; onEdit: () => void }) {
  const { run, idle, busy } = useDesk()
  const reword = (how: 'formal' | 'another'): void => void run('outreach.letters.rewrite', { letterIds: [l.id], how })
  return (
    <div className="row">
      {!latest(l).approvedAt && <Button variant="secondary" disabled={busy || l.problems.length > 0} onClick={() => void run('outreach.letters.approve', { letterIds: [l.id] })} data-testid="outreach-approve">Approve</Button>}
      <Button disabled={busy} onClick={onEdit} data-testid="outreach-letter-open">Edit</Button>
      <Button disabled={idle} onClick={() => reword('formal')}>More formal</Button>
      <Button disabled={idle} onClick={() => reword('another')}>Another wording</Button>
      <ConfirmAction label="Delete" question="Delete this letter here?" confirmLabel="Delete" variant="quiet" disabled={busy} onConfirm={() => run('outreach.letters.remove', { id: l.id })} />
    </div>
  )
}

// ───────────────────────────── what stands behind it ─────────────────────────────

/** Every statement of the letter with its source; one source at a time can be named by the owner. */
function LetterFacts({ l }: { l: Letter }) {
  const [source, setSource] = useState<{ index: number; text: string } | null>(null)
  if (l.facts.length === 0) return null
  return (
    <Disclosure title="Statements and what confirms them" aside={String(l.facts.length)} defaultOpen={l.facts.some((f) => !f.confirmed)}>
      <ul className="outreach-lines">
        {l.facts.map((f, index) => (
          <Statement key={index} letterId={l.id} f={f} index={index} source={source?.index === index ? source.text : null} onSource={(text) => setSource(text === null ? null : { index, text })} />
        ))}
      </ul>
      {l.facts.some((f) => f.confirmed && f.by !== 'owner') && <Hint>"Source is named": the AI named the source, and the numbers were compared with it. Whether it says exactly this is for you to check.</Hint>}
    </Disclosure>
  )
}

/** `source` is what the owner types to confirm the statement; null while its form is closed. */
function Statement({ letterId, f, index, source, onSource }: { letterId: string; f: LetterFact; index: number; source: string | null; onSource: (text: string | null) => void }) {
  const { run, busy, locked } = useDesk()
  return (
    <li>
      <div className="outreach-grow">
        <span translate="no">{f.text}</span>
        <div className="muted small" translate="no">{f.source || '—'}</div>
        {source !== null && <FormBox saveLabel="Confirm" disabled={!source.trim()} onCancel={() => onSource(null)} onSubmit={() => run('outreach.letters.fact', { id: letterId, index, source })}><Text label="What confirms it" value={source} onChange={onSource} /></FormBox>}
      </div>
      {f.confirmed && <Badge tone={f.by === 'owner' ? 'good' : 'info'}>{f.by === 'owner' ? 'Confirmed by you' : 'Source is named'}</Badge>}
      {!f.confirmed && !locked && source === null && <Button disabled={busy} onClick={() => onSource(f.source)}>Confirm…</Button>}
    </li>
  )
}

function LetterGrounds({ reasons }: { reasons: Letter['reasons'] }) {
  return (
    <Disclosure title="Grounds, for you only">
      <dl className="kv outreach-kv-wide">
        <dt>Why it is useful</dt><dd translate="no">{reasons.useful || '—'}</dd>
        <dt>What we can do now</dt><dd translate="no">{reasons.now || '—'}</dd>
        <dt>What we do not promise</dt><dd translate="no">{reasons.never || '—'}</dd>
        <dt>What we ask</dt><dd translate="no">{reasons.ask || '—'}</dd>
      </dl>
      <Hint>This never goes into the letter.</Hint>
    </Disclosure>
  )
}

function LetterVersions({ l }: { l: Letter }) {
  return (
    <Disclosure title="Versions" aside={String(l.versions.length)}>
      <ul className="outreach-lines">{[...l.versions].reverse().map((v) => <Version key={v.n} l={l} v={v} />)}</ul>
    </Disclosure>
  )
}

function Version({ l, v }: { l: Letter; v: LetterVersion }) {
  const { view: { campaign }, run, busy, locked } = useDesk()
  const before = l.versions.find((x) => x.n === v.n - 1)
  return (
    <li>
      <div className="outreach-grow">
        <strong>{v.n}</strong> <span>{ORIGIN_LABEL[v.origin]}</span> <span className="muted small">{moment(v.at, campaign.watch.timezone)}</span> {v.offerVersion !== null && <span className="muted small"><span>Version of the offer</span> {v.offerVersion}</span>}
        {before && <Disclosure title="What changed"><Diff lines={difference(before.body, v.body)} /><Hint>Minus: the version before. Plus: this one.</Hint></Disclosure>}
        <Disclosure title="Show the text"><div className="outreach-body" translate="no">{v.body}</div></Disclosure>
      </div>
      {!locked && !isSent(l) && v.n !== latest(l).n && <Button variant="quiet" disabled={busy} onClick={() => void run('outreach.letters.restore', { id: l.id, version: v.n })}>Bring back</Button>}
    </li>
  )
}
