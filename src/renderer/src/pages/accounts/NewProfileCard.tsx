import type { Account, Product } from '../../../../shared/types'
import { Card } from '../../ui'
import { NewProfile } from './NewProfile'
import type { AccountsLibrary } from './use-accounts-library'

/** The form of a new profile, started anew for each product. Without `onCancel` there is no list to go back to. */
export function NewProfileCard({ library, current, freeAccounts, onCreated, onCancel }: {
  library: AccountsLibrary; current: Product | null; freeAccounts: Account[]; onCreated: (profileId: string) => void; onCancel?: () => void
}) {
  return (
    <Card title="New profile">
      <NewProfile
        key={current?.id ?? 'none'}
        platforms={library.platformList}
        products={library.productList}
        startProduct={current?.id ?? null}
        freeAccounts={freeAccounts}
        onCreated={(profile) => onCreated(profile.id)}
        onCancel={onCancel}
      />
    </Card>
  )
}
