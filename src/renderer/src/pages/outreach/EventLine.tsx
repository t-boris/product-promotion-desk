import { useState } from 'react'
import { HUMAN_LABELS, type Company, type HumanLabel, type MailEvent, type MailKind } from '../../../../shared/outreach'
import type { Id } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Badge, Button, Disclosure, ErrorNote, Hint } from '../../ui'
import { BASIS_LABEL, HUMAN_LABEL, KIND_LABEL, KIND_TONE } from './labels'
import { Choice, FormBox, OutLink, Text, entries, gmailLink, moment, nameOf, useDesk } from './parts'

/** What the owner corrects of one message. It is kept while the message is on the screen, also when a form is closed. */
interface Correction {
  kind: MailKind
  labels: HumanLabel[]
  returnAt: string
  whole: boolean
  company: Id
  reason: string
}
/** A correction starts from what the message is taken for now. */
function correctionOf(e: MailEvent, companies: Company[]): Correction {
  return { kind: e.kind, labels: e.labels, returnAt: e.returnAt?.slice(0, 10) ?? '', whole: e.wholeCompany ?? false, company: e.companyId ?? companies[0]?.id ?? '', reason: '' }
}
/** The corrected label as it is sent. */
const labelInput = ({ kind, labels, returnAt, whole, reason }: Correction) => ({ kind, labels, returnAt: returnAt || null, wholeCompany: whole, reason })

interface CorrectionFormProps {
  draft: Correction
  change: (patch: Partial<Correction>) => void
  onSubmit: () => Promise<boolean>
  onCancel: () => void
}

/** One message of the mailbox: what it was taken for, why, and the ways to correct that. */
export function EventLine({ e }: { e: MailEvent }) {
  const { view, campaign, run, locked } = useDesk()
  const [mode, setMode] = useState<'label' | 'link' | null>(null)
  const [draft, setDraft] = useState(() => correctionOf(e, view.companies))
  const [words, setWords] = useState<string | null>(null)
  const [read, reading] = useAction(async () => setWords((await call('outreach.event.words', { ...campaign, id: e.id })).text))
  const form = { draft, change: (patch: Partial<Correction>) => setDraft((d) => ({ ...d, ...patch })), onCancel: () => setMode(null) }
  const link = (companyId: Id | null): Promise<boolean> => run('outreach.event.link', { id: e.id, companyId, reason: draft.reason })
  const label = (): Promise<boolean> => run('outreach.event.label', { id: e.id, input: labelInput(draft) })
  return (
    <li data-testid="outreach-event">
      <div className="outreach-grow">
        <EventHead e={e} />
        <EventHints e={e} />
        {words !== null && <EventWords words={words} />}
        <ErrorNote error={reading.error} />
        {e.link === 'linked' && <WhyLinked e={e} />}
        {mode === 'label' && <LabelForm {...form} onSubmit={label} />}
        {mode === 'link' && <LinkForm {...form} onSubmit={() => link(draft.company)} />}
        {e.corrections.length > 0 && <CorrectedBefore corrections={e.corrections} />}
      </div>
      <div className="row">
        {view.mailbox.state === 'connected' && words === null && <Button disabled={reading.busy} onClick={() => void read()} data-testid="outreach-read">Read</Button>}
        <OpenInGmail gmailId={e.gmailId} />
        {!locked && mode === null && <EventActions e={e} link={link} open={setMode} />}
      </div>
    </li>
  )
}

function EventHead({ e }: { e: MailEvent }) {
  const { view } = useDesk()
  return (
    <>
      <div className="row">
        <Badge tone={KIND_TONE[e.kind]}>{KIND_LABEL[e.kind]}</Badge>
        {e.labels.map((x) => <Badge key={x} tone={x === 'stop' ? 'bad' : 'info'}>{HUMAN_LABEL[x]}</Badge>)}
        {!e.confirmedAt && e.kind === 'human' && <Badge>By rules</Badge>}
        {e.seenAt === null && <Badge tone="warn">New</Badge>}
        <span className="muted small">{moment(e.receivedAt, view.campaign.watch.timezone)}</span>
      </div>
      <div translate="no"><strong>{e.from}</strong> <span className="muted">{e.subject}</span></div>
    </>
  )
}

function EventHints({ e }: { e: MailEvent }) {
  const { view } = useDesk()
  const guess = e.companyId ? nameOf(view.companies, e.companyId) : null
  return (
    <>
      {e.wholeCompany && <Hint tone="warn">The request names the whole company, so nobody there is written to.</Hint>}
      {e.returnAt && <Hint><span>Back on</span> <span>{moment(e.returnAt, view.campaign.watch.timezone)}</span></Hint>}
      {e.link === 'review' && <Hint>{guess && <><span>Probably:</span> <strong translate="no">{guess}</strong>. </>}{e.basis && <span>{BASIS_LABEL[e.basis]}</span>}</Hint>}
    </>
  )
}

