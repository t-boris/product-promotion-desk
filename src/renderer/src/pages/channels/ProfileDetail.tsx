import { useEffect, useState } from 'react'
import type { Account, PlatformInfo, Product, Profile, ProfileFields, ProfileGender, ProfileKind } from '../../../../shared/types'
import { fieldsOf, profileLine, sameFields } from '../../../../shared/profile'
import { AiProgressPanel } from '../../AiProgress'
import { FileLoader, useFileDrop } from '../../FileLoader'
import { call, useAction } from '../../hooks'
import { ViewableImage } from '../../pictures/ViewableImage'
import { drawnPicture, profilePicture } from '../../pictures/picture-viewer'
import { Badge, Button, Card, ConfirmAction, ErrorNote, Field, ObjectHeader, SegmentedControl } from '../../ui'
import { productLabels } from '../products/product-labels'
import { ProfileAccounts } from './ProfileAccounts'
import { ROLE_NAME_LIMIT, ROLE_VOICE_LIMIT } from './RoleEditor'
import { platformLabel } from './model'

const GENDER_LABEL: Record<ProfileGender, string> = { female: 'Female', male: 'Male', other: 'Other' }
export const PURPOSE_LIMIT = 400

/** What the owner is editing: the person or brand identity, and the few settings around it. */
interface Draft {
  kind: ProfileKind
  label: string
  purpose: string
  roleName: string
  roleVoice: string
  platforms: string[]
  productId: string
  fields: ProfileFields
}

const draftOf = (profile: Profile): Draft => ({
  kind: profile.kind,
  label: profile.label,
  purpose: profile.purpose,
  roleName: profile.role?.name ?? '',
  roleVoice: profile.role?.voice ?? '',
  platforms: profile.platforms,
  productId: profile.productId ?? '',
  fields: fieldsOf(profile)
})

const sameList = (a: string[], b: string[]): boolean => a.length === b.length && a.every((item) => b.includes(item))

/**
 * One profile (DEC-019): a person made once, for a purpose. The AI proposes the whole person as a strategy (name, age, place, about-text,
 * picture), every choice with its reason; the owner edits and approves it once. The accounts of this profile are its logins on platforms
 * (one per platform); a mission types only what is approved here.
 */
