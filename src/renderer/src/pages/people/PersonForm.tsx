import { useEffect, useState } from 'react'
import { MAX_HANDLE, MAX_NOTE, MAX_OWED, MAX_SOURCE, MAX_TESTIMONIAL, MAX_WHERE, PERMISSIONS, PERMISSION_LABEL, emptyPerson, personChanged, type Person, type PersonDetail, type PersonFields } from '../../../../shared/people'
import { call, useAction } from '../../hooks'
import { Button, Card, ErrorNote, Field, Hint } from '../../ui'
import { JoinPerson } from './PersonJoin'
import { fieldsOf, savedFields, type Locale } from './people-view'

type KnownPlatforms = readonly { platform: string; label: string }[]

/** What is typed in the form and how a field changes it; `busy` while something is being saved or removed. */
interface FormFields {
  form: PersonFields
  set: (patch: Partial<PersonFields>) => void
  busy: boolean
}

/** The form of a person as it is typed, and the owner's two actions on it: save and remove. */
function usePersonForm({ productId, person, start, onSaved, onGone }: { productId: string; person: Person | null; start: Partial<PersonFields> | null; onSaved: (id: string) => void; onGone: () => void }) {
  const kept = person ? fieldsOf(person) : emptyPerson()
  const [form, setForm] = useState<PersonFields>(person ? kept : { ...kept, ...start })
  const stamp = person?.updatedAt ?? ''
  useEffect(() => {
    if (person) setForm(fieldsOf(person))
    // The form follows the kept entry when it changes underneath (a save): only its stamp is watched, so what the application reads meanwhile
    // (a new comment, a follow) never takes away what is being typed.
  }, [stamp])
  const [save, saving] = useAction(async (fields: PersonFields) => {
    const saved = await call('people.save', {
      productId,
      id: person?.id ?? null,
      ...savedFields(fields, person?.origin ?? null)
    })
    onSaved(saved.id)
  })
  const [remove, removing] = useAction(async () => {
    if (!person) return
    await call('people.remove', { id: person.id })
    onGone()
  })
  const set = (patch: Partial<PersonFields>): void => setForm((current) => ({ ...current, ...patch }))
  const changed = personChanged(form, kept)
  return { form, set, kept, changed, save, saving, remove, removing }
}

/** The name and the platform, asked only for a person the owner types. */
function WhoFields({ fields: { form, set, busy }, isNew }: { fields: FormFields; isNew: boolean }) {
  return (
    <div className="people-pair">
      <Field label="Who" hint="A name or a handle, as you know them.">
        <input className="input" value={form.handle} maxLength={MAX_HANDLE} onChange={(e) => set({ handle: e.target.value })} disabled={busy} autoFocus={isNew} data-testid="person-handle" />
      </Field>
      <Field label="Platform (optional)">
        <input className="input" value={form.platform} maxLength={40} onChange={(e) => set({ platform: e.target.value })} disabled={busy} placeholder="Reddit, Instagram, a fair…" data-testid="person-platform" />
      </Field>
    </div>
  )
}

/** Where they met, what was said and what is owed. `owes`: the kept entry says something is owed, so it can be marked done in one press. */
function NotesCard({ fields, person, owes, onOwedDone }: { fields: FormFields; person: Person | null; owes: boolean; onOwedDone: () => void }) {
  const { form, set, busy } = fields
  const met = person?.origin === 'app'
  return (
    <Card title="My notes">
      {!met && <WhoFields fields={fields} isNew={person === null} />}
      <Field label="Where you met (optional)">
        <input className="input" value={form.where} maxLength={MAX_WHERE} onChange={(e) => set({ where: e.target.value })} disabled={busy} placeholder="A community, a thread, an event" data-testid="person-where" />
      </Field>
      <Field label="What was said">
        <textarea className="input short" value={form.note} maxLength={MAX_NOTE} onChange={(e) => set({ note: e.target.value })} disabled={busy} data-testid="person-note" />
      </Field>
      <Field label="What I owe" hint="Empty when nothing is owed.">
        <input className="input" value={form.owed} maxLength={MAX_OWED} onChange={(e) => set({ owed: e.target.value })} disabled={busy} data-testid="person-owed" />
      </Field>
      {owes && (
        <Button onClick={onOwedDone} disabled={busy} data-testid="person-owed-done">
          Done, nothing owed
        </Button>
      )}
      <Hint>These are your own notes: the application gives none of them to the AI and posts none of them.</Hint>
    </Card>
  )
}

