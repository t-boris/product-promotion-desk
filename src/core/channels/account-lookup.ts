// The two lookups every part of the work with accounts begins with.

import type { Account } from '../../shared/types'
import type { Core } from '../core'
import type { Connector } from '../ports'
import { found, requireText } from './errors'
import { connectorForPlatform } from './platforms'

export const accountOf = (core: Core, id: unknown): Account => found(() => core.repos.account(requireText(id, 'The account')), 'The account')

/** The connector responsible for the account's platform. */
export const connectorOf = (core: Core, account: Account): Connector | undefined => connectorForPlatform(core.connectors, account.platform, account.access)