export function ProfileDetail({
  profile,
  accounts,
  platforms,
  products,
  onOpenAccount
}: {
  profile: Profile
  accounts: Account[]
  platforms: PlatformInfo[]
  products: Product[]
  onOpenAccount: (accountId: string) => void
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(profile))
  const [editing, setEditing] = useState(false)
  const [picture, setPicture] = useState<string | null>(null)
  const [cover, setCover] = useState<string | null>(null)
  const labels = productLabels(products)

  // What the screen holds follows what is stored whenever that changes (a proposal, a save, a new picture); only a new stored version resets what the owner is typing.
  const version = `${profile.id}:${profile.updatedAt}`
  useEffect(() => {
    setDraft(draftOf(profile))
  }, [version])

  const hasPicture = profile.hasPicture
  useEffect(() => {
    let current = true
    if (!hasPicture) setPicture(null)
    else void call('profiles.picture', { id: profile.id }).then((result) => current && setPicture(result?.dataUrl ?? null))
    return () => {
      current = false
    }
  }, [profile.id, hasPicture, version])

  const hasCover = profile.hasCover
  useEffect(() => {
    let current = true
    if (!hasCover) setCover(null)
    else void call('profiles.cover', { id: profile.id }).then((result) => current && setCover(result?.dataUrl ?? null))
    return () => {
      current = false
    }
  }, [profile.id, hasCover, version])

  const stored = draftOf(profile)
  const dirty =
    draft.kind !== stored.kind ||
    draft.label.trim() !== stored.label ||
    draft.purpose.trim() !== stored.purpose ||
    draft.roleName.trim() !== stored.roleName ||
    draft.roleVoice.trim() !== stored.roleVoice ||
    draft.productId !== stored.productId ||
    !sameList(draft.platforms, stored.platforms) ||
    !sameFields(draft.fields, stored.fields)
  const roleIncomplete = draft.roleName.trim() === '' && draft.roleVoice.trim() !== ''
  const isBusiness = draft.kind === 'business'
  const storedIsBusiness = profile.kind === 'business'

  const persist = async (): Promise<void> => {
    if (!dirty) return
    await call('profiles.save', {
      id: profile.id,
      kind: draft.kind,
      profile: draft.fields,
      label: draft.label.trim(),
      purpose: draft.purpose.trim(),
      role: draft.roleName.trim() ? { name: draft.roleName.trim(), voice: draft.roleVoice.trim() } : null,
      platforms: draft.platforms,
      productId: draft.productId || null
    })
  }

  const [propose, proposing] = useAction(async () => {
    await persist()
    await call('profiles.propose', { id: profile.id, purpose: draft.purpose.trim() || undefined })
    setEditing(false)
  })
  const [save, saving] = useAction(() => persist())
  const [approve, approving] = useAction(async () => {
    await persist()
    await call('profiles.approve', { id: profile.id })
    setEditing(false)
  })
  const [makePicture, making] = useAction(async () => {
    await persist()
    await call('profiles.makePicture', { id: profile.id })
  })
  const [useFile, usingFile] = useAction(async (path: string) => {
    await persist()
    await call('profiles.setPicture', { id: profile.id, path: path.trim() })
  })
  const [makeCover, makingCover] = useAction(async () => {
    await persist()
    await call('profiles.makeCover', { id: profile.id, idea: draft.fields.coverIdea?.trim() || undefined })
  })
  const [useCoverFile, usingCoverFile] = useAction(async (path: string) => {
    await persist()
    await call('profiles.setCover', { id: profile.id, path: path.trim() })
  })
  const [remove, removing] = useAction(async () => {
    // The list drops the profile on its next answer and the screen shows the row that took its place.
    await call('profiles.remove', { id: profile.id })
  })

  const busy = proposing.busy || saving.busy || approving.busy || making.busy || usingFile.busy || makingCover.busy || usingCoverFile.busy
  // A picture file dropped anywhere on the picture and its buttons is used at once, like the one chosen with the button.
  const pictureDrop = useFileDrop('picture', ([path]) => void useFile(path), busy)
  const coverDrop = useFileDrop('picture', ([path]) => void useCoverFile(path), busy)
  const error = proposing.error ?? saving.error ?? approving.error ?? making.error ?? usingFile.error ?? makingCover.error ?? usingCoverFile.error ?? removing.error
  const approved = profile.status === 'approved'
  const hasPerson = profile.displayName !== '' || profile.strategy !== ''
  const open = !hasPerson || !approved || editing
  // The one filled button, by stage: "Propose a profile" for a profile with no person, "Approve" for a proposal (or a change) waiting for the
  // owner, and, once the person is approved, "Make an account" in the accounts below. The form's buttons are only drawn while it is open.
  const showApprove = open && hasPerson && (!approved || dirty)
  const formFilled = (open && !hasPerson) || showApprove

  const setField = <K extends keyof ProfileFields>(key: K, value: ProfileFields[K]): void => setDraft((d) => ({ ...d, fields: { ...d.fields, [key]: value } }))
  const togglePlatform = (key: string): void => setDraft((d) => ({ ...d, platforms: d.platforms.includes(key) ? d.platforms.filter((p) => p !== key) : [...d.platforms, key] }))
  /** The reason the AI gave for a value, shown only while the value is still the one it proposed. */
  const why = (key: keyof ProfileFields): string | undefined => (draft.fields[key] === profile[key] ? profile.reasons[key] : undefined)
  const input = (key: Exclude<keyof ProfileFields, 'gender'>, label: string, limit: number, placeholder?: string, long = false) => (
    <Field label={label} hint={why(key)}>
      {long ? (
        <textarea className="input short" value={draft.fields[key] ?? ''} maxLength={limit} onChange={(e) => setField(key, e.target.value)} data-testid={`profile-${key}-${profile.id}`} />
      ) : (
        <input className="input" value={draft.fields[key] ?? ''} maxLength={limit} placeholder={placeholder} onChange={(e) => setField(key, e.target.value)} data-testid={`profile-${key}-${profile.id}`} />
      )}
    </Field>
  )

  return (
    <div className="pane" data-testid={`profile-${profile.id}`}>
      <ObjectHeader
        title={profile.label}
        meta={
          <>
            <span data-testid={`profile-kind-badge-${profile.id}`}>
              <Badge tone={storedIsBusiness ? 'info' : 'neutral'}>{storedIsBusiness ? 'Business profile' : 'Personal profile'}</Badge>
            </span>
            {!hasPerson ? (
              <span className="dot-line">
                <span className="dot" aria-hidden="true" />
                {storedIsBusiness ? 'No brand identity yet' : 'No person yet'}
              </span>
            ) : approved ? (
              <span className="dot-line">
                <span className="dot good" aria-hidden="true" />
                Approved
              </span>
            ) : (
              <Badge tone="warn">Proposed</Badge>
            )}
            <p data-testid={`profile-state-${profile.id}`}>
              {hasPerson ? (
                <>
                  <strong>{profileLine(profile, new Date())}</strong>
                  {!approved && <span className="muted"> · waits for your decision</span>}
                </>
              ) : (
                <span className="muted">
                  {storedIsBusiness
                    ? 'The AI proposes the official brand identity (brand name, handle, bio, website, brand avatar) from your product passport, and you decide.'
                    : 'The AI proposes the whole person (name, age, place, about-text, picture) from what the profile is for, and you decide.'}
                </span>
              )}
            </p>
          </>
        }
        actions={
          hasPerson && approved && !editing ? (
            <Button onClick={() => setEditing(true)} data-testid={`profile-edit-${profile.id}`}>
              Change
            </Button>
          ) : undefined
        }
      />

      {open && (
        <Card>
          <div className="stack" data-testid={`profile-form-${profile.id}`}>
            <Field
              label="Profile type"
              hint={
                isBusiness
                  ? 'Official product/brand identity. New accounts default to Platform API (Pages / Professional accounts) where supported, with no fictional human details or personal-life posts.'
                  : 'Individual human person (e.g. you as founder/co-founder). On Facebook you can run a Public Founder Page (Platform API) under your real Facebook login or use Web browser for personal groups; Instagram Creator and Threads also support Platform API.'
              }
            >
              <SegmentedControl<ProfileKind>
                label="Profile type"
                name={`profile-kind-${profile.id}`}
                testIdPrefix={`profile-kind-${profile.id}-`}
                value={draft.kind}
                onChange={(next) => setDraft({ ...draft, kind: next })}
                options={[
                  { value: 'business', label: 'Business profile' },
                  { value: 'personal', label: 'Personal profile' }
                ]}
              />
            </Field>
            <div className="form-row">
              <Field label="Name of the profile" hint="Only for you.">
                <input className="input" value={draft.label} maxLength={80} onChange={(e) => setDraft({ ...draft, label: e.target.value })} data-testid={`profile-label-${profile.id}`} />
              </Field>
              <Field label={isBusiness ? 'Product' : 'Product (optional)'} hint="Its approved passport feeds the proposal.">
                <select className="input" value={draft.productId} onChange={(e) => setDraft({ ...draft, productId: e.target.value })} data-testid={`profile-product-${profile.id}`}>
                  <option value="">No product</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {labels.get(p.id) ?? p.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field
              label="What this profile is for"
              hint={
                isBusiness
                  ? 'Your words: the AI plans the official brand identity around it. Change it and press “Propose again” to refresh.'
                  : 'Your words: the AI plans the person around it. Change it and press “Propose again” for a new person.'
              }
            >
              <textarea className="input short" value={draft.purpose} maxLength={PURPOSE_LIMIT} onChange={(e) => setDraft({ ...draft, purpose: e.target.value })} data-testid={`profile-purpose-${profile.id}`} />
            </Field>
            <Field
              label="Platforms (optional)"
              hint={
                isBusiness
                  ? 'Where this brand will have official Pages or API accounts. An account for each can be made below.'
                  : 'Where this person will have accounts. The AI plans the person for all of them; an account is made for each below.'
              }
            >
              <div className="toggle-group" data-testid={`profile-platforms-${profile.id}`}>
                {platforms.map((p) => (
                  <Button key={p.platform} onClick={() => togglePlatform(p.platform)} aria-pressed={draft.platforms.includes(p.platform)} data-testid={`profile-platform-${p.platform}-${profile.id}`}>
                    {p.label}
                  </Button>
                ))}
              </div>
            </Field>
            <div className="form-row">
              <Field label="Role (optional)" hint={isBusiness ? 'The brand voice on every platform, for example official brand or studio.' : 'The same voice on every platform, for example astrologer or developer.'}>
                <input className="input" value={draft.roleName} maxLength={ROLE_NAME_LIMIT} onChange={(e) => setDraft({ ...draft, roleName: e.target.value })} data-testid={`profile-role-name-${profile.id}`} />
              </Field>
              <Field label="Voice (optional)" hint={`How this ${isBusiness ? 'brand' : 'person'} writes and what it may talk about. Up to ${ROLE_VOICE_LIMIT} characters.`}>
                <textarea className="input short" value={draft.roleVoice} maxLength={ROLE_VOICE_LIMIT} onChange={(e) => setDraft({ ...draft, roleVoice: e.target.value })} data-testid={`profile-role-voice-${profile.id}`} />
              </Field>
            </div>
            {roleIncomplete && <p className="muted small">Give the role a name, or clear the voice.</p>}
            {profile.strategy && (
              <div className="note" data-testid={`profile-strategy-${profile.id}`}>
                <strong>Strategy of the AI.</strong> {profile.strategy}
              </div>
            )}
            {hasPerson && (
              <div className="profile-grid">
                <div className="profile-media-stack">
                  <div className={`profile-picture${pictureDrop.over ? ' file-over' : ''}`} {...pictureDrop.handlers} data-testid={`profile-picture-${profile.id}`}>
                    <div className="profile-thumb">{picture ? <ViewableImage src={picture} alt="Profile" picture={profilePicture(profile.id, picture)} /> : <span className="muted small">{isBusiness ? 'No logo yet' : 'No picture yet'}</span>}</div>
                    <Button variant="secondary" onClick={() => void makePicture()} disabled={busy || !draft.fields.pictureIdea.trim()} data-testid={`profile-picture-make-${profile.id}`}>
                      {making.busy ? 'Making it…' : hasPicture ? 'Create new' : isBusiness ? 'Create avatar' : 'Create picture'}
                    </Button>
                    <FileLoader purpose="picture" label="Picture" compact buttonLabel={usingFile.busy ? 'Checking…' : 'Use my own file…'} onChoose={([path]) => void useFile(path)} disabled={busy} testId={`profile-picture-own-${profile.id}`} />
                    {pictureDrop.notice && (
                      <span className="hint" role="status">
                        {pictureDrop.notice}
                      </span>
                    )}
                  </div>
                  <div className={`profile-picture${coverDrop.over ? ' file-over' : ''}`} {...coverDrop.handlers} data-testid={`profile-cover-${profile.id}`}>
                    <div className="profile-cover-thumb">
                      {cover ? <ViewableImage src={cover} alt="Page cover" picture={drawnPicture(cover, 'Page cover', 'Page cover')} /> : <span className="muted small">No Page cover yet</span>}
                    </div>
                    <Button variant="secondary" onClick={() => void makeCover()} disabled={busy} data-testid={`profile-cover-make-${profile.id}`}>
                      {makingCover.busy ? 'Making cover…' : hasCover ? 'Create new cover' : 'Create Page cover'}
                    </Button>
                    <FileLoader purpose="picture" label="Page cover" compact buttonLabel={usingCoverFile.busy ? 'Checking…' : 'Use my own cover…'} onChoose={([path]) => void useCoverFile(path)} disabled={busy} testId={`profile-cover-own-${profile.id}`} />
                    {coverDrop.notice && (
                      <span className="hint" role="status">
                        {coverDrop.notice}
                      </span>
                    )}
                  </div>
                </div>
                <div>
                  {!isBusiness && (
                    <div className="form-row">
                      {input('firstName', 'First name', 40)}
                      {input('lastName', 'Last name', 40)}
                    </div>
                  )}
                  {input('displayName', isBusiness ? 'Brand / business name' : 'Name shown on the platform', 60)}
                  {input('username', isBusiness ? 'Handle / user name' : 'User name', 30)}
                  {!isBusiness && (
                    <div className="form-row">
                      {input('birthDate', 'Birth date', 10, 'YYYY-MM-DD')}
                      <Field label="Gender" hint={why('gender')}>
                        <select className="input" value={draft.fields.gender} onChange={(e) => setField('gender', e.target.value as ProfileGender)} data-testid={`profile-gender-${profile.id}`}>
                          {(Object.keys(GENDER_LABEL) as ProfileGender[]).map((gender) => (
                            <option key={gender} value={gender}>
                              {GENDER_LABEL[gender]}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </div>
                  )}
                  {input('place', isBusiness ? 'Location / region (optional)' : 'Place', 80)}
                  {input('about', isBusiness ? 'About / brand bio' : 'About', 500, undefined, true)}
                  {input('website', 'Website (optional)', 200, 'https://…')}
                  {input('pictureIdea', isBusiness ? 'Brand avatar / emblem idea' : 'What the picture shows', 300, undefined, true)}
                  {input('coverIdea', 'Page cover banner idea (optional)', 300, undefined, true)}
                </div>
              </div>
            )}
            <div className="row">
              <Button variant={hasPerson ? 'secondary' : 'primary'} onClick={() => void propose()} disabled={busy || roleIncomplete} data-testid={`profile-propose-${profile.id}`}>
                {proposing.busy ? 'The AI is thinking…' : hasPerson ? 'Propose again' : isBusiness ? 'Propose brand profile' : 'Propose a profile'}
              </Button>
              <Button onClick={() => void save()} disabled={busy || !dirty || roleIncomplete} data-testid={`profile-save-${profile.id}`}>
                {saving.busy ? 'Saving…' : 'Save changes'}
              </Button>
              {hasPerson && approved && (
                <Button onClick={() => (setDraft(draftOf(profile)), setEditing(false))} disabled={busy} data-testid={`profile-cancel-${profile.id}`}>
                  Cancel
                </Button>
              )}
              {showApprove && (
                <Button variant="primary" onClick={() => void approve()} disabled={busy || roleIncomplete} data-testid={`profile-approve-${profile.id}`}>
                  {approving.busy ? 'Approving…' : 'Approve'}
                </Button>
              )}
            </div>
            <p className="muted small">
              {isBusiness
                ? '“Propose again” replaces the brand identity above with a new one. A mission types only an approved profile.'
                : '“Propose again” replaces the person above with a new one. A mission types only an approved profile.'}
            </p>
          </div>
        </Card>
      )}
      <AiProgressPanel subject={profile.id} />
      <ErrorNote error={error} />

      <ProfileAccounts profile={profile} accounts={accounts} platforms={platforms} onOpenAccount={onOpenAccount} main={!formFilled} />

      <div className="row">
        <ConfirmAction
          label="Remove this profile"
          variant="ghost"
          question="Removes this profile with its strategy and picture. This cannot be undone."
          confirmLabel="Remove profile"
          busyLabel="Removing…"
          onConfirm={() => remove()}
          disabled={accounts.length > 0}
          testId={`profile-remove-${profile.id}`}
          confirmTestId={`profile-remove-confirm-${profile.id}`}
        />
        {accounts.length > 0 && <span className="muted small">It has {accounts.length} account{accounts.length === 1 ? '' : 's'}: take them out of the profile first ({accounts.map((a) => platformLabel(a.platform, platforms)).join(', ')}).</span>}
      </div>
    </div>
  )
}