/** Their words about the product, where they said them, and whether the words may be quoted. */
function TestimonialCard({ fields: { form, set, busy } }: { fields: FormFields }) {
  return (
    <Card title="Their words about the product">
      <Field label="Testimonial (optional)" hint="Their words, as they wrote them.">
        <textarea className="input short" value={form.testimonial} maxLength={MAX_TESTIMONIAL} onChange={(e) => set({ testimonial: e.target.value })} disabled={busy} data-testid="person-testimonial" />
      </Field>
      <Field label="Where they said it (address, optional)">
        <input className="input" value={form.testimonialSource} maxLength={MAX_SOURCE} onChange={(e) => set({ testimonialSource: e.target.value })} disabled={busy} placeholder="https://…" data-testid="person-source" />
      </Field>
      <div className="people-permission" role="radiogroup" aria-label="Permission to quote">
        <span className="muted">Permission to quote:</span>
        {PERMISSIONS.map((id) => (
          <label key={id} className="people-radio">
            <input type="radio" name="person-permission" checked={form.permission === id} onChange={() => set({ permission: id })} disabled={busy || form.testimonial.trim() === ''} data-testid={`person-permission-${id}`} /> {PERMISSION_LABEL[id]}
          </label>
        ))}
      </div>
      <Hint>Only words with “Given” are marked as usable. The application never quotes anybody by itself.</Hint>
    </Card>
  )
}

const REMOVE_WORDS = { ask: 'Remove from the list', yes: 'Yes, remove', busy: 'Removing…' }
const DELETE_WORDS = { ask: 'Delete', yes: 'Yes, delete', busy: 'Deleting…' }

/** Takes the person off the list after asking once: one the application met is not added again, one typed by hand is deleted for good. */
function RemovePerson({ person, busy, removing, onRemove }: { person: Person; busy: boolean; removing: boolean; onRemove: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const met = person.origin === 'app'
  const words = met ? REMOVE_WORDS : DELETE_WORDS
  if (!confirming) {
    return (
      <Button onClick={() => setConfirming(true)} disabled={busy} data-testid="person-delete">
        {words.ask}
      </Button>
    )
  }
  return (
    <>
      {met ? <span data-testid="person-remove-says">They will not be added again.</span> : <span>Delete {person.handle} for good?</span>}
      <Button onClick={onRemove} disabled={busy} data-testid="person-delete-yes">
        {removing ? words.busy : words.yes}
      </Button>
      <Button variant="quiet" onClick={() => setConfirming(false)}>
        Keep
      </Button>
    </>
  )
}

/**
 * The owner's own notes on a person: where they met, what was said, what is owed, their words about the product and the permission to quote them.
 * The name and the platform are fields for a person the owner types (a new one, or one added by hand); for a person the application met they are
 * the site's own and are not asked. Save is offered only when something differs from what is kept.
 */
export function PersonForm({ productId, person, start, knownPlatforms, locale, onSaved, onGone, onJoined }: { productId: string; person: Person | null; knownPlatforms: KnownPlatforms; locale: Locale; onJoined: (detail: PersonDetail) => void; /** What a new person's form starts with (a comment in the Feed); nothing is kept until Add. */ start: Partial<PersonFields> | null; onSaved: (id: string) => void; onGone: () => void }) {
  const { form, set, kept, changed, save, saving, remove, removing } = usePersonForm({ productId, person, start, onSaved, onGone })
  const busy = saving.busy || removing.busy
  const fields: FormFields = { form, set, busy }
  return (
    <div className="stack" data-testid="person-form">
      {/* The same human on another platform: not for a person who is not kept yet. Above the notes, where it is seen without scrolling the form. */}
      {person && <JoinPerson person={person} blocked={changed} knownPlatforms={knownPlatforms} locale={locale} onJoined={onJoined} />}
      <NotesCard fields={fields} person={person} owes={person !== null && kept.owed !== ''} onOwedDone={() => void save({ ...form, owed: '' })} />
      <TestimonialCard fields={fields} />
      <div className="people-actions">
        <Button variant="primary" onClick={() => void save(form)} disabled={busy || form.handle.trim() === '' || !changed} data-testid="person-save">
          {saving.busy ? 'Saving…' : person ? 'Save' : 'Add'}
        </Button>
        {person && <RemovePerson person={person} busy={busy} removing={removing.busy} onRemove={() => void remove()} />}
      </div>
      <ErrorNote error={saving.error ?? removing.error} />
    </div>
  )
}
