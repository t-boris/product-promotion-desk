import { useState, type FormEvent } from 'react'
import { generatePassword } from '../../../../shared/password'
import type { Account } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { useOpenForm } from '../../ui'

/** The saved password of an account on the screen: the form that changes it, and showing, copying and removing the saved one. */
export function useAccountPassword(account: Account) {
  const [editing, setEditing] = useState(false)
  // The open form owns the filled button while it is the form opened last; the resting "Save a password" is filled only while it is the account's next step.
  const saveVariant = useOpenForm(editing)
  const [loginName, setLoginName] = useState(account.loginName ?? account.email ?? '')
  const [password, setPassword] = useState('')
  const [revealed, setRevealed] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const [save, saving] = useAction(async () => {
    await call('vault.savePassword', { accountId: account.id, loginName: loginName.trim(), password })
    setPassword('')
    setEditing(false)
    setRevealed(null)
  })
  const [remove, removing] = useAction(async () => {
    await call('vault.removePassword', { accountId: account.id })
    setEditing(false)
    setRevealed(null)
  })
  const [reveal, revealing] = useAction(async () => setRevealed((await call('vault.revealPassword', { accountId: account.id })).password))
  const [copy, copying] = useAction(async () => {
    await call('vault.copyPassword', { accountId: account.id })
    setCopied(true)
    setTimeout(() => setCopied(false), 30_000)
  })

  function edit(): void {
    setLoginName(account.loginName ?? account.email ?? '')
    setEditing(true)
  }
  /** A generated password is shown while it is in the field: an empty `revealed` says so. */
  function generate(): void {
    setPassword(generatePassword())
    setRevealed('')
  }
  function cancel(): void {
    setEditing(false)
    setPassword('')
    setRevealed(null)
  }
  function submit(event: FormEvent): void {
    event.preventDefault()
    if (loginName.trim() !== '' && password !== '') void save()
  }

  const error = saving.error ?? removing.error ?? revealing.error ?? copying.error
  const hide = (): void => setRevealed(null)
  return { editing, saveVariant, loginName, setLoginName, password, setPassword, revealed, reveal, hide, revealing, copied, copy, copying, saving, remove, edit, generate, cancel, submit, error }
}

export type AccountPasswordState = ReturnType<typeof useAccountPassword>
