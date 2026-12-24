import { useState } from 'react'
import { endedCompanies } from '../../../../shared/outreach-metrics'
import { HUMAN_LABELS, type HumanLabel, type MailEvent, type MailKind } from '../../../../shared/outreach'
import type { Id } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { outreachHref } from '../../route'
import { Badge, Button, Card, Disclosure, EmptyState, ErrorNote, Hint, Switch } from '../../ui'
import { BASIS_LABEL, HUMAN_LABEL, KIND_LABEL, KIND_TONE, MATERIAL_LABEL } from './labels'
import { MailboxCard } from './MailboxCard'
import { Choice, FormBox, Note, OutLink, Text, entries, gmailLink, moment, nameOf, useDesk } from './parts'

export function RepliesTab() {
  const { view, locked } = useDesk()
  const { events, campaign: { watch }, numbers, mailbox } = view
  const zone = watch.timezone, ended = endedCompanies(view)
  const review = events.filter((e) => e.link === 'review'), dismissed = events.filter((e) => e.link === 'dismissed')
  const mail = events.filter((e) => e.link === 'linked' && e.source === 'mail'), reminders = events.filter((e) => e.source === 'reminder')
  const byCompany = [...new Set(mail.map((e) => e.companyId))].map((id) => ({ id, list: mail.filter((e) => e.companyId === id).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)) })).sort((a, b) => b.list[0]!.receivedAt.localeCompare(a.list[0]!.receivedAt))
  if (numbers.letters === 0) {
    return <><EmptyState title="No sent letters yet" art="inbox" action={!locked && <Button variant="primary" onClick={() => (window.location.hash = outreachHref(view.campaign.id, 'import'))} data-testid="outreach-to-import">Link sent letters</Button>}>Answers are looked for only to letters the mailbox confirms. Link the ones you have sent.</EmptyState><MailboxCard /></>
  }
  return (
    <>
      {mailbox.state !== 'connected' && <MailboxCard />}
      <WatchCard />
      {review.length > 0 && (
        <Card title="Needs your decision" actions={<Badge tone="warn">Not counted</Badge>}>
          <ul className="outreach-lines" data-testid="outreach-review">{review.map((e) => <Event key={e.id} e={e} />)}</ul>
        </Card>
      )}
      {byCompany.length === 0 && review.length === 0 && (
        watch.checkedTo ? <Note testId="outreach-no-answers"><strong>No answers were found in the period that was read.</strong> <span>Read up to</span> <span>{moment(watch.checkedTo, zone)}</span>. <span>Whether the letters were delivered or opened is not known.</span></Note>
          : <Note tone="warn">The mail was not read completely yet, so whether there are answers is not known.</Note>
      )}
      {byCompany.map(({ id, list }) => (
        <Card key={id} title={<span translate="no">{nameOf(view.companies, id)}</span>} actions={<a className="btn" href={outreachHref(view.campaign.id, 'result')}>Trial and orders</a>}>
          <ul className="outreach-lines">{list.map((e) => <Event key={e.id} e={e} />)}</ul>
          {!locked && <Advice companyId={id!} list={list} ended={ended.has(id!)} />}
          {list.some((e) => e.kind === 'human') && !list.some((e) => e.labels.includes('stop')) && !ended.has(id!) && !locked && <Reply companyId={id!} />}
        </Card>
      ))}
      {reminders.length > 0 && <Card title="It has been quiet"><Hint>The working days you chose have passed. Nothing was written to these companies.</Hint><ul className="outreach-lines">{reminders.map((e) => <li key={e.id}><span translate="no">{nameOf(view.companies, e.companyId)}</span><span className="muted small">{moment(e.receivedAt, zone)}</span></li>)}</ul></Card>}
      {dismissed.length > 0 && <Disclosure title="Does not belong to the campaign" aside={String(dismissed.length)}><ul className="outreach-lines">{dismissed.map((e) => <Event key={e.id} e={e} />)}</ul></Disclosure>}
      {mailbox.state === 'connected' && <MailboxCard />}
    </>
  )
}

