// Shared set-up of the draft help tests: what the scripted AI answers, and what the tests ask of the world they are in.

import type { DraftHelpResult, Opportunity } from '../../shared/types'
import type { World } from './test-fixture'

export const answer = (o: Record<string, unknown>): string => JSON.stringify({ usedClaimIds: ['c1'], statesProductFacts: true, ...o })
/** The JSON inside a fenced block of the prompt. */
export const block = (prompt: string, tag: string): string => prompt.slice(prompt.indexOf(`<${tag}>\n`) + tag.length + 3, prompt.indexOf(`\n</${tag}>`))

export const BORING = 'It builds a natal chart from your birth date, time and place.'

/** What the tests ask of the world they are in; the world is made anew by every test, so it is looked up at each call. */
export function draftHelpTools(world: () => World) {
  // Every table a draft, an approval or a card could touch, whole: nothing may differ after the AI has helped.
  const counts = (): string =>
    JSON.stringify(['opportunities', 'drafts', 'approvals', 'comments', 'discussions', 'send_actions'].map((table) => world().core.db.prepare(`SELECT * FROM ${table} ORDER BY id`).all()))
  const help = (args: Record<string, unknown>): Promise<DraftHelpResult> => world().core.router.call('drafts.refine', args as never)
  const refusal = async (args: Record<string, unknown>): Promise<string> => {
    try {
      await help(args)
    } catch (error) {
      return (error as { code?: string }).code ?? 'none'
    }
    return 'accepted'
  }

  /** A discovered reply opportunity with a comment, the thread around it, and the world ready for the helper. */
  async function replyCard(body = 'How does the natal chart work?'): Promise<Opportunity> {
    world().connector.addDiscussion({ externalId: 'd1', title: 'Astrology tool recs', body: 'Looking for natal chart apps' })
    world().connector.addComment('d1', { externalId: 'p1', author: 'alice', body: 'I use the free websites' })
    world().connector.addComment('d1', { externalId: 'mine', parentExternalId: 'p1', author: 'brand_account', body: 'Earlier we mentioned our own take.' })
    world().connector.addComment('d1', { externalId: 'q1', parentExternalId: 'p1', author: 'bob', body })
    await world().monitor.runChannel(world().channel.id)
    const opp = world().core.db.prepare("SELECT id FROM opportunities WHERE kind = 'reply' ORDER BY rowid DESC LIMIT 1").get() as { id: string } | undefined
    if (!opp) throw new Error('no reply opportunity')
    return world().opportunity(opp.id)
  }

  return { counts, help, refusal, replyCard }
}
