import { useState } from 'react'
import type { Company, Contact } from '../../../../shared/outreach'
import { Badge, Button, Card, Hint } from '../../ui'
import { isBlocked } from './no-contact'
import { Choice, FormBox, Note, Text, moment, useDesk } from './parts'

/** The people of a company and which of them the letters go to. `editing`: the form of a contact is open. */
export function CompanyContacts({ c, editing, onEdit, onClose }: { c: Company; editing: boolean; onEdit: () => void; onClose: () => void }) {
  const { view, locked } = useDesk()
  const [contact, setContact] = useState<Partial<Contact>>({})
  const edit = (next: Partial<Contact>): void => {
    setContact(next)
    onEdit()
  }
  return (
    <Card title="Recipient" actions={!locked && <Button onClick={() => edit({ kind: 'personal' })}>Add a contact</Button>}>
      {c.contacts.length === 0 && !editing && <Hint>Nobody yet. Take an address the company publishes itself.</Hint>}
      {editing && <ContactForm companyId={c.id} contact={contact} onChange={setContact} onClose={onClose} />}
      <ul className="outreach-lines">
        {c.contacts.map((p) => <ContactLine key={p.id} c={c} p={p} onEdit={() => edit(p)} />)}
      </ul>
      {c.contacts.some((p) => isBlocked(view.noContact, p.email)) && <Note tone="warn">A person of this company asked not to be written to. This holds for their address in every campaign of the product. Another person of the company can be written to.</Note>}
    </Card>
  )
}

function ContactForm({ companyId, contact, onChange, onClose }: { companyId: string; contact: Partial<Contact>; onChange: (next: Partial<Contact>) => void; onClose: () => void }) {
  const { run } = useDesk()
  const shown = { name: contact.name ?? '', role: contact.role ?? '', email: contact.email ?? '', kind: contact.kind ?? 'personal', source: contact.source ?? '' }
  const set = (patch: Partial<Contact>): void => onChange({ ...contact, ...patch })
  const save = (): Promise<boolean> => run('outreach.contact.save', { companyId, input: { ...(contact.id ? { id: contact.id } : {}), ...shown } })
  return (
    <FormBox testId="outreach-contact" disabled={!shown.email.trim()} onCancel={onClose} onSubmit={save}>
      <div className="outreach-fields">
        <Text label="Name" value={shown.name} onChange={(next) => set({ name: next })} />
        <Text label="Role" value={shown.role} onChange={(next) => set({ role: next })} />
        <Text label="Address" type="email" value={shown.email} onChange={(next) => set({ email: next })} />
        <Choice label="Kind of address" value={shown.kind} onChange={(next) => set({ kind: next })} options={[['personal', 'Personal work address'], ['shared', 'Shared address']]} />
        <Text label="Where the address is published" value={shown.source} onChange={(next) => set({ source: next })} />
      </div>
    </FormBox>
  )
}

function ContactLine({ c, p, onEdit }: { c: Company; p: Contact; onEdit: () => void }) {
  const { view, locked } = useDesk()
  const blocked = isBlocked(view.noContact, p.email)
  return (
    <li>
      <div>
        <strong translate="no">{[p.name, p.role].filter(Boolean).join(' · ') || p.email}</strong>
        <div className="muted small" translate="no">{[p.email, p.source].filter(Boolean).join(' · ')}</div>
        <div className="row">
          {c.contactId === p.id && <Badge tone="info">Letters go here</Badge>}
          <Badge tone={p.confirmedAt ? 'good' : 'warn'}>{p.confirmedAt ? 'Address checked' : 'Address not checked'}</Badge>
          {p.confirmedAt && <span className="muted small">{moment(p.confirmedAt, view.campaign.watch.timezone)}</span>}
          <Badge>{p.kind === 'shared' ? 'Shared address' : 'Personal work address'}</Badge>
          {blocked && <Badge tone="bad">Do not write</Badge>}
        </div>
      </div>
      {!locked && <ContactActions c={c} p={p} blocked={blocked} onEdit={onEdit} />}
    </li>
  )
}

function ContactActions({ c, p, blocked, onEdit }: { c: Company; p: Contact; blocked: boolean; onEdit: () => void }) {
  const { run, busy } = useDesk()
  const act = (action: 'confirm' | 'choose' | 'remove'): void => void run('outreach.contact', { companyId: c.id, contactId: p.id, action })
  return (
    <div className="row">
      {!p.confirmedAt && <Button disabled={busy || !p.source} title={p.source ? undefined : 'Say where the address is published first'} onClick={() => act('confirm')}>I checked it</Button>}
      {c.contactId !== p.id && !blocked && <Button disabled={busy} onClick={() => act('choose')}>Write to this person</Button>}
      <Button variant="quiet" onClick={onEdit}>Edit</Button>
      <Button variant="quiet" disabled={busy} onClick={() => act('remove')}>Remove</Button>
    </div>
  )
}
