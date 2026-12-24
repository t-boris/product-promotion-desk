import { useState } from 'react'
import type { DraftPlanRow, Letter } from '../../../../shared/outreach'
import { difference, letterEnd } from '../../../../shared/outreach-letters'
import type { Id } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { outreachHref } from '../../route'
import { Badge, Button, Card, ConfirmAction, Disclosure, EmptyState, ErrorNote, Hint } from '../../ui'
import { DRAFT_LABEL, DRAFT_TONE, ORIGIN_LABEL, PROBLEM_LABEL } from './labels'
import { MailboxCard } from './MailboxCard'
import { FormBox, Note, Table, Text, moment, nameOf, useDesk } from './parts'

const ACTION: Record<DraftPlanRow['action'], string> = { new: 'A new draft', update: 'The draft is replaced', same: 'Nothing changes', skip: 'Left out' }

export function LettersTab() {
  const { view, campaign, run, idle, busy, locked } = useDesk()
  const { letters, brand, mailbox, sends } = view
  const [chosen, setChosen] = useState<Id | null>(null)
  const [plan, setPlan] = useState<DraftPlanRow[] | null>(null)
  const [formal, setFormal] = useState<Id[] | null>(null)
  const [ask, asking] = useAction(async () => setPlan(await call('outreach.drafts.plan', { ...campaign, letterIds: letters.map((l) => l.id) })))
  const current = letters.find((l) => l.id === chosen) ?? letters[0]
  const all = letters.map((l) => l.id), last = (l: Letter) => l.versions.at(-1)!
  const ready = letters.filter((l) => !last(l).approvedAt && l.problems.length === 0).map((l) => l.id)
  const lacking = letters.filter((l) => l.problems.some((p) => p.code === 'postal_missing' || p.code === 'opt_out_missing' || p.code === 'outdated')).map((l) => l.id)
  if (letters.length === 0) {
    return (
      <>
        <EmptyState title="No letters yet" art="draft" action={<a className="btn" href={outreachHref(view.campaign.id, 'companies')}>Open companies</a>}>
          {sends.length > 0 ? 'The letters of this campaign were sent before. They are linked and stay as they were sent.' : 'Put companies into the first group or the reserve, choose a recipient in each, and the AI writes a letter for every one.'}
        </EmptyState>
        <MailboxCard />
      </>
    )
  }
  const from = mailbox.alias || mailbox.connected
  const wouldSave = plan?.filter((r) => r.action === 'new' || r.action === 'update') ?? []
  return (
    <>
      {!brand.postal && <Note tone="warn" actions={<a className="btn" href={outreachHref(view.campaign.id, 'offer')}>Choose the postal address</a>}>No draft can be written: the postal address is not chosen. It is required in every letter, and the recipients see it.</Note>}
      {!view.campaign.criterion && sends.length === 0 && !locked && <Note tone="warn" testId="outreach-no-criterion" actions={<a className="btn" href={outreachHref(view.campaign.id, 'offer')}>Set the criterion</a>}>The criterion is not set. Set it before the first letter goes out: afterwards it is a look back, not a test.</Note>}
      <Card
        title="Letters"
        actions={!locked && (
          <>
            {brand.postal && lacking.length > 0 && <Button disabled={busy} onClick={() => void run('outreach.letters.complete', { letterIds: lacking })} data-testid="outreach-complete">Add the address and the wording</Button>}
            <Button disabled={idle} onClick={() => setFormal(all)} data-testid="outreach-formal">Make more formal…</Button>
            {ready.length > 0 && <Button variant="primary" disabled={busy} onClick={() => void run('outreach.letters.approve', { letterIds: ready })} data-testid="outreach-approve-all">{`Approve: ${ready.length}`}</Button>}
            <Button variant={ready.length === 0 && mailbox.drafts ? 'primary' : 'ghost'} disabled={idle || asking.busy || !mailbox.drafts} title={mailbox.drafts ? undefined : 'Turn on writing drafts in the mailbox card below'} onClick={() => void ask()} data-testid="outreach-save-drafts">Save drafts to Gmail…</Button>
          </>
        )}
      >
        {!mailbox.drafts && <Hint>Writing drafts is off. The texts can be prepared here, and answers are still read.</Hint>}
        <ErrorNote error={asking.error} />
        {formal && (
          <FormBox testId="outreach-formal-form" saveLabel="Reword the chosen" disabled={idle || formal.length === 0} onCancel={() => setFormal(null)} onSubmit={() => run('outreach.letters.rewrite', { letterIds: formal, how: 'formal' })}>
            <fieldset className="outreach-checks"><legend>Which letters</legend>{letters.map((l) => <label key={l.id}><input type="checkbox" checked={formal.includes(l.id)} onChange={(e) => setFormal(e.target.checked ? [...formal, l.id] : formal.filter((x) => x !== l.id))} /> <span translate="no">{nameOf(view.companies, l.companyId)}</span></label>)}</fieldset>
            <Hint>Each letter keeps its own example, conditions and end. A reworded letter needs your approval again.</Hint>
          </FormBox>
        )}
        {plan && (
          <div className="stack outreach-plan" data-testid="outreach-draft-plan">
            <dl className="kv"><dt>Mailbox</dt><dd translate="no">{mailbox.connected}</dd><dt>From</dt><dd translate="no">{from}</dd><dt>New drafts</dt><dd>{plan.filter((r) => r.action === 'new').length}</dd><dt>Replaced drafts</dt><dd>{plan.filter((r) => r.action === 'update').length}</dd><dt>Left out</dt><dd>{plan.filter((r) => r.action === 'skip').length}</dd></dl>
            <Table label="What will happen" head={['Company', 'To', 'What will happen', 'Why']}>
              {plan.map((r) => <tr key={r.letterId}><td translate="no">{r.company}</td><td translate="no">{r.to}</td><td><Badge tone={r.action === 'skip' ? 'warn' : r.action === 'same' ? 'neutral' : 'good'}>{ACTION[r.action]}</Badge></td><td>{r.reason}{r.problems.map((p, i) => <div key={i} className="small">{PROBLEM_LABEL[p.code]}</div>)}</td></tr>)}
            </Table>
            <Hint>Each draft is written, read again and compared. No letter is sent: you send them in Gmail.</Hint>
            <div className="row outreach-form-actions"><Button onClick={() => setPlan(null)}>Cancel</Button><Button variant="primary" disabled={idle || wouldSave.length === 0} onClick={() => void run('outreach.drafts.save', { letterIds: wouldSave.map((r) => r.letterId) }).then((ok) => { if (ok) setPlan(null) })} data-testid="outreach-save-confirm">{`Save drafts: ${wouldSave.length}`}</Button></div>
          </div>
        )}
        <div className="outreach-split">
          <ul className="outreach-picks" aria-label="Letters">
            {letters.map((l) => (
              <li key={l.id}>
                <button type="button" className={l.id === current?.id ? 'on' : undefined} aria-pressed={l.id === current?.id} onClick={() => setChosen(l.id)}>
                  <strong translate="no">{nameOf(view.companies, l.companyId)}</strong>
                  <span className="row">{l.kind === 'reply' && <Badge>Answer</Badge>}{l.problems.length > 0 ? <Badge tone="warn">{`To correct: ${l.problems.length}`}</Badge> : <Badge tone={last(l).approvedAt ? 'good' : 'info'}>{last(l).approvedAt ? 'Approved' : 'To approve'}</Badge>}{l.draft && <Badge tone={DRAFT_TONE[l.draft.state]}>{DRAFT_LABEL[l.draft.state]}</Badge>}</span>
                </button>
              </li>
            ))}
          </ul>
          {current && <LetterView key={current.id} l={current} />}
        </div>
        {letters.some((l) => l.draft) && !locked && <div><Button disabled={idle} onClick={() => void run('outreach.drafts.check')} data-testid="outreach-drafts-check">Compare with Gmail</Button></div>}
      </Card>
      <MailboxCard />
    </>
  )
}

