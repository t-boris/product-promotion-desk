import { useState } from 'react'
import type { CampaignView, Watch } from '../../../../shared/outreach'
import { Badge, Button, Card, Hint, Switch, type Tone } from '../../ui'
import { FormBox, Note, Text, moment, useDesk } from './parts'

/** The schedule as it is typed. */
interface Schedule {
  intervalHours: string
  timezone: string
  remindDays: string
  daysOff: string
}
const scheduleOf = (w: Watch): Schedule => ({ intervalHours: String(w.intervalHours), timezone: w.timezone, remindDays: String(w.remindDays), daysOff: w.daysOff.join(', ') })
const typedSchedule = (form: Schedule): Partial<Watch> => ({ intervalHours: Number(form.intervalHours), timezone: form.timezone.trim(), remindDays: Number(form.remindDays), daysOff: form.daysOff.split(/[\s,;]+/).filter(Boolean) })

function watchStatus({ job, campaign: { state, watch } }: CampaignView): [string, Tone] {
  if (job?.kind === 'check') return ['Checking', 'info']
  if (state === 'paused') return ['Paused', 'warn']
  if (!watch.enabled) return ['Off', 'neutral']
  return watch.error ? ['Interrupted', 'bad'] : ['On', 'good']
}

/** How the mailbox is watched for answers: what was read, when it is read next, and the switches of it. */
export function WatchCard() {
  const { view, run, busy, locked } = useDesk()
  const { campaign: { watch: w }, mailbox } = view
  const [form, setForm] = useState<Schedule | null>(null)
  const [status, tone] = watchStatus(view)
  const fixed = busy || locked
  return (
    <Card title="Watching the mail" actions={<Badge tone={tone}>{status}</Badge>}>
      <div className="stack" data-testid="outreach-watch">
        {w.error && <WatchError error={w.error} />}
        <WatchFacts />
        <Switch label="Check the answers on schedule" note={`Every ${w.intervalHours} h while the application is open and the computer is awake`} checked={w.enabled} disabled={fixed || (!w.enabled && mailbox.state !== 'connected')} onChange={(enabled) => void run('outreach.watch', { input: { enabled } })} testId="outreach-watch-toggle" />
        <Switch label="Another check runs outside of the application" note="The application cannot turn it off. While both run, you may be told twice." checked={w.external} disabled={fixed} onChange={(external) => void run('outreach.watch', { input: { external } })} />
        <Switch label="Remind me when it is quiet" note={`After ${w.remindDays} working days without an answer. Only you see it: no letter is prepared or sent.`} checked={w.remind} disabled={fixed} onChange={(remind) => void run('outreach.watch', { input: { remind } })} />
        {form ? <ScheduleForm form={form} setForm={setForm} /> : !locked && <div><Button onClick={() => setForm(scheduleOf(w))}>Change the schedule</Button></div>}
        <Hint>Read and unread letters, the archive, spam, answers of colleagues and notices of mail servers are looked at. The meaning is sorted by rules on this computer: no AI reads the answers.</Hint>
        {mailbox.missing.length > 0 && <Hint tone="warn"><span>Gmail does not show these to the application, so an answer there would be missed:</span> {mailbox.missing.map((x) => <span key={x} className="outreach-chip">{x}</span>)}</Hint>}
      </div>
    </Card>
  )
}

function WatchError({ error }: { error: string }) {
  const { view: { mailbox }, run, idle, locked } = useDesk()
  return (
    <Note tone="warn" actions={!locked && mailbox.state === 'connected' && <Button disabled={idle} onClick={() => void run('outreach.check')}>Try again</Button>}>
      {error} <span>Whether there are new answers is not known. The next check reads everything from the last complete one, with a small overlap.</span>
    </Note>
  )
}

function WatchFacts() {
  const { view: { campaign: { watch: w, state }, mailbox } } = useDesk()
  const zone = w.timezone
  return (
    <dl className="kv outreach-kv-wide">
      <dt>Mailbox</dt><dd translate="no">{mailbox.connected || '—'}</dd>
      <dt>Last attempt</dt><dd>{moment(w.lastAttemptAt, zone)}</dd>
      <dt>Last complete check</dt><dd>{moment(w.lastSuccessAt, zone)}</dd>
      <dt>Period that was read</dt><dd>{w.checkedTo ? `${moment(w.checkedFrom, zone)} – ${moment(w.checkedTo, zone)}` : 'None yet'}</dd>
      <dt>Next check</dt><dd>{w.nextAt && state === 'active' ? moment(w.nextAt, zone) : 'Not planned'}</dd>
      <dt>Time zone</dt><dd translate="no">{zone}</dd>
    </dl>
  )
}

function ScheduleForm({ form, setForm }: { form: Schedule; setForm: (next: Schedule | null) => void }) {
  const { run } = useDesk()
  return (
    <FormBox onCancel={() => setForm(null)} onSubmit={() => run('outreach.watch', { input: typedSchedule(form) })}>
      <div className="outreach-fields">
        <Text label="Hours between checks" type="number" value={form.intervalHours} onChange={(intervalHours) => setForm({ ...form, intervalHours })} />
        <Text label="Time zone" value={form.timezone} onChange={(timezone) => setForm({ ...form, timezone })} hint="For example America/Chicago" />
        <Text label="Working days of silence" type="number" value={form.remindDays} onChange={(remindDays) => setForm({ ...form, remindDays })} />
        <Text label="Days off" value={form.daysOff} onChange={(daysOff) => setForm({ ...form, daysOff })} hint="Year-month-day, separated by commas" />
      </div>
    </FormBox>
  )
}