function WatchCard() {
  const { view: { campaign: { watch: w, state }, mailbox, job }, run, busy, idle, locked } = useDesk()
  const zone = w.timezone
  const [form, setForm] = useState<{ intervalHours: string; timezone: string; remindDays: string; daysOff: string } | null>(null)
  const status = job?.kind === 'check' ? ['Checking', 'info'] as const : state === 'paused' ? ['Paused', 'warn'] as const : !w.enabled ? ['Off', 'neutral'] as const : w.error ? ['Interrupted', 'bad'] as const : ['On', 'good'] as const
  return (
    <Card title="Watching the mail" actions={<Badge tone={status[1]}>{status[0]}</Badge>}>
      <div className="stack" data-testid="outreach-watch">
        {w.error && <Note tone="warn" actions={!locked && mailbox.state === 'connected' && <Button disabled={idle} onClick={() => void run('outreach.check')}>Try again</Button>}>{w.error} <span>Whether there are new answers is not known. The next check reads everything from the last complete one, with a small overlap.</span></Note>}
        <dl className="kv outreach-kv-wide">
          <dt>Mailbox</dt><dd translate="no">{mailbox.connected || '—'}</dd>
          <dt>Last attempt</dt><dd>{moment(w.lastAttemptAt, zone)}</dd>
          <dt>Last complete check</dt><dd>{moment(w.lastSuccessAt, zone)}</dd>
          <dt>Period that was read</dt><dd>{w.checkedTo ? `${moment(w.checkedFrom, zone)} – ${moment(w.checkedTo, zone)}` : 'None yet'}</dd>
          <dt>Next check</dt><dd>{w.nextAt && state === 'active' ? moment(w.nextAt, zone) : 'Not planned'}</dd>
          <dt>Time zone</dt><dd translate="no">{zone}</dd>
        </dl>
        <Switch label="Check the answers on schedule" note={`Every ${w.intervalHours} h while the application is open and the computer is awake`} checked={w.enabled} disabled={busy || locked || (!w.enabled && mailbox.state !== 'connected')} onChange={(enabled) => void run('outreach.watch', { input: { enabled } })} testId="outreach-watch-toggle" />
        <Switch label="Another check runs outside of the application" note="The application cannot turn it off. While both run, you may be told twice." checked={w.external} disabled={busy || locked} onChange={(external) => void run('outreach.watch', { input: { external } })} />
        <Switch label="Remind me when it is quiet" note={`After ${w.remindDays} working days without an answer. Only you see it: no letter is prepared or sent.`} checked={w.remind} disabled={busy || locked} onChange={(remind) => void run('outreach.watch', { input: { remind } })} />
        {form ? (
          <FormBox onCancel={() => setForm(null)} onSubmit={() => run('outreach.watch', { input: { intervalHours: Number(form.intervalHours), timezone: form.timezone.trim(), remindDays: Number(form.remindDays), daysOff: form.daysOff.split(/[\s,;]+/).filter(Boolean) } })}>
            <div className="outreach-fields"><Text label="Hours between checks" type="number" value={form.intervalHours} onChange={(intervalHours) => setForm({ ...form, intervalHours })} /><Text label="Time zone" value={form.timezone} onChange={(timezone) => setForm({ ...form, timezone })} hint="For example America/Chicago" /><Text label="Working days of silence" type="number" value={form.remindDays} onChange={(remindDays) => setForm({ ...form, remindDays })} /><Text label="Days off" value={form.daysOff} onChange={(daysOff) => setForm({ ...form, daysOff })} hint="Year-month-day, separated by commas" /></div>
          </FormBox>
        ) : !locked && <div><Button onClick={() => setForm({ intervalHours: String(w.intervalHours), timezone: zone, remindDays: String(w.remindDays), daysOff: w.daysOff.join(', ') })}>Change the schedule</Button></div>}
        <Hint>Read and unread letters, the archive, spam, answers of colleagues and notices of mail servers are looked at. The meaning is sorted by rules on this computer: no AI reads the answers.</Hint>
        {mailbox.missing.length > 0 && <Hint tone="warn"><span>Gmail does not show these to the application, so an answer there would be missed:</span> {mailbox.missing.map((x) => <span key={x} className="outreach-chip">{x}</span>)}</Hint>}
      </div>
    </Card>
  )
}

