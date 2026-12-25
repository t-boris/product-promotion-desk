import { useState, type ReactNode } from 'react'
import type { Campaign, CampaignView } from '../../../../shared/outreach'
import { outreachHref } from '../../route'
import { Badge, Button, Card, Hint, ObjectHeader } from '../../ui'
import { MAILBOX_LABEL, MAILBOX_TONE, NEXT_LABEL, NEXT_TAB, STATE_LABEL, STATE_TONE } from './labels'
import { FormBox, Note, Text, moment, useDesk, type Desk } from './parts'

/** The campaign above its tabs: the question, the figures of today and the next step. */
export function CampaignHead({ desk: { view, locked } }: { desk: Desk }) {
  const { campaign } = view
  const [editing, setEditing] = useState(false)
  const [brief, setBrief] = useState(campaign)
  const edit = (): void => { setBrief(campaign); setEditing(!editing) }
  return (
    <div className="stack outreach-head">
      <ObjectHeader
        title={<span translate="no">{campaign.title}</span>}
        meta={<Badge tone={STATE_TONE[campaign.state]}>{STATE_LABEL[campaign.state]}</Badge>}
        actions={!locked && <HeadActions edit={edit} />}
      />
      <p className="outreach-question" translate="no">{campaign.question}</p>
      {editing && !locked && <BriefForm brief={brief} setBrief={setBrief} close={() => setEditing(false)} />}
      {campaign.state !== 'cleaned' && <CampaignToday />}
      {campaign.state === 'paused' && <Note tone="warn">The campaign is paused. Searching, writing, drafts and mail checks are stopped. After you resume it, the time in between is read once.</Note>}
    </div>
  )
}

function HeadActions({ edit }: { edit: () => void }) {
  const { view: { campaign, numbers, mailbox }, run, idle, busy } = useDesk()
  const paused = campaign.state === 'paused'
  return (
    <>
      {mailbox.state === 'connected' && numbers.letters > 0 && <Button disabled={idle} onClick={() => void run('outreach.check')} data-testid="outreach-check">Check the mail now</Button>}
      <Button icon={paused ? 'play' : 'pause'} disabled={busy} onClick={() => void run('outreach.pause', { paused: !paused })} data-testid="outreach-pause">{paused ? 'Resume' : 'Pause'}</Button>
      <Button disabled={busy} onClick={edit}>Edit</Button>
    </>
  )
}

function BriefForm({ brief, setBrief, close }: { brief: Campaign; setBrief: (next: Campaign) => void; close: () => void }) {
  const { run } = useDesk()
  return (
    <Card title="Edit campaign">
      <FormBox onCancel={close} onSubmit={() => run('outreach.update', { input: brief })} testId="outreach-edit">
        <Text label="Name" value={brief.title} onChange={(title) => setBrief({ ...brief, title })} />
        <Text label="Question" rows={2} value={brief.question} onChange={(question) => setBrief({ ...brief, question })} />
        <Text label="Decision you want to make" rows={2} value={brief.decision} onChange={(decision) => setBrief({ ...brief, decision })} />
        <div className="outreach-fields">
          <Text label="Geography" value={brief.geography} onChange={(geography) => setBrief({ ...brief, geography })} />
          <Text label="Language of the study" value={brief.researchLanguage} onChange={(researchLanguage) => setBrief({ ...brief, researchLanguage })} />
          <Text label="Language of the letters" value={brief.letterLanguage} onChange={(letterLanguage) => setBrief({ ...brief, letterLanguage })} />
          <Text label="Type of company" value={brief.companyType} onChange={(companyType) => setBrief({ ...brief, companyType })} />
          <Text label="Role of the buyer" value={brief.buyerRole} onChange={(buyerRole) => setBrief({ ...brief, buyerRole })} />
          <Text label="Reason to write now" value={brief.trigger} onChange={(trigger) => setBrief({ ...brief, trigger })} />
        </div>
      </FormBox>
    </Card>
  )
}

/** Where the campaign stands: its offer and mailbox, the figures, and what to do next. */
function CampaignToday() {
  const { view, locked } = useDesk()
  const { campaign } = view
  return (
    <>
      <CampaignFacts />
      <ul className="outreach-figures" data-testid="outreach-figures">
        {figuresOf(view).map(([label, value]) => <li key={label}><strong>{value}</strong><span>{label}</span></li>)}
      </ul>
      <Hint>Delivery and opening of a letter are not known: Gmail does not report them.</Hint>
      {campaign.watch.error && <Note tone="warn">The last check did not finish. The figures are the last confirmed ones; whether there are new answers is not known.</Note>}
      {!locked && (
        <div className="row outreach-next" data-testid="outreach-next">
          <Badge tone="info">Next step</Badge>
          <a href={outreachHref(campaign.id, NEXT_TAB[view.next])}>{NEXT_LABEL[view.next]}</a>
        </div>
      )}
    </>
  )
}

function CampaignFacts() {
  const { view: { campaign: { watch }, offers, mailbox } } = useDesk()
  const offer = offers.at(-1)
  return (
    <dl className="outreach-meta">
      <div><dt>Offer</dt><dd>{offer ? <><span>Version</span> <span>{offer.version}</span></> : <span className="muted">Not written yet</span>}</dd></div>
      <div><dt>Working mailbox</dt><dd><Badge tone={MAILBOX_TONE[mailbox.state]}>{MAILBOX_LABEL[mailbox.state]}</Badge> <span translate="no">{mailbox.state === 'none' ? '' : mailbox.connected}</span></dd></div>
      <div><dt>Mail read completely up to</dt><dd>{watch.checkedTo !== null ? moment(watch.checkedTo, watch.timezone) : <span className="muted">Mail not read yet</span>}</dd></div>
      <div><dt>Time zone of the campaign</dt><dd translate="no">{watch.timezone}</dd></div>
    </dl>
  )
}

function figuresOf(view: CampaignView): [string, ReactNode][] {
  const { numbers } = view
  return [
    ['companies', numbers.companies], ['letters sent', numbers.letters], ['companies answered', answeredShare(view)],
    ['messages of people', numbers.humanMessages], ['automatic replies', numbers.autoReplies], ['not delivered', numbers.bounced], ['tasks', numbers.tasks], ['showings', numbers.shown]
  ]
}

function answeredShare({ campaign, numbers: { repliedOf: { replied, sent } } }: CampaignView): ReactNode {
  if (!sent.length) return '—'
  // No answer is a finding only about what was read; without a complete reading the count is not shown as a zero.
  const read = campaign.watch.checkedTo !== null
  return read || replied.length ? `${replied.length} / ${sent.length}` : <span className="muted">Not checked</span>
}
