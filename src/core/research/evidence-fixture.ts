// The set-up the tests of research evidence share: a study, a found story full of personal data, and what must never be kept of it.

import type { StudyRef } from '../../shared/research'
import { makeWorld, type World } from '../pipeline/test-fixture'
import type { ResearchEvidence } from './evidence'
import { ResearchRead } from './intake'

// Random UUIDs can contain e.g. "555". Exclude only those identifiers from the privacy assertions.
export const withoutIds = (text: string) => text.replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/g, '')
export const PII = /Liam|Emma|305|555|jane|@|2019|Ocean Drive/

export const story = (over: Record<string, unknown> = {}) => ({
  url: 'https://www.reddit.com/r/Miami/comments/1abc2/party/?utm_source=share', origin: 'community', channel: 'r/Miami', title: "Liam's 5th birthday",
  publishedAt: '2024-03-16T10:00:00Z', summary: 'A parent hired a clown for their son Liam (born 03/15/2019) and paid for cleanup.',
  relevance: 'Paid for cleanup', situation: 'Home party', difficulty: 'Cleanup', action: 'Hired a cleaner', outcome: 'Would pay again', spending: 'Paid $150',
  quote: 'best $150 I spent, email jane@example.com',
  ...(over.origin === 'web_search' ? { source: ResearchRead.seal('We got somebody to tidy up after the celebration and it cost us some money.') } : {}), ...over
})

/** A world with one study, and the store of its evidence. */
export async function openEvidence(): Promise<{ world: World; evidence: ResearchEvidence; ref: StudyRef }> {
  const world = makeWorld()
  const { id } = await world.core.router.call('research.create', { productId: world.product.id, question: 'What did families pay for?' })
  return { world, evidence: world.core.services.researchEvidence!, ref: { productId: world.product.id, studyId: id } }
}
