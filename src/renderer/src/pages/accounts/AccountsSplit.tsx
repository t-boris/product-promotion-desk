import type { Product } from '../../../../shared/types'
import { EmptyState } from '../../ui'
import { ProfileDetail } from '../channels/ProfileDetail'
import { AccountDetail } from './AccountDetail'
import { accountKey, parseKey, profileKey } from './accounts-groups'
import { AccountsList } from './AccountsList'
import { NewProfileCard } from './NewProfileCard'
import type { AccountsLibrary, ProductPeopleView } from './use-accounts-library'
import type { AccountsMode } from './use-accounts-mode'

/** The profile or the login chosen in the list. */
function Selected({ library, people, selectedKey, onSelect, onOpenMail }: {
  library: AccountsLibrary; people: ProductPeopleView; selectedKey: string | null; onSelect: (key: string) => void; onOpenMail: (accountId: string) => void
}) {
  const selected = parseKey(selectedKey)
  const account = selected?.kind === 'account' ? people.accounts.find((a) => a.id === selected.id) : undefined
  if (account) {
    return (
      <AccountDetail
        key={account.id}
        account={account}
        platforms={library.platformList}
        mailboxes={library.mailboxList}
        vault={library.vault.data}
        onOpenProfile={(id) => onSelect(profileKey(id))}
        onOpenAccount={(id) => onSelect(accountKey(id))}
        onOpenMail={onOpenMail}
      />
    )
  }
  const profile = selected?.kind === 'profile' ? people.profiles.find((p) => p.id === selected.id) : undefined
  if (profile) {
    return (
      <ProfileDetail
        key={profile.id}
        profile={profile}
        accounts={people.accounts.filter((a) => a.profileId === profile.id)}
        platforms={library.platformList}
        products={library.productList}
        onOpenAccount={(id) => onSelect(accountKey(id))}
      />
    )
  }
  return <EmptyState title="Select a login">Pick a profile or a login to see what it still needs.</EmptyState>
}

/** The list of profiles and logins with the chosen one beside it, or the form of a new profile in its place. */
export function AccountsSplit({ library, people, mode, current, selectedKey, onChoose, onProfileCreated }: {
  library: AccountsLibrary; people: ProductPeopleView; mode: AccountsMode; current: Product | null
  selectedKey: string | null; onChoose: (key: string) => void; onProfileCreated: (profileId: string) => void
}) {
  const { makingProfile, setMakingProfile } = mode
  const select = (key: string): void => {
    setMakingProfile(false)
    onChoose(key)
  }
  const openMail = (accountId: string): void => {
    mode.setMailAccountId(accountId)
    mode.setSection('mail')
  }
  return (
    <div className="accounts-split">
      <AccountsList groups={people.groups} platforms={library.platformList} selectedKey={makingProfile ? null : selectedKey} tabKey={selectedKey} onSelect={select} />
      <div className="accounts-detail-pane">
        {makingProfile ? (
          <NewProfileCard library={library} current={current} freeAccounts={people.accounts.filter((a) => a.profileId === null)} onCreated={onProfileCreated} onCancel={() => setMakingProfile(false)} />
        ) : (
          <Selected library={library} people={people} selectedKey={selectedKey} onSelect={select} onOpenMail={openMail} />
        )}
      </div>
    </div>
  )
}
