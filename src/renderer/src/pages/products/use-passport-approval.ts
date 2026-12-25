import type { Claim, PassportView } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { approvableClaims } from './model'

/** Approves each statement in turn, as if the owner had pressed it, and returns what the core refused, each with its reason. */
async function approveInTurn(claims: Claim[]): Promise<string[]> {
  const refused: string[] = []
  for (const claim of claims) {
    try {
      await call('passport.claim.setStatus', { claimId: claim.id, status: 'approved' })
    } catch (error) {
      refused.push(`“${claim.text}”: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return refused
}

/** The approval of the passport, and the approval of every statement that is plainly approvable (`bulk`); `needLook` are the ones left out. */
export function usePassportApproval(view: PassportView) {
  const { approve: bulk, needLook } = approvableClaims(view.claims)
  const [approve, approving] = useAction(() => call('passport.approve', { productId: view.product.id }))
  // One click for what is plainly approvable. There is no bulk call: each statement is approved in turn.
  // The core can still refuse one (a price without a verified source): the others are approved anyway and the refusal is said.
  const [approveAll, approvingAll] = useAction(async () => {
    const refused = await approveInTurn(bulk)
    if (refused.length > 0) {
      throw new Error(`${bulk.length - refused.length} approved, ${refused.length} not. ${refused.join(' ')}`)
    }
  })
  return { bulk, needLook, approve, approving, approveAll, approvingAll }
}

export type PassportApproval = ReturnType<typeof usePassportApproval>
