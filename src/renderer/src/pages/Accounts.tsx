import { useEffect } from 'react'
import type { Product } from '../../../shared/types'
import { parseAccountsHash, type AccountsRoute } from '../route'
import { useHash } from '../use-hash'
import { useCurrentProduct } from '../product-context'
import { ErrorNote, Loading, OpenFormsScope, Page } from '../ui'
import { AccountsActions } from './accounts/AccountsActions'
import { AccountsSplit } from './accounts/AccountsSplit'
import { AddAccount } from './accounts/AddAccount'
import { MailInbox } from './accounts/MailInbox'
import { accountKey, profileKey } from './accounts/accounts-groups'
import { resolveAccountsSurface, type AccountsSurface } from './accounts/accounts-view-mode'
import { NewProfileCard } from './accounts/NewProfileCard'
import { useAccountsLibrary, useProductOfLinkedAccount, useProductPeople, type AccountsLibrary, type ProductPeopleView } from './accounts/use-accounts-library'
import { useAccountsMode, type AccountsMode } from './accounts/use-accounts-mode'
import { useListArrows } from './accounts/use-list-arrows'
import { selectionAfterDismiss } from './inbox/inbox-groups'
import { useListSelection } from '../use-list-selection'
import './channels/channels.css'
import './accounts/accounts.css'

/** What stands under the header: a form that adds something, the mail, or the list with the chosen row beside it. */
function Surface({ surface, library, people, mode, route, current, selectedKey, onChoose }: {
  surface: AccountsSurface; library: AccountsLibrary; people: ProductPeopleView; mode: AccountsMode; route: AccountsRoute; current: Product | null
  selectedKey: string | null; onChoose: (key: string) => void
}) {
  const showNewProfile = (profileId: string): void => {
    mode.setMakingProfile(false)
    onChoose(profileKey(profileId))
  }
  switch (surface) {
    case 'new-account':
      return <AddAccount library={library} people={people} route={route} current={current} onCreated={(id) => onChoose(accountKey(id))} />
    case 'empty-new-profile':
      return (
        <div className="accounts-scroll">
          <NewProfileCard library={library} current={current} freeAccounts={[]} onCreated={showNewProfile} />
        </div>
      )
    case 'mail':
      return <MailInbox accounts={library.accounts.data ?? []} mailboxes={library.mailboxList} platforms={library.platformList} initialAccountId={mode.mailAccountId} onClearInitialAccount={() => mode.setMailAccountId(null)} />
    case 'split':
      return <AccountsSplit library={library} people={people} mode={mode} current={current} selectedKey={selectedKey} onChoose={onChoose} onProfileCreated={showNewProfile} />
  }
}

/**
 * The accounts of the open product (DEC-015 narrowed on 2026-11-23, DEC-037 phase C5, REQ-014): the people who post for it and their logins, in
 * one list grouped by the profile (the person) behind a login, with the selected profile or login beside the list (`peopleOfProduct` says who
 * belongs). An account of another product can still serve a channel here; it is chosen where the channel is connected, and is then listed in both. A login is added here, given a role, an
 * e-mail address and a password, and signed in; the base mailbox it takes its addresses from is a setting.
 *
 * One filled button per screen state (visual-system.md §10.3): "Add account" and "New profile" in the header are bezels, off while their form
 * is on screen; the form owns the filled button while it is open (the scope below makes the login behind it step back), otherwise the
 * next step of the login.
 */
function AccountsScreen() {
  const library = useAccountsLibrary()
  const { current, setCurrent } = useCurrentProduct()
  const route = parseAccountsHash(useHash())
  const mode = useAccountsMode()
  const people = useProductPeople(library, current)
  const { loading, empty, order } = people
  const { makingProfile, setMakingProfile, section } = mode
  const { surface, ...header } = resolveAccountsSurface({ loading, routeAdding: route.adding, empty, makingProfile, section })
  // The row shown: the chosen one while it is listed; when it leaves the list (a login or a profile was removed) the one that took its place
  // is committed, so a later render cannot fall back to the first row.
  const [selectedKey, setChosen] = useListSelection(order, selectionAfterDismiss)

  // Reset open profile creation form when switching products in the sidebar.
  useEffect(() => {
    setMakingProfile(false)
  }, [current?.id])
  // `#/accounts/<id>` (an Inbox item) selects that account; an id that is not in the library falls back to the first row.
  useEffect(() => {
    if (route.accountId) {
      setChosen(accountKey(route.accountId))
      setMakingProfile(false)
    }
  }, [route.accountId])
  useProductOfLinkedAccount(route.accountId, library, people.accounts, { current, setCurrent })
  useListArrows(surface === 'split' && !makingProfile, order, selectedKey, setChosen)

  return (
    <Page
      title="Accounts"
      subtitle={`${current ? `${current.name} · ` : ''}Business and personal profiles and their logins on the platforms: a profile has one login per platform.`}
      fill
      actions={<AccountsActions header={header} mode={mode} unreadCount={library.unreadMail.data?.length ?? 0} empty={empty} adding={route.adding} />}
    >
      <ErrorNote error={library.accounts.error ?? library.platforms.error ?? library.mailboxes.error ?? library.profiles.error} />
      {loading ? <Loading what="Loading accounts" /> : <Surface surface={surface} library={library} people={people} mode={mode} route={route} current={current} selectedKey={selectedKey} onChoose={setChosen} />}
    </Page>
  )
}

export function AccountsPage() {
  return (
    <OpenFormsScope>
      <AccountsScreen />
    </OpenFormsScope>
  )
}
