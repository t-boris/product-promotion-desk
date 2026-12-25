import type { ProfileFields, ProfileGender } from '../../../../shared/types'
import { Field } from '../../ui'
import { ProfileImages } from './ProfileImages'
import { PROFILE_WORDS } from './profile-words'
import type { ProfileEditor } from './useProfileEditor'

const GENDER_LABEL: Record<ProfileGender, string> = { female: 'Female', male: 'Male', other: 'Other' }

/** The person or the brand as the AI proposed it, every value open to the owner's change. A brand has no first name, birth date or gender. */
export function ProfilePerson({ editor }: { editor: ProfileEditor }) {
  const isPerson = editor.draft.kind !== 'business'
  const words = PROFILE_WORDS[editor.draft.kind]
  return (
    <div className="profile-grid">
      <ProfileImages editor={editor} />
      <div>
        {isPerson && (
          <div className="form-row">
            <TextField editor={editor} name="firstName" label="First name" limit={40} />
            <TextField editor={editor} name="lastName" label="Last name" limit={40} />
          </div>
        )}
        <TextField editor={editor} name="displayName" label={words.displayName} limit={60} />
        <TextField editor={editor} name="username" label={words.username} limit={30} />
        {isPerson && (
          <div className="form-row">
            <TextField editor={editor} name="birthDate" label="Birth date" limit={10} placeholder="YYYY-MM-DD" />
            <GenderField editor={editor} />
          </div>
        )}
        <TextField editor={editor} name="place" label={words.place} limit={80} />
        <TextField editor={editor} name="about" label={words.about} limit={500} long />
        <TextField editor={editor} name="website" label="Website (optional)" limit={200} placeholder="https://…" />
        <TextField editor={editor} name="pictureIdea" label={words.pictureIdea} limit={300} long />
        <TextField editor={editor} name="coverIdea" label="Page cover banner idea (optional)" limit={300} long />
      </div>
    </div>
  )
}

/** The reason the AI gave for a value, shown only while the value is still the one it proposed. */
const why = ({ draft, profile }: ProfileEditor, key: keyof ProfileFields): string | undefined => (draft.fields[key] === profile[key] ? profile.reasons[key] : undefined)

interface TextFieldProps {
  editor: ProfileEditor
  name: Exclude<keyof ProfileFields, 'gender'>
  label: string
  limit: number
  placeholder?: string
  /** A text of several lines. */
  long?: boolean
}

function TextField({ editor, name, label, limit, placeholder, long = false }: TextFieldProps) {
  const value = editor.draft.fields[name] ?? ''
  const testId = `profile-${name}-${editor.profile.id}`
  return (
    <Field label={label} hint={why(editor, name)}>
      {long ? (
        <textarea className="input short" value={value} maxLength={limit} onChange={(e) => editor.setField(name, e.target.value)} data-testid={testId} />
      ) : (
        <input className="input" value={value} maxLength={limit} placeholder={placeholder} onChange={(e) => editor.setField(name, e.target.value)} data-testid={testId} />
      )}
    </Field>
  )
}

function GenderField({ editor }: { editor: ProfileEditor }) {
  return (
    <Field label="Gender" hint={why(editor, 'gender')}>
      <select className="input" value={editor.draft.fields.gender} onChange={(e) => editor.setField('gender', e.target.value as ProfileGender)} data-testid={`profile-gender-${editor.profile.id}`}>
        {(Object.keys(GENDER_LABEL) as ProfileGender[]).map((gender) => (
          <option key={gender} value={gender}>
            {GENDER_LABEL[gender]}
          </option>
        ))}
      </select>
    </Field>
  )
}
