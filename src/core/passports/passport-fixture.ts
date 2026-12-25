// Shared set-up of the passport tests: a product described by a text, and claims added to its passport by hand.

import type { Claim, Id, PassportSection } from '../../shared/types'
import type { Harness } from './testkit'

export async function newProduct(h: Harness, name = 'Natal Mystic'): Promise<Id> {
  const product = await h.call('products.create', { name, description: 'Natal chart calculator' })
  return product.id
}

export async function addClaim(h: Harness, productId: Id, section: PassportSection, text: string, extra: { kind?: Claim['kind']; approve?: boolean } = {}): Promise<Claim> {
  const claim = await h.call('passport.claim.save', { productId, claim: { section, text, kind: extra.kind } })
  return extra.approve ? h.call('passport.claim.setStatus', { claimId: claim.id, status: 'approved' }) : claim
}

export const claimsOf = async (h: Harness, productId: Id): Promise<Claim[]> => (await h.call('passport.get', { productId })).claims
