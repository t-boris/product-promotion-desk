import { useState, type FormEvent } from 'react'
import type { Account, PlatformInfo } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { useOpenForm } from '../../ui'

export type PlatformApi = NonNullable<PlatformInfo['api']>

/** The key of an account while it is given: what is typed, saving it, or (where the platform is signed in to instead) waiting for the owner there. */
export function useApiKeyForm(account: Account, api: PlatformApi, hasKey: boolean) {
  const [editing, setEditing] = useState(!hasKey)
  const [key, setKey] = useState('')
  const [secret, setSecret] = useState('')
  const [keyId, setKeyId] = useState('')
  const saveVariant = useOpenForm(editing)
  const [save, saving] = useAction(async () => {
    await call('vault.saveApiKey', { accountId: account.id, key, ...(api.onceSecret && secret.trim() !== '' ? { secret } : {}), ...(api.keyId ? { keyId } : {}) })
    setKeyId('')
    setKey('')
    setSecret('')
    setEditing(false)
  })
  // An account whose platform is signed in to through its own window (X): the application opens the page and waits for the owner there.
  const [signIn, signingIn] = useAction(async () => {
    await call('vault.signIn', { accountId: account.id, keyId })
    setKeyId('')
    setEditing(false)
  })
  const [stopWaiting] = useAction(() => call('vault.stopSignIn', { accountId: account.id }))

  const keyIdGiven = keyId.trim() !== ''
  /** Everything the save needs is typed. */
  const complete = key.trim() !== '' && (!api.keyId || keyIdGiven)

  function submit(event: FormEvent): void {
    event.preventDefault()
    if (api.signIn) {
      if (keyIdGiven && !signingIn.busy) void signIn()
      return
    }
    if (complete) void save()
  }

  const open = (): void => setEditing(true)
  const close = (): void => setEditing(false)
  return { editing, open, close, saveVariant, submit, key, setKey, secret, setSecret, keyId, setKeyId, keyIdGiven, complete, saving, signingIn, stopWaiting }
}

export type ApiKeyFormState = ReturnType<typeof useApiKeyForm>
