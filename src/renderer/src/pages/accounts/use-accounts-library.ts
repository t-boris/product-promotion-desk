import { useEffect, useMemo } from 'react'
import { peopleOfProduct, productOfAccount } from '../../../../shared/account-scope'
import type { Account, Product } from '../../../../shared/types'
import type { CurrentProduct } from '../../product-context'
import { useQuery, type Query } from '../../hooks'
import { displayOrder, groupAccounts } from './accounts-groups'

/** Everything the Accounts screen reads, of every product. */
export function useAccountsLibrary() {
  const accounts = useQuery('accounts.list', undefined, ['accounts'])
  const platforms = useQuery('platforms.list', undefined, [])
  const mailboxes = useQuery('mailboxes.list', undefined, ['accounts'])
  const unreadMail = useQuery('mail.list', { unreadOnly: true, limit: 100 }, ['accounts'])
  const vault = useQuery('vault.status', undefined, ['accounts'])
  const profiles = useQuery('profiles.list', undefined, ['accounts'])
  const products = useQuery('products.list', undefined, ['products'])
  const channels = useQuery('channels.list', undefined, ['channels', 'accounts'])
  return { accounts, platforms, mailboxes, unreadMail, vault, profiles, products, channels, platformList: platforms.data ?? [], mailboxList: mailboxes.data ?? [], productList: products.data ?? [] }
}
export type AccountsLibrary = ReturnType<typeof useAccountsLibrary>

const firstLoad = <T>(query: Query<T>): boolean => query.loading && !query.data

/** The open product's people and logins, as the list shows them; with no product yet (a first start) there is nothing to narrow, and every login is shown. */
export function useProductPeople({ accounts, profiles, channels }: AccountsLibrary, current: Product | null) {
  const allAccounts = accounts.data ?? []
  const allProfiles = profiles.data ?? []
  const scoped = useMemo(
    () => (current ? peopleOfProduct(current.id, allProfiles, allAccounts, channels.data ?? []) : { profiles: allProfiles, accounts: allAccounts }),
    [current?.id, profiles.data, accounts.data, channels.data]
  )
  const groups = useMemo(() => groupAccounts(scoped.profiles, scoped.accounts), [scoped])
  const order = useMemo(() => displayOrder(groups), [groups])
  const loading = firstLoad(accounts) || firstLoad(profiles) || firstLoad(channels)
  // With no login and no profile yet, start with "New profile" (unless the owner explicitly opened `#/accounts/new`),
  // while keeping both header buttons usable to switch freely between "New profile" and "Add account".
  const empty = !loading && !accounts.error && !profiles.error && scoped.accounts.length === 0 && scoped.profiles.length === 0
  return { ...scoped, groups, order, loading, empty }
}
export type ProductPeopleView = ReturnType<typeof useProductPeople>

/** A link to a login of another product opens that product, so the login is on the screen instead of lost behind the choice. */
export function useProductOfLinkedAccount(accountId: string | null, { accounts, profiles, channels }: AccountsLibrary, listed: Account[], { current, setCurrent }: Pick<CurrentProduct, 'current' | 'setCurrent'>): void {
  useEffect(() => {
    if (!accountId || !current || !accounts.data || !profiles.data || !channels.data) return
    if (listed.some((a) => a.id === accountId)) return
    const owner = productOfAccount(accountId, profiles.data, accounts.data, channels.data)
    if (owner && owner !== current.id) setCurrent(owner)
  }, [accountId, current?.id, accounts.data, profiles.data, channels.data])
}