/** What to do about one company, by what it said (REQ-035). Nothing is done by itself. */
function Advice({ companyId, list, ended }: { companyId: Id; list: MailEvent[]; ended: boolean }) {
  const { view } = useDesk()
  const said = (label: HumanLabel): boolean => list.some((e) => e.kind === 'human' && e.labels.includes(label))
  const materials = view.brand.materials.filter((m) => m.kind !== 'local' && m.url)
  const away = list.find((e) => e.kind === 'away' && e.returnAt === null && e.seenAt === null && e.confirmedAt === null)
  const bounced = list.some((e) => e.kind === 'bounced')
  return (
    <>
      {ended && <Note testId="outreach-ended">The company said no, so this attempt is closed. No answer and no reminder is proposed for it.</Note>}
      {!ended && said('task') && <Note tone="good" testId="outreach-advice-task" actions={<a className="btn" href={outreachHref(view.campaign.id, 'result')}>Write down the task</a>}>They gave a task. Write down the one action the client should be able to do, the expected result and the date of the meeting.</Note>}
      {!ended && !said('task') && said('example') && (
        <Note testId="outreach-advice-example">
          <span>They ask for an example. Agree on one that is public and that you may show, and ask which rule their client should try. This is no task yet.</span>
          {materials.length > 0 ? <ul>{materials.map((m) => <li key={m.url}><OutLink href={m.url}><span translate="no">{m.name}</span></OutLink> <Badge tone={m.kind === 'working' ? 'good' : 'warn'}>{MATERIAL_LABEL[m.kind]}</Badge></li>)}</ul> : <p>No public example is written down yet. Add one in the card of the site and the brand.</p>}
        </Note>
      )}
      {!ended && bounced && <Note tone="warn" testId="outreach-advice-address" actions={<a className="btn" href={outreachHref(view.campaign.id, 'companies', companyId)}>Check the address</a>}>A letter came back. Compare the address with its source. The recipient is not changed by itself.</Note>}
      {away && <Hint>The person is away and does not say until when. No reminder comes until you press "Noted" on that message.</Hint>}
    </>
  )
}

/** The decision a correction replaced, in the words of the screen. */
function Former({ from }: { from: string }) {
  const { view } = useDesk()
  const was = JSON.parse(from) as Pick<MailEvent, 'link' | 'companyId' | 'kind' | 'labels'>
  return (
    <>
      {was.link === 'linked' ? <span translate="no">{nameOf(view.companies, was.companyId)}</span> : <span>{was.link === 'review' ? 'Needs your decision' : 'Does not belong to the campaign'}</span>}
      {' · '}<span>{KIND_LABEL[was.kind]}</span>{was.labels.map((l) => <span key={l}> · <span>{HUMAN_LABEL[l]}</span></span>)}
    </>
  )
}

