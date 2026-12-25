import { accountsNewHref } from '../../route'
import { Button, SegmentedControl } from '../../ui'
import type { AccountsSurfaceState } from './accounts-view-mode'
import type { AccountsMode, AccountsSection } from './use-accounts-mode'

/** The header of the Accounts screen: logins or their mail, and the two forms that add something. `adding`: the new-account form is the address. */
export function AccountsActions({ header, mode, unreadCount, empty, adding }: {
  header: Omit<AccountsSurfaceState, 'surface'>; mode: AccountsMode; unreadCount: number; empty: boolean; adding: boolean
}) {
  const { section, setSection, setMakingProfile, setMailAccountId } = mode
  const goNewProfile = (): void => {
    setSection('accounts')
    if (!empty) setMakingProfile(true)
    if (adding) window.location.hash = '#/accounts'
  }
  const goNew = (): void => {
    setSection('accounts')
    setMakingProfile(false)
    window.location.hash = accountsNewHref()
  }
  return (
    <>
      {header.showSectionSwitch && (
        <SegmentedControl<AccountsSection>
          label="Accounts view"
          name="accounts-section"
          testIdPrefix="accounts-section-"
          value={section}
          onChange={(next) => {
            setSection(next)
            if (next === 'accounts') setMailAccountId(null)
          }}
          options={[
            { value: 'accounts', label: 'Accounts' },
            { value: 'mail', label: unreadCount > 0 ? `Mail ${unreadCount}` : 'Mail' }
          ]}
        />
      )}
      {section === 'accounts' && (
        <>
          <Button onClick={goNewProfile} disabled={header.newProfileDisabled} data-testid="profile-add">
            New profile
          </Button>
          <Button icon="plus" onClick={goNew} disabled={header.addAccountDisabled} data-testid="account-add">
            Add account
          </Button>
        </>
      )}
    </>
  )
}
