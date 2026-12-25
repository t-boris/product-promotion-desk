import type { Product } from '../../../../shared/types'
import { productHref, type AccountsRoute } from '../../route'
import { Card } from '../../ui'
import { CreateAccount } from '../channels/CreateAccount'
import { RoleIdeas } from './RoleIdeas'
import type { AccountsLibrary, ProductPeopleView } from './use-accounts-library'

/**
 * The product whose Channels screen opened the form: the new account is made for it and the app goes back there. A product that
 * no longer exists is ignored.
 */
function openedFrom(productId: string | null, products: Product[] | undefined): string | null {
  return productId && (products === undefined || products.some((p) => p.id === productId)) ? productId : null
}

/** The new-account form, with ideas for a role when it was opened from a product. */
export function AddAccount({ library, people, route, current, onCreated }: {
  library: AccountsLibrary; people: ProductPeopleView; route: AccountsRoute; current: Product | null; onCreated: (accountId: string) => void
}) {
  const forProduct = openedFrom(route.productId, library.products.data)
  const platform = route.platform ?? null
  /** Leaves the form: to the product's Channels screen when it was opened from a product (with the account just added chosen there), otherwise to the list. */
  const close = (createdId?: string): void => {
    window.location.hash = forProduct ? productHref(forProduct, 'channels', createdId) : '#/accounts'
  }
  return (
    <div className="accounts-scroll">
      <Card title="New account">
        <CreateAccount
          key={`${JSON.stringify(route.role)}|${route.platform ?? ''}`}
          platforms={library.platformList}
          mailboxes={library.mailboxList}
          profiles={people.profiles}
          accounts={people.accounts}
          role={route.role}
          startPlatform={platform}
          product={forProduct ? { id: forProduct, name: library.productList.find((p) => p.id === forProduct)?.name } : null}
          madeFor={forProduct ? null : (current?.id ?? null)}
          onCreated={(account) => {
            onCreated(account.id)
            close(account.id)
          }}
          onCancel={() => close()}
        />
      </Card>
      {forProduct && (
        <Card>
          <RoleIdeas productId={forProduct} platform={platform} />
        </Card>
      )}
    </div>
  )
}
