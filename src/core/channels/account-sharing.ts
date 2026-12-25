// What a channel's account shares with other channels and logins: checked when a channel is connected, and when it moves to another account.

import { ApiError } from '../../shared/api'
import type { Account, Product } from '../../shared/types'
import type { Core } from '../core'
import type { AccountsService } from './accounts'

/** Two logins of one product on one platform may not play the same role (DEC-010, checked here since DEC-015). */
export function requireFreeRole(accounts: AccountsService, account: Account, product: Product, movingChannelId?: string): void {
  if (!account.role) return
  const clash = accounts.roleClash(product.id, account.platform, account.id, account.role.name, movingChannelId)
  if (clash) {
    throw new ApiError(
      'role_exists',
      `${clash.label}, another login of "${product.name}" on the same platform, already has the role "${clash.role?.name}". Give ${account.label} a different role, or choose another login.`
    )
  }
}

/**
 * Accounts are one library (DEC-015): any product's channel may use any account. When the account already serves another
 * product, the shared-account rules apply unchanged: the SendGate counts limits per account across all its channels, and
 * the account has one browser session that only one party (the app for one channel at a time, or the person) controls.
 */
export function noteSharedUse(core: Core, account: Account, product: Product): void {
  const others = core.repos.listChannels().filter((c) => c.accountId === account.id && c.productId !== product.id)
  if (others.length === 0) return
  const names = [...new Set(others.map((c) => core.repos.product(c.productId).name))].join('", "')
  core.log.warn(
    'channels',
    `${account.label} also serves "${names}" and is now used by "${product.name}". Their sends share one allowance and only one of them can control its browser at a time.`
  )
}
