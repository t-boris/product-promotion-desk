import { useState } from 'react'
import { endedCompanies } from '../../../../shared/outreach-metrics'
import type { HumanLabel, MailEvent } from '../../../../shared/outreach'
import type { Id } from '../../../../shared/types'
import { outreachHref } from '../../route'
import { Badge, Button, Card, Disclosure, EmptyState, Hint } from '../../ui'
import { EventLine } from './EventLine'
import { MATERIAL_LABEL } from './labels'
import { MailboxCard } from './MailboxCard'
import { FormBox, Note, OutLink, Text, moment, nameOf, useDesk } from './parts'
import { WatchCard } from './WatchCard'

/** What one company wrote, the newest message first. */
interface CompanyMail {
  id: Id | null
  list: MailEvent[]
}

/** The linked messages by company; the company that wrote last comes first. */
function mailByCompany(events: MailEvent[]): CompanyMail[] {
  const newestFirst = (a: MailEvent, b: MailEvent): number => b.receivedAt.localeCompare(a.receivedAt)
  const mail = events.filter((e) => e.link === 'linked' && e.source === 'mail')
  return [...new Set(mail.map((e) => e.companyId))]
    .map((id) => ({ id, list: mail.filter((e) => e.companyId === id).sort(newestFirst) }))
    .sort((a, b) => newestFirst(a.list[0]!, b.list[0]!))
}

export function RepliesTab() {
  const { view } = useDesk()
  const { events, numbers, mailbox } = view
  if (numbers.letters === 0) return <NoLetters />
  const ended = endedCompanies(view), byCompany = mailByCompany(events)
  const review = events.filter((e) => e.link === 'review'), dismissed = events.filter((e) => e.link === 'dismissed')
  const reminders = events.filter((e) => e.source === 'reminder')
  return (
    <>
      {mailbox.state !== 'connected' && <MailboxCard />}
      <WatchCard />
      {review.length > 0 && (
        <Card title="Needs your decision" actions={<Badge tone="warn">Not counted</Badge>}>
          <ul className="outreach-lines" data-testid="outreach-review">{review.map((e) => <EventLine key={e.id} e={e} />)}</ul>
        </Card>
      )}
      {byCompany.length === 0 && review.length === 0 && <NoAnswers />}
      {byCompany.map(({ id, list }) => <CompanyReplies key={id} companyId={id!} list={list} ended={ended.has(id!)} />)}
      {reminders.length > 0 && <Reminders reminders={reminders} />}
      {dismissed.length > 0 && <Disclosure title="Does not belong to the campaign" aside={String(dismissed.length)}><ul className="outreach-lines">{dismissed.map((e) => <EventLine key={e.id} e={e} />)}</ul></Disclosure>}
      {mailbox.state === 'connected' && <MailboxCard />}
    </>
  )
}

function NoLetters() {
  const { view, locked } = useDesk()
  const toImport = !locked && <Button variant="primary" onClick={() => (window.location.hash = outreachHref(view.campaign.id, 'import'))} data-testid="outreach-to-import">Link sent letters</Button>
  return (
    <>
      <EmptyState title="No sent letters yet" art="inbox" action={toImport}>Answers are looked for only to letters the mailbox confirms. Link the ones you have sent.</EmptyState>
      <MailboxCard />
    </>
  )
}

/** That nobody answered is said only about a period that was read completely. */
function NoAnswers() {
  const { view: { campaign: { watch } } } = useDesk()
  if (!watch.checkedTo) return <Note tone="warn">The mail was not read completely yet, so whether there are answers is not known.</Note>
  return <Note testId="outreach-no-answers"><strong>No answers were found in the period that was read.</strong> <span>Read up to</span> <span>{moment(watch.checkedTo, watch.timezone)}</span>. <span>Whether the letters were delivered or opened is not known.</span></Note>
}

function CompanyReplies({ companyId, list, ended }: { companyId: Id; list: MailEvent[]; ended: boolean }) {
  const { view, locked } = useDesk()
  // An answer is offered only to a person who wrote and did not ask to stop.
  const answerable = list.some((e) => e.kind === 'human') && !list.some((e) => e.labels.includes('stop')) && !ended
  return (
    <Card title={<span translate="no">{nameOf(view.companies, companyId)}</span>} actions={<a className="btn" href={outreachHref(view.campaign.id, 'result')}>Trial and orders</a>}>
      <ul className="outreach-lines">{list.map((e) => <EventLine key={e.id} e={e} />)}</ul>
      {!locked && <Advice companyId={companyId} list={list} ended={ended} />}
      {answerable && !locked && <Reply companyId={companyId} />}
    </Card>
  )
}

function Reminders({ reminders }: { reminders: MailEvent[] }) {
  const { view } = useDesk()
  return (
    <Card title="It has been quiet">
      <Hint>The working days you chose have passed. Nothing was written to these companies.</Hint>
      <ul className="outreach-lines">
        {reminders.map((e) => <li key={e.id}><span translate="no">{nameOf(view.companies, e.companyId)}</span><span className="muted small">{moment(e.receivedAt, view.campaign.watch.timezone)}</span></li>)}
      </ul>
    </Card>
  )
}

/** What to do about one company, by what it said (REQ-035). Nothing is done by itself. */
function Advice({ companyId, list, ended }: { companyId: Id; list: MailEvent[]; ended: boolean }) {
  const away = list.find((e) => e.kind === 'away' && e.returnAt === null && e.seenAt === null && e.confirmedAt === null)
  return (
    <>
      {ended ? <Note testId="outreach-ended">The company said no, so this attempt is closed. No answer and no reminder is proposed for it.</Note> : <NextStep companyId={companyId} list={list} />}
      {away && <Hint>The person is away and does not say until when. No reminder comes until you press "Noted" on that message.</Hint>}
    </>
  )
}

/** The next step with a company that has not said no: its task, the example it asks for, the address a letter came back from. */
function NextStep({ companyId, list }: { companyId: Id; list: MailEvent[] }) {
  const { view } = useDesk()
  const said = (label: HumanLabel): boolean => list.some((e) => e.kind === 'human' && e.labels.includes(label))
  const bounced = list.some((e) => e.kind === 'bounced')
  return (
    <>
      {said('task') && <Note tone="good" testId="outreach-advice-task" actions={<a className="btn" href={outreachHref(view.campaign.id, 'result')}>Write down the task</a>}>They gave a task. Write down the one action the client should be able to do, the expected result and the date of the meeting.</Note>}
      {!said('task') && said('example') && <ExampleAdvice />}
      {bounced && <Note tone="warn" testId="outreach-advice-address" actions={<a className="btn" href={outreachHref(view.campaign.id, 'companies', companyId)}>Check the address</a>}>A letter came back. Compare the address with its source. The recipient is not changed by itself.</Note>}
    </>
  )
}

/** The public works the owner can show to a company that asks for an example. */
function ExampleAdvice() {
  const { view } = useDesk()
  const materials = view.brand.materials.filter((m) => m.kind !== 'local' && m.url)
  return (
    <Note testId="outreach-advice-example">
      <span>They ask for an example. Agree on one that is public and that you may show, and ask which rule their client should try. This is no task yet.</span>
      {materials.length > 0 ? <ul>{materials.map((m) => <li key={m.url}><OutLink href={m.url}><span translate="no">{m.name}</span></OutLink> <Badge tone={m.kind === 'working' ? 'good' : 'warn'}>{MATERIAL_LABEL[m.kind]}</Badge></li>)}</ul> : <p>No public example is written down yet. Add one in the card of the site and the brand.</p>}
    </Note>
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
