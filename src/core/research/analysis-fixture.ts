// The set-up the tests of the research analysis share: a study with two assumptions and three families found on the web.

import { RedditConnector } from '../../connectors/reddit/connector'
import { seedChannel } from '../../connectors/test-helpers'
import type { LabelReviewInput, StudyRef } from '../../shared/research'
import { makeTestCore, type TestCore } from '../testing/fakes'
import { assumptionsFor } from './labels'

export const fields = { situation: 'Family party', difficulty: 'Cleanup', action: '', outcome: '', spending: '' }

/** A study with two assumptions in a fresh application. */
export async function openAnalysis(): Promise<{ app: TestCore; ref: StudyRef }> {
  const app = makeTestCore({ connectors: [new RedditConnector({ pacingMs: 0 })] })
  const seeded = seedChannel(app)
  const study = await app.core.router.call('research.create', {
    productId: seeded.productId, question: 'What did families buy?', geography: 'Miami',
    hypothesis: 'Parents pay to avoid cleanup\nFamilies need help finding venues'
  })
  return { app, ref: { productId: study.productId, studyId: study.id } }
}

/** The calls the tests make; `current` gives the application and the study of the test that runs. */
export function analysisCalls(current: () => { app: TestCore; ref: StudyRef }) {
  const view = () => current().app.core.router.call('research.analysis', current().ref)
  const recalculate = (version = 1) => current().app.core.router.call('research.analysis.recalculate', { ...current().ref, version })
  const review = (evidenceId: string, input: LabelReviewInput) => current().app.core.router.call('research.analysis.review', { ...current().ref, evidenceId, input })
  const search = async () => {
    const { plan } = await current().app.core.router.call('research.search', current().ref)
    return current().app.core.router.call('research.search.run', { ...current().ref, version: 1, plan })
  }
  const ids = () => assumptionsFor(current().app.core, current().ref.studyId, 1).map((a) => a.id)
  const families = () => {
    const [cleanup, venue] = ids()
    return [
      { ...fields, url: 'https://reddit.com/r/Miami/comments/p1/package/', publishedAt: '2025-10-02', region: 'Miami',
        sourceText: 'We were in Miami and booked the whole birthday bundle because someone else would clean up afterwards. It was worth it.',
        summary: 'A family bought a party package for the cleanup.', relevance: 'Described purchase', action: 'Bought package',
        outcome: 'Cleanup handled', spending: 'Amount not disclosed', payment: 'paid', price: '', scenario: 'purchase', theme: 'Cleanup',
        stances: [{ assumptionId: cleanup, stance: 'for' }, { assumptionId: venue, stance: 'unclear' }] },
      { ...fields, url: 'https://reddit.com/r/Miami/comments/p1/package/c2/', region: null,
        sourceText: 'Instead of throwing a big event we took our own food to the park, did all the tidying, and had a great time for nothing.',
        summary: 'A second family simplified the celebration to a park picnic and spent $0.', relevance: 'An alternative', action: 'Simplified event',
        outcome: 'Handled cleanup themselves', spending: 'Free alternative', payment: 'free', price: '$0', scenario: 'alternative', theme: 'Cleanup',
        stances: [{ assumptionId: cleanup, stance: 'against' }, { assumptionId: venue, stance: 'unclear' }] },
      { ...fields, url: 'https://example.test/discussions/venue', region: 'Orlando',
        sourceText: 'I am trying to find a suitable place in Orlando but have not decided on any of the options yet.',
        summary: 'A third family looked for a venue without booking.', relevance: 'No confirmed purchase', difficulty: 'Venue',
        action: 'Searched for venues', outcome: 'No booking stated', payment: 'no_data', price: '', scenario: 'search', theme: 'Venue',
        stances: [{ assumptionId: venue, stance: 'for' }] }
    ]
  }
  return { view, recalculate, review, search, ids, families }
}
