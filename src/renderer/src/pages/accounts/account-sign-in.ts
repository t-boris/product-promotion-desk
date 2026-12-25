// How an account signs in, worked out from what the application holds about it: through its platform's API, with a login of its own, or through
// another account. Pure, without the interface.

import type { Account, Id, PlatformInfo, VaultStatus } from '../../../../shared/types'
import { platformLabel } from '../channels/model'
import { nextStep, type NextStep, type SignsInThrough } from '../channels/next-step'

export interface AccountSignInState {
  viaApi: boolean
  /** An API account can keep both its API key (for automated API work) and a web login/password (for parallel browser access). */
  hasApiKey: boolean
  hasPassword: boolean
  /** The platform this login signs in with, and the account it does so through (null until chosen); null for a login of its own and in API mode. */
  through: (SignsInThrough & { platform: string }) | null
  step: NextStep
}

export interface AccountSources {
  platforms: PlatformInfo[]
  vault: VaultStatus | undefined
  /** Every account; undefined until the list is read. */
  accounts: Account[] | undefined
}

const isAmong = (ids: Id[] | undefined, id: Id): boolean => ids?.includes(id) ?? false

/** The account it signs in through is chosen, and the list to find it in is not read yet. */
const viaIsLoading = (account: Account, accounts: Account[] | undefined): boolean => account.access !== 'api' && Boolean(account.signsInVia) && accounts === undefined

export function signInStateOf(account: Account, info: PlatformInfo | undefined, sources: AccountSources): AccountSignInState {
  const viaApi = account.access === 'api'
  const hasApiKey = isAmong(sources.vault?.apiKeyAccountIds, account.id)
  const hasPassword = isAmong(sources.vault?.accountIds, account.id)
  const through = viaApi ? null : throughOf(account, info, sources)
  const step: NextStep = viaIsLoading(account, sources.accounts)
    ? { block: null, text: 'Loading…' }
    : nextStep(account, viaApi ? hasApiKey : hasPassword, sources.vault?.available ?? true, through ?? undefined, signInLabelOf(info))
  return { viaApi, hasApiKey, hasPassword, through, step }
}

/** What the platform's own sign-in window is called on its button, where its API is signed in to that way (X). */
const signInLabelOf = (info: PlatformInfo | undefined): string | undefined => info?.api?.signIn?.label

function throughOf(account: Account, info: PlatformInfo | undefined, { platforms, vault, accounts }: AccountSources): AccountSignInState['through'] {
  const platform = info?.signsInWith
  if (!platform) return null
  const via = account.signsInVia ? ((accounts ?? []).find((a) => a.id === account.signsInVia) ?? null) : null
  return { platform, account: via, label: platformLabel(platform, platforms), hasPassword: via !== null && isAmong(vault?.accountIds, via.id) }
}