function Event({ e }: { e: MailEvent }) {
  const { view, campaign, run, busy, locked } = useDesk()
  const zone = view.campaign.watch.timezone
  const [mode, setMode] = useState<'label' | 'link' | null>(null)
  const [kind, setKind] = useState<MailKind>(e.kind)
  const [labels, setLabels] = useState<HumanLabel[]>(e.labels)
  const [returnAt, setReturnAt] = useState(e.returnAt?.slice(0, 10) ?? '')
  const [whole, setWhole] = useState(e.wholeCompany ?? false)
  const [reason, setReason] = useState('')
  const [company, setCompany] = useState<Id>(e.companyId ?? view.companies[0]?.id ?? '')
  const [words, setWords] = useState<string | null>(null)
  const [read, reading] = useAction(async () => setWords((await call('outreach.event.words', { ...campaign, id: e.id })).text))
  const link = (companyId: Id | null) => run('outreach.event.link', { id: e.id, companyId, reason })
  const href = gmailLink(view, e.gmailId), guess = e.companyId ? nameOf(view.companies, e.companyId) : null
  return (
    <li data-testid="outreach-event">
      <div className="outreach-grow">
        <div className="row"><Badge tone={KIND_TONE[e.kind]}>{KIND_LABEL[e.kind]}</Badge>{e.labels.map((x) => <Badge key={x} tone={x === 'stop' ? 'bad' : 'info'}>{HUMAN_LABEL[x]}</Badge>)}{!e.confirmedAt && e.kind === 'human' && <Badge>By rules</Badge>}{e.seenAt === null && <Badge tone="warn">New</Badge>}<span className="muted small">{moment(e.receivedAt, zone)}</span></div>
        <div translate="no"><strong>{e.from}</strong> <span className="muted">{e.subject}</span></div>
        {e.wholeCompany && <Hint tone="warn">The request names the whole company, so nobody there is written to.</Hint>}
        {e.returnAt && <Hint><span>Back on</span> <span>{moment(e.returnAt, zone)}</span></Hint>}
        {e.link === 'review' && <Hint>{guess && <><span>Probably:</span> <strong translate="no">{guess}</strong>. </>}{e.basis && <span>{BASIS_LABEL[e.basis]}</span>}</Hint>}
        {words !== null && <div className="outreach-body" translate="no" data-testid="outreach-words">{words || '—'}</div>}
        {words !== null && <Hint>Read from Gmail just now. The text is not stored.</Hint>}
        <ErrorNote error={reading.error} />
        {e.link === 'linked' && <Disclosure title="Why it is linked and labelled so">{e.basis && <p>{BASIS_LABEL[e.basis]}</p>}{e.rules.map((r) => <p key={r}>{r}</p>)}<p>{e.confirmedAt ? 'You confirmed the label.' : 'The label was put by rules on this computer.'}</p></Disclosure>}
        {mode === 'label' && (
          <FormBox testId="outreach-label" disabled={kind === 'human' && labels.length === 0} onCancel={() => setMode(null)} onSubmit={() => run('outreach.event.label', { id: e.id, input: { kind, labels, returnAt: returnAt || null, wholeCompany: whole, reason } })}>
            <Choice label="What it is" value={kind} onChange={setKind} options={entries(KIND_LABEL)} />
            {kind === 'human' && <fieldset className="outreach-checks"><legend>What it means</legend>{HUMAN_LABELS.map((x) => <label key={x}><input type="checkbox" checked={labels.includes(x)} onChange={(ev) => setLabels(ev.target.checked ? [...labels, x] : labels.filter((y) => y !== x))} /> <span>{HUMAN_LABEL[x]}</span></label>)}</fieldset>}
            {kind === 'human' && labels.includes('stop') && <label className="row"><input type="checkbox" checked={whole} onChange={(ev) => setWhole(ev.target.checked)} /> <span>The person asked for the whole company</span></label>}
            {kind === 'away' && <Text label="Back on" type="date" value={returnAt} onChange={setReturnAt} />}
            <Text label="Why you correct it" value={reason} onChange={setReason} hint="Kept with the former label." />
          </FormBox>
        )}
        {mode === 'link' && <FormBox saveLabel="Link to this company" disabled={!company} onCancel={() => setMode(null)} onSubmit={() => link(company)}><Choice label="Company" own value={company} onChange={setCompany} options={view.companies.map((c) => [c.id, c.name])} /><Text label="Why you correct it" value={reason} onChange={setReason} /></FormBox>}
        {e.corrections.length > 0 && <Disclosure title="Corrected before" aside={String(e.corrections.length)}><ul>{e.corrections.map((c, i) => <li key={i}><span className="muted small">{moment(c.at, zone)}</span> <Former from={c.from} />{c.reason && <> · <span translate="no">{c.reason}</span></>}</li>)}</ul></Disclosure>}
      </div>
      <div className="row">
        {view.mailbox.state === 'connected' && words === null && <Button disabled={reading.busy} onClick={() => void read()} data-testid="outreach-read">Read</Button>}
        {href && <OutLink href={href}>Open in Gmail</OutLink>}
        {!locked && mode === null && (
          <>
            {e.link === 'review' && e.companyId && <Button variant="secondary" disabled={busy} onClick={() => void link(e.companyId)} data-testid="outreach-link">Yes, it belongs there</Button>}
            {e.link !== 'linked' && <Button disabled={busy} onClick={() => setMode('link')}>Another company…</Button>}
            {e.link === 'linked' && <Button variant="quiet" onClick={() => setMode('label')}>{e.confirmedAt ? 'Correct the label' : 'Confirm or correct'}</Button>}
            {e.link !== 'dismissed' && <Button variant="quiet" disabled={busy} onClick={() => void link(null)}>{e.link === 'review' ? 'Does not belong' : 'Unlink'}</Button>}
            {e.seenAt === null && <Button variant="quiet" disabled={busy} onClick={() => void run('outreach.event.seen', { id: e.id })}>Noted</Button>}
          </>
        )}
      </div>
    </li>
  )
}

/** An answer to a person: the owner says what it is about, so no text of the mailbox is given to the AI. */
function Reply({ companyId }: { companyId: Id }) {
  const { view, run, idle } = useDesk()
  const [open, setOpen] = useState(false)
  const [task, setTask] = useState('')
  if (!open) return <div><Button disabled={idle} onClick={() => setOpen(true)} data-testid="outreach-answer">Prepare an answer</Button></div>
  return (
    <FormBox saveLabel="Write the answer" disabled={idle || !task.trim()} onCancel={() => setOpen(false)} onSubmit={async () => { const ok = await run('outreach.letters.reply', { companyId, task }); if (ok) window.location.hash = outreachHref(view.campaign.id, 'letters'); return ok }}>
      <Text label="What the answer should say" rows={3} value={task} onChange={setTask} hint="The AI sees only these words, not the letter. Leave out names and anything confidential." />
    </FormBox>
  )
}
