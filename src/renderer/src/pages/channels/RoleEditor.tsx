import { useState } from 'react'
import type { Account, AccountRole } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Button, ConfirmAction, ErrorNote, Field, useOpenForm } from '../../ui'
import { AccountBlock } from './AccountBlock'

export const ROLE_NAME_LIMIT = 40
export const ROLE_VOICE_LIMIT = 280

/**
 * The role of an account (DEC-010): a short name and a voice. Drafts for the channels that use this account are written in that
 * voice. Without a role the account uses the channel's reply style. Setting, changing and removing a role changes nothing on any platform.
 */
export function RoleEditor({ account }: { account: Account }) {
  const form = useRoleForm(account)

  // A login that belongs to a profile speaks as the profile does: the role is changed there.
  if (account.profileId) return <RoleOfProfile account={account} />

  return (
    <AccountBlock
      step={1}
      title="Role (optional)"
      summary={account.role ? <RoleLine role={account.role} /> : <span className="muted">No role. The account then writes in the reply style of the channel it is used in.</span>}
      testId={`account-role-${account.id}`}
      actions={
        !form.editing && (
          <Button onClick={form.open} data-testid={`account-role-edit-${account.id}`}>
            {account.role ? 'Change role' : 'Add a role'}
          </Button>
        )
      }
    >
      {form.editing && <RoleForm account={account} form={form} />}
    </AccountBlock>
  )
}

/** The role being written: it starts from the saved one each time the form is opened, and the form closes when the role is saved. */
function useRoleForm(account: Account) {
  const [editing, setEditing] = useState(false)
  // The open form owns the filled button of the screen.
  const saveVariant = useOpenForm(editing)
  const [name, setName] = useState(account.role?.name ?? '')
  const [voice, setVoice] = useState(account.role?.voice ?? '')
  const [save, saving] = useAction((role: { name: string; voice: string } | null) => call('accounts.setRole', { accountId: account.id, role }))

  function open(): void {
    setName(account.role?.name ?? '')
    setVoice(account.role?.voice ?? '')
    setEditing(true)
  }

  async function submit(role: { name: string; voice: string } | null): Promise<void> {
    if (await save(role)) setEditing(false)
  }

  return { editing, open, close: () => setEditing(false), saveVariant, name, setName, voice, setVoice, submit, saving }
}
type RoleFormState = ReturnType<typeof useRoleForm>

function RoleForm({ account, form }: { account: Account; form: RoleFormState }) {
  const { saveVariant, name, voice, submit, saving, close } = form
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault()
        if (name.trim()) void submit({ name: name.trim(), voice: voice.trim() })
      }}
      data-testid={`account-role-form-${account.id}`}
    >
      <RoleFields accountId={account.id} form={form} />
      <div className="row">
        <Button variant={saveVariant} type="submit" disabled={!name.trim() || saving.busy} data-testid={`account-role-save-${account.id}`}>
          {saving.busy ? 'Saving…' : 'Save role'}
        </Button>
        {account.role && <RemoveRole accountId={account.id} onRemove={() => submit(null)} disabled={saving.busy} />}
        <Button onClick={close} disabled={saving.busy}>
          Cancel
        </Button>
      </div>
      <ErrorNote error={saving.error} />
    </form>
  )
}

function RoleLine({ role }: { role: AccountRole }) {
  return (
    <>
      <strong>{role.name}</strong> <span>{role.voice || 'No voice written yet.'}</span>
    </>
  )
}

/** The role as the profile of the account gives it: shown, not changed here. */
function RoleOfProfile({ account }: { account: Account }) {
  return (
    <AccountBlock
      step={1}
      title="Role"
      testId={`account-role-${account.id}`}
      summary={
        account.role ? (
          <>
            <RoleLine role={account.role} /> <span className="muted">· from the profile (step 2)</span>
          </>
        ) : (
          <span className="muted">No role. It is set in the profile (step 2), and then it is the same on every platform of the profile.</span>
        )
      }
    />
  )
}

function RoleFields({ accountId, form }: { accountId: string; form: RoleFormState }) {
  return (
    <div className="form-row">
      <Field label="Role name" hint="For example astrologer or developer.">
        <input className="input" value={form.name} maxLength={ROLE_NAME_LIMIT} onChange={(e) => form.setName(e.target.value)} data-testid={`account-role-name-${accountId}`} />
      </Field>
      <Field label="Voice" hint={`How this account writes and what it may talk about. Up to ${ROLE_VOICE_LIMIT} characters.`}>
        <textarea className="input short" value={form.voice} maxLength={ROLE_VOICE_LIMIT} onChange={(e) => form.setVoice(e.target.value)} data-testid={`account-role-voice-${accountId}`} />
      </Field>
    </div>
  )
}

function RemoveRole({ accountId, onRemove, disabled }: { accountId: string; onRemove: () => Promise<void>; disabled: boolean }) {
  return (
    <ConfirmAction
      label="Remove role"
      variant="ghost"
      question="Removes this role. The account then writes in the reply style of each channel it is used in."
      confirmLabel="Remove role"
      busyLabel="Removing…"
      cancelLabel="Keep role"
      onConfirm={onRemove}
      disabled={disabled}
      testId={`account-role-remove-${accountId}`}
      confirmTestId={`account-role-remove-confirm-${accountId}`}
    />
  )
}
