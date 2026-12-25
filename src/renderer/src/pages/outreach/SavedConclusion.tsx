import type { ReactNode } from 'react'
import type { CampaignView, FunnelRow, Kept, ResultSnapshot } from '../../../../shared/outreach'
import { Badge, Disclosure, Hint } from '../../ui'
import { ANSWER_LABEL, CRITERION_LABEL, EVENT_LABEL, GROUP_LABEL, STANCE_LABEL } from './labels'
import { Fact, OutLink, Table, moment } from './parts'

/** Everything one saved conclusion was made of, as it was that day (REQ-037). */
export function Frozen({ s, zone }: { s: Kept<'snapshot'>; zone: string }) {
  const list = (versions: number[] | undefined): string | null => (versions?.length ? versions.join(', ') : null)
  return (
    <Disclosure title="What it was based on">
      <dl className="kv outreach-kv-wide">
        <Fact label="Saved on" own={false}>{moment(s.createdAt, zone)}</Fact>
        <Fact label="Mail that was read" own={false}>{s.checkedTo ? `${moment(s.checkedFrom, zone)} – ${moment(s.checkedTo, zone)}` : null}</Fact>
        {s.missing.length > 0 && <Fact label="Cannot be read" own={false}>{s.missing.map((x) => <div key={x}>{x}</div>)}</Fact>}
        <Fact label="Segment">{s.segment}</Fact>
        <Fact label="Versions of the offer" own={false}>{list(s.offerVersions)}</Fact>
        <Fact label="Versions of the letters that were sent" own={false}>{list(s.letters?.versions)}</Fact>
        {s.letters && s.letters.changed + s.letters.none > 0 && <Fact label="Letters sent in other words or not prepared here" own={false}>{s.letters.changed + s.letters.none}</Fact>}
        {s.study && <Fact label="Version of the study" own={false}>{s.study.version}</Fact>}
        <Fact label="Groups" own={false}>{(['first', 'reserve', 'excluded'] as const).map((g) => <div key={g}><span>{GROUP_LABEL[g]}</span>: {s.groups[g]}</div>)}</Fact>
        <Fact label="Criterion" own={false}>{s.criterion && <><span>{EVENT_LABEL[s.criterion.event]}</span> · <span>{CRITERION_LABEL[s.criterionResult.state]}</span></>}</Fact>
        <Fact label="Messages of people" own={false}>{s.numbers.humanMessages}</Fact>
        <Fact label="Tasks" own={false}>{s.numbers.tasks}</Fact><Fact label="Showings" own={false}>{s.numbers.shown}</Fact><Fact label="Payments" own={false}>{s.numbers.payments}</Fact>
      </dl>
      <Hint>The first group and the reserve are not a control group: you chose who is in them.</Hint>
      {s.observations.length > 0 && <Disclosure title="Public observations" aside={String(s.observations.length)}><ul>{s.observations.map((o, i) => <li key={i}><Badge>{STANCE_LABEL[o.stance]}</Badge> <OutLink href={o.url}><span translate="no">{o.text || o.url}</span></OutLink></li>)}</ul></Disclosure>}
    </Disclosure>
  )
}

/** Then and now, line by line, only where something differs. */
export function Changes({ then, now }: { then: ResultSnapshot; now: CampaignView }) {
  const paid = (n: ResultSnapshot['numbers'], stage: FunnelRow['stage']): number => n.funnel.find((r) => r.stage === stage)?.companies.length ?? 0
  const a = then.numbers, b = now.numbers
  const lines: [string, ReactNode, ReactNode][] = [
    ['Companies', a.companies, b.companies], ['Letters sent', a.letters, b.letters], ['Companies that answered', a.repliedOf.replied.length, b.repliedOf.replied.length], ['Messages of people', a.humanMessages, b.humanMessages], ['Automatic replies', a.autoReplies, b.autoReplies], ['Not delivered', a.bounced, b.bounced],
    ['Tasks', a.tasks, b.tasks], ['Showings', a.shown, b.shown], ['Orders', a.orders, b.orders], ['Payments', a.payments, b.payments], ['Companies that came back', paid(a, 'repeat'), paid(b, 'repeat')], ['Version of the offer', then.offerVersions.at(-1) ?? 0, Math.max(0, ...now.sends.map((s) => s.offerVersion ?? 0))],
    ['Is it met', CRITERION_LABEL[then.criterionResult.state], CRITERION_LABEL[now.criterionResult.state]], ['Answer', ANSWER_LABEL[then.answer], ANSWER_LABEL[now.answer]]
  ]
  const changed = lines.filter(([, x, y]) => x !== y)
  if (changed.length === 0) return <Hint>The figures are the same. A label, a link or the details of a record changed.</Hint>
  return <Table label="Then and now" head={['', 'Then', 'Now']}>{changed.map(([label, x, y]) => <tr key={label}><td>{label}</td><td>{x}</td><td>{y}</td></tr>)}</Table>
}