/** The body with the places to correct marked where they stand. */
function Marked({ body, marks }: { body: string; marks: string[] }) {
  const places = [...new Set(marks.filter((m) => m && body.includes(m)))].sort((a, b) => b.length - a.length)
  if (places.length === 0) return <>{body}</>
  const split = body.split(new RegExp(`(${places.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`))
  return <>{split.map((part, i) => (places.includes(part) ? <mark key={i}>{part}</mark> : part))}</>
}

function LetterView({ l }: { l: Letter }) {
  const { view, campaign, run, idle, busy, locked } = useDesk()
  const zone = view.campaign.watch.timezone
  const last = l.versions.at(-1)!
  const [form, setForm] = useState<{ subject: string; body: string } | null>(null)
  const [source, setSource] = useState<{ index: number; text: string } | null>(null)
  const [compared, setCompared] = useState<{ found: boolean; subject: string; lines: { kind: 'same' | 'mine' | 'other'; text: string }[] } | null>(null)
  const [compare, comparing] = useAction(async () => setCompared(await call('outreach.drafts.compare', { ...campaign, id: l.id })))
  const company = view.companies.find((c) => c.id === l.companyId), contact = company?.contacts.find((p) => p.id === l.contactId)
  const resolve = (decision: 'gmail' | 'mine' | 'gone') => run('outreach.drafts.resolve', { id: l.id, decision }).then(() => setCompared(null))
  const sent = l.draft?.state === 'sent'
  return (
    <article className="outreach-letter" data-testid="outreach-letter">
      <dl className="kv"><dt>From</dt><dd translate="no">{view.mailbox.alias || view.mailbox.connected || view.brand.sender || '—'}</dd><dt>To</dt><dd translate="no">{[contact?.name, contact?.email].filter(Boolean).join(' · ')}</dd><dt>Subject</dt><dd translate="no"><strong>{last.subject}</strong></dd><dt>Version of the offer</dt><dd>{last.offerVersion ?? <span className="muted">Not known</span>}</dd></dl>
      {view.mailbox.state === 'connected' && view.brand.sender && view.brand.sender !== (view.mailbox.alias || view.mailbox.connected) && <Note tone="warn"><span>The draft goes out from the connected mailbox, not from the address on the card of the brand:</span> <span translate="no">{view.brand.sender}</span></Note>}
      {l.draft?.state === 'conflict' && (
        <Note tone="warn" actions={<><Button disabled={comparing.busy || idle} onClick={() => void compare()} data-testid="outreach-compare">Compare</Button><Button disabled={idle} onClick={() => void resolve('gmail')}>Keep the text of Gmail</Button><Button disabled={idle || !last.approvedAt} title={last.approvedAt ? undefined : 'Approve this version first'} onClick={() => void resolve('mine')}>Replace with this version</Button></>}>The draft was changed in Gmail, so it is not written over. The other letters are not affected.</Note>
      )}
      {(l.draft?.state === 'missing' || l.draft?.state === 'unknown' || l.draft?.state === 'failed') && (
        <Note tone="warn" actions={l.draft.state === 'missing' && <Button disabled={idle} onClick={() => void resolve('gone')}>Write a new draft next time</Button>}>
          {l.draft.state === 'missing' ? 'The draft is no longer in Gmail. It is not brought back without your word.' : l.draft.state === 'unknown' ? 'The connection broke while the draft was written. Next time it is looked for in Gmail first, so there are no two.' : 'The draft was not saved. It can be saved again.'}
        </Note>
      )}
      <ErrorNote error={comparing.error} />
      {compared && (compared.found ? <pre className="outreach-diff" translate="no">{compared.lines.map((x, i) => <span key={i} className={x.kind}>{x.kind === 'mine' ? '− ' : x.kind === 'other' ? '+ ' : '  '}{x.text}{'\n'}</span>)}</pre> : <Hint>The draft is no longer in Gmail.</Hint>)}
      {compared?.found && <Hint>Minus: the text here. Plus: the text in Gmail.</Hint>}
      {form ? (
        <FormBox testId="outreach-letter-edit" disabled={!form.body.trim() || !form.subject.trim()} onCancel={() => setForm(null)} onSubmit={() => run('outreach.letters.edit', { id: l.id, input: form })}>
          <Text label="Subject" value={form.subject} onChange={(subject) => setForm({ ...form, subject })} />
          <Text label="Text" rows={16} value={form.body} onChange={(body) => setForm({ ...form, body })} testId="outreach-letter-body" />
        </FormBox>
      ) : <div className="outreach-body" translate="no"><Marked body={last.body} marks={l.problems.map((p) => p.text)} /></div>}
      {l.problems.length > 0 && <Note tone="warn" testId="outreach-problems">This letter cannot be saved as a draft yet:<ul>{l.problems.map((p, i) => <li key={i}>{PROBLEM_LABEL[p.code]}{p.text && <>: <span translate="no">{p.text}</span></>}</li>)}</ul></Note>}
      {l.problems.some((p) => p.code === 'postal_missing' || p.code === 'opt_out_missing') && !form && <Hint><span>Will stand at the end:</span> <span translate="no" className="outreach-words">{letterEnd(view.brand)}</span></Hint>}
      {!locked && !sent && !form && (
        <div className="row">
          {!last.approvedAt && <Button variant="secondary" disabled={busy || l.problems.length > 0} onClick={() => void run('outreach.letters.approve', { letterIds: [l.id] })} data-testid="outreach-approve">Approve</Button>}
          <Button disabled={busy} onClick={() => setForm({ subject: last.subject, body: last.body })} data-testid="outreach-letter-open">Edit</Button>
          <Button disabled={idle} onClick={() => void run('outreach.letters.rewrite', { letterIds: [l.id], how: 'formal' })}>More formal</Button>
          <Button disabled={idle} onClick={() => void run('outreach.letters.rewrite', { letterIds: [l.id], how: 'another' })}>Another wording</Button>
          <ConfirmAction label="Delete" question="Delete this letter here?" confirmLabel="Delete" variant="quiet" disabled={busy} onConfirm={() => run('outreach.letters.remove', { id: l.id })} />
        </div>
      )}
      {l.facts.length > 0 && (
        <Disclosure title="Statements and what confirms them" aside={String(l.facts.length)} defaultOpen={l.facts.some((f) => !f.confirmed)}>
          <ul className="outreach-lines">{l.facts.map((f, index) => (
            <li key={index}>
              <div className="outreach-grow"><span translate="no">{f.text}</span><div className="muted small" translate="no">{f.source || '—'}</div>
                {source?.index === index && <FormBox saveLabel="Confirm" disabled={!source.text.trim()} onCancel={() => setSource(null)} onSubmit={() => run('outreach.letters.fact', { id: l.id, index, source: source.text })}><Text label="What confirms it" value={source.text} onChange={(text) => setSource({ index, text })} /></FormBox>}
              </div>
              {f.confirmed ? <Badge tone={f.by === 'owner' ? 'good' : 'info'}>{f.by === 'owner' ? 'Confirmed by you' : 'Source is named'}</Badge> : !locked && source?.index !== index && <Button disabled={busy} onClick={() => setSource({ index, text: f.source })}>Confirm…</Button>}
            </li>
          ))}</ul>
          {l.facts.some((f) => f.confirmed && f.by !== 'owner') && <Hint>"Source is named": the AI named the source, and the numbers were compared with it. Whether it says exactly this is for you to check.</Hint>}
        </Disclosure>
      )}
      <Disclosure title="Grounds, for you only">
        <dl className="kv outreach-kv-wide"><dt>Why it is useful</dt><dd translate="no">{l.reasons.useful || '—'}</dd><dt>What we can do now</dt><dd translate="no">{l.reasons.now || '—'}</dd><dt>What we do not promise</dt><dd translate="no">{l.reasons.never || '—'}</dd><dt>What we ask</dt><dd translate="no">{l.reasons.ask || '—'}</dd></dl>
        <Hint>This never goes into the letter.</Hint>
      </Disclosure>
      <Disclosure title="Versions" aside={String(l.versions.length)}>
        <ul className="outreach-lines">{[...l.versions].reverse().map((v) => { const before = l.versions.find((x) => x.n === v.n - 1); return (
          <li key={v.n}><div className="outreach-grow"><strong>{v.n}</strong> <span>{ORIGIN_LABEL[v.origin]}</span> <span className="muted small">{moment(v.at, zone)}</span> {v.offerVersion !== null && <span className="muted small"><span>Version of the offer</span> {v.offerVersion}</span>}{before && <Disclosure title="What changed"><pre className="outreach-diff" translate="no">{difference(before.body, v.body).map((x, i) => <span key={i} className={x.kind}>{x.kind === 'mine' ? '− ' : x.kind === 'other' ? '+ ' : '  '}{x.text}{'\n'}</span>)}</pre><Hint>Minus: the version before. Plus: this one.</Hint></Disclosure>}<Disclosure title="Show the text"><div className="outreach-body" translate="no">{v.body}</div></Disclosure></div>{!locked && !sent && v.n !== last.n && <Button variant="quiet" disabled={busy} onClick={() => void run('outreach.letters.restore', { id: l.id, version: v.n })}>Bring back</Button>}</li>
        ) })}</ul>
      </Disclosure>
    </article>
  )
}
