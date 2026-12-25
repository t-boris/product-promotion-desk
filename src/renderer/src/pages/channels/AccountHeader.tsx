import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { Account } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Button, ErrorNote, ObjectHeader, useOpenForm } from '../../ui'
import { ACCOUNT_NAME_LIMIT, normalizeName, renameProblem } from './account-name'

/** The renaming of an account: whether its form is open, the name being typed, why it cannot be saved yet, and the save. */
function useRename(account: Account) {
  const [editing, setEditing] = useState(false)
  const saveVariant = useOpenForm(editing)
  const [draft, setDraft] = useState(account.label)
  const [save, saving] = useAction(async () => {
    await call('accounts.rename', { accountId: account.id, label: normalizeName(draft) })
    setEditing(false)
  })
  const problem = renameProblem(account.label, draft)

  function open(): void {
    setDraft(account.label)
    setEditing(true)
  }
  function submit(event: FormEvent): void {
    event.preventDefault()
    if (problem === null) void save()
  }
  return { editing, open, close: () => setEditing(false), draft, setDraft, problem, submit, saving, saveVariant }
}

/**
 * The header of an account: its name, a meta line under it, and "Rename" on the right. The name is the owner's own label for the login
 * (lists, headers, the channel pickers); renaming changes nothing on any platform. The open form owns the filled button of the screen.
 */
export function AccountHeader({ account, meta }: { account: Account; meta: ReactNode }) {
  const rename = useRename(account)

  return (
    <>
      <ObjectHeader
        title={account.label}
        meta={meta}
        actions={
          !rename.editing && (
            <Button onClick={rename.open} data-testid={`account-rename-${account.id}`}>
              Rename
            </Button>
          )
        }
      />
      {rename.editing && <RenameForm accountId={account.id} rename={rename} />}
      <ErrorNote error={rename.saving.error} />
    </>
  )
}

function RenameForm({ accountId, rename }: { accountId: string; rename: ReturnType<typeof useRename> }) {
  const { draft, setDraft, problem, submit, saving, saveVariant, close } = rename
  const input = useRef<HTMLInputElement>(null)

  // The form is drawn only while the name is being changed: it opens with the whole name selected.
  useEffect(() => {
    input.current?.select()
  }, [])

  return (
    <form className="pick-row" onSubmit={submit} data-testid={`account-rename-form-${accountId}`}>
      <input
        ref={input}
        className="input"
        value={draft}
        maxLength={ACCOUNT_NAME_LIMIT}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close()
        }}
        aria-label="Name of this account"
        autoComplete="off"
        data-testid={`account-rename-input-${accountId}`}
      />
      <Button variant={saveVariant} type="submit" disabled={problem !== null || saving.busy} data-testid={`account-rename-save-${accountId}`}>
        {saving.busy ? 'Saving…' : 'Save name'}
      </Button>
      <Button onClick={close} disabled={saving.busy} data-testid={`account-rename-cancel-${accountId}`}>
        Cancel
      </Button>
    </form>
  )
}
