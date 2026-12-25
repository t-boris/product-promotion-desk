import { useState } from 'react'
import type { Company, CompanyInput } from '../../../../shared/outreach'
import type { Id } from '../../../../shared/types'
import { Hint } from '../../ui'
import { FormBox, Text, useDesk } from './parts'

export const EMPTY_COMPANY: CompanyInput = { name: '', domain: '', segment: '', signal: '', signalUrl: '', feature: '', why: '', unknown: '', risk: '', conditions: '', client: '', project: '' }

/** What the form starts from when a known company is edited: only the fields the form has. */
export function companyInput(c: Company): CompanyInput {
  const fields = Object.keys(EMPTY_COMPANY) as (keyof CompanyInput)[]
  return { ...EMPTY_COMPANY, ...Object.fromEntries(fields.map((k) => [k, c[k as keyof Company]])), otherDomains: c.otherDomains }
}

export function CompanyForm({ id, initial, onClose }: { id: Id | null; initial: CompanyInput; onClose: () => void }) {
  const { run } = useDesk()
  const [form, setForm] = useState(initial)
  const [others, setOthers] = useState((initial.otherDomains ?? []).join(', '))
  const text = (key: keyof CompanyInput, label: string, rows?: number) => <Text label={label} rows={rows} value={String(form[key] ?? '')} onChange={(v) => setForm({ ...form, [key]: v })} testId={`outreach-company-${key}`} />
  return (
    <FormBox testId="outreach-company" disabled={!form.name.trim()} onCancel={onClose} onSubmit={() => run('outreach.company.save', { id, input: { ...form, otherDomains: others.split(/[\s,;]+/).filter(Boolean) } })}>
      <div className="outreach-fields">{text('name', 'Company')}{text('domain', 'Domain')}<Text label="Other domains of the company" value={others} onChange={setOthers} hint="Separated by commas." />{text('segment', 'Segment')}{text('signalUrl', 'Page of the public reason')}</div>
      {text('signal', 'Public reason to write', 2)}{text('feature', 'What you could show them', 2)}{text('why', 'Why it may be useful', 2)}{text('unknown', 'What is not known', 2)}
      <div className="outreach-fields">{text('risk', 'Risk')}{text('conditions', 'Conditions to respect in the letter')}{text('client', 'Its client in the public case')}{text('project', 'Project for that client')}</div>
      <Hint>The client is not the one you write to and not the one who pays you.</Hint>
    </FormBox>
  )
}
