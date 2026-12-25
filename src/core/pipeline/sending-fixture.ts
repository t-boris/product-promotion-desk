// What the tests of sending share: helpers that send and look in the world of the running test. Not imported by production code.

import type { Opportunity } from '../../shared/types'
import { SendBlockedError, SendGate, type GateBlock } from './gate'
import type { SendingFlow } from './sending'
import type { World } from './test-fixture'

/** The helpers of a test file; the world is asked for at every use, because each test makes its own. */
export function sendingHelpers(world: () => World) {
  const sending = (): SendingFlow => world().sending as SendingFlow
  const publishCalls = (): number => world().connector.calls.filter((c) => c === 'publish').length
  const commentOf = (opp: Opportunity) => world().core.repos.comment(opp.commentId as string)
  const gateDecision = async (opp: Opportunity, automatic = false) => new SendGate(world().core, world().store).authorize({ opportunityId: opp.id, automatic })
  const sendBlocked = async (opp: Opportunity, automatic = false): Promise<GateBlock> => {
    try {
      await sending().send(opp.id, { automatic })
    } catch (error) {
      if (error instanceof SendBlockedError) return error.block
      throw error
    }
    throw new Error('expected the send to be blocked')
  }
  return { sending, publishCalls, commentOf, gateDecision, sendBlocked }
}