function EventWords({ words }: { words: string }) {
  return (
    <>
      <div className="outreach-body" translate="no" data-testid="outreach-words">{words || '—'}</div>
      <Hint>Read from Gmail just now. The text is not stored.</Hint>
    </>
  )
}

function WhyLinked({ e }: { e: MailEvent }) {
  return (
    <Disclosure title="Why it is linked and labelled so">
      {e.basis && <p>{BASIS_LABEL[e.basis]}</p>}
      {e.rules.map((r) => <p key={r}>{r}</p>)}
      <p>{e.confirmedAt ? 'You confirmed the label.' : 'The label was put by rules on this computer.'}</p>
    </Disclosure>
  )
}

function LabelForm({ draft: { kind, labels, returnAt, whole, reason }, change, onSubmit, onCancel }: CorrectionFormProps) {
  const human = kind === 'human'
  return (
    <FormBox testId="outreach-label" disabled={human && labels.length === 0} onCancel={onCancel} onSubmit={onSubmit}>
      <Choice label="What it is" value={kind} onChange={(next) => change({ kind: next })} options={entries(KIND_LABEL)} />
      {human && <MeaningChecks labels={labels} onChange={(next) => change({ labels: next })} />}
      {human && labels.includes('stop') && <label className="row"><input type="checkbox" checked={whole} onChange={(ev) => change({ whole: ev.target.checked })} /> <span>The person asked for the whole company</span></label>}
      {kind === 'away' && <Text label="Back on" type="date" value={returnAt} onChange={(next) => change({ returnAt: next })} />}
      <Text label="Why you correct it" value={reason} onChange={(next) => change({ reason: next })} hint="Kept with the former label." />
    </FormBox>
  )
}

function MeaningChecks({ labels, onChange }: { labels: HumanLabel[]; onChange: (next: HumanLabel[]) => void }) {
  const toggled = (label: HumanLabel, on: boolean): HumanLabel[] => (on ? [...labels, label] : labels.filter((x) => x !== label))
  return (
    <fieldset className="outreach-checks">
      <legend>What it means</legend>
      {HUMAN_LABELS.map((x) => <label key={x}><input type="checkbox" checked={labels.includes(x)} onChange={(ev) => onChange(toggled(x, ev.target.checked))} /> <span>{HUMAN_LABEL[x]}</span></label>)}
    </fieldset>
  )
}

function LinkForm({ draft: { company, reason }, change, onSubmit, onCancel }: CorrectionFormProps) {
  const { view } = useDesk()
  return (
    <FormBox saveLabel="Link to this company" disabled={!company} onCancel={onCancel} onSubmit={onSubmit}>
      <Choice label="Company" own value={company} onChange={(next) => change({ company: next })} options={view.companies.map((c) => [c.id, c.name])} />
      <Text label="Why you correct it" value={reason} onChange={(next) => change({ reason: next })} />
    </FormBox>
  )
}

function CorrectedBefore({ corrections }: { corrections: MailEvent['corrections'] }) {
  const { view } = useDesk()
  return (
    <Disclosure title="Corrected before" aside={String(corrections.length)}>
      <ul>
        {corrections.map((c, i) => (
          <li key={i}><span className="muted small">{moment(c.at, view.campaign.watch.timezone)}</span> <Former from={c.from} />{c.reason && <> · <span translate="no">{c.reason}</span></>}</li>
        ))}
      </ul>
    </Disclosure>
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

function OpenInGmail({ gmailId }: { gmailId: string | null }) {
  const { view } = useDesk()
  const href = gmailLink(view, gmailId)
  return href && <OutLink href={href}>Open in Gmail</OutLink>
}

/** What the owner can decide about a message while no form of it is open. */
function EventActions({ e, link, open }: { e: MailEvent; link: (companyId: Id | null) => Promise<boolean>; open: (form: 'label' | 'link') => void }) {
  const { run, busy } = useDesk()
  return (
    <>
      {e.link === 'review' && e.companyId && <Button variant="secondary" disabled={busy} onClick={() => void link(e.companyId)} data-testid="outreach-link">Yes, it belongs there</Button>}
      {e.link !== 'linked' && <Button disabled={busy} onClick={() => open('link')}>Another company…</Button>}
      {e.link === 'linked' && <Button variant="quiet" onClick={() => open('label')}>{e.confirmedAt ? 'Correct the label' : 'Confirm or correct'}</Button>}
      {e.link !== 'dismissed' && <Button variant="quiet" disabled={busy} onClick={() => void link(null)}>{e.link === 'review' ? 'Does not belong' : 'Unlink'}</Button>}
      {e.seenAt === null && <Button variant="quiet" disabled={busy} onClick={() => void run('outreach.event.seen', { id: e.id })}>Noted</Button>}
    </>
  )
}
