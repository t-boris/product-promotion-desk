import { useState } from 'react'

export type AccountsSection = 'accounts' | 'mail'

/** What the owner has open on the Accounts screen beside the address: the form of a new profile, and the logins or their mail (of one login, when it was opened from there). */
export function useAccountsMode() {
  const [makingProfile, setMakingProfile] = useState(false)
  const [section, setSection] = useState<AccountsSection>('accounts')
  const [mailAccountId, setMailAccountId] = useState<string | null>(null)
  return { makingProfile, setMakingProfile, section, setSection, mailAccountId, setMailAccountId }
}
export type AccountsMode = ReturnType<typeof useAccountsMode>
