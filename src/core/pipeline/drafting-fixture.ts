// Shared set-up of the drafting tests: the reply the scripted AI writes, and what the tests ask of the world they are in.

import type { Opportunity } from '../../shared/types'
import type { DraftingFlow } from './drafting'
import type { World, WorldOptions } from './test-fixture'

export const reply = (o: Partial<{ category: string; decision: string; reply: string; rationale: string; usedClaimIds: string[] }> = {}): string =>
  JSON.stringify({
    category: 'product_question',
    decision: 'reply',
    reply: 'It builds a natal chart from your birth date, time and place.',
    rationale: 'Answers the question from approved claim c1.',
    usedClaimIds: ['c1'],
    ...o
  })

export const AUTO: WorldOptions = { mode: 'auto', settings: { autoCategories: ['thanks', 'faq'] } }

/** What the tests ask of the world they are in; the world is made anew by every test, so it is looked up at each call. */
export function draftingTools(world: () => World) {
  const publishCalls = (): number => world().connector.calls.filter((c) => c === 'publish').length
  const drafting = (): DraftingFlow => world().drafting as DraftingFlow
  const rows = (opp: Opportunity) => world().core.db.prepare('SELECT * FROM drafts WHERE opportunity_id = ? ORDER BY rowid').all(opp.id) as Record<string, unknown>[]

  /** A discovered opportunity for a fresh comment, ready for processChannel. */
  const discovered = (body = 'How does the natal chart work?'): Promise<Opportunity> => world().newOpportunity({ body })

  return { publishCalls, drafting, rows, discovered }
}
