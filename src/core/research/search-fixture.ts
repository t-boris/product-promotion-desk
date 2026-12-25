// The set-up the tests of the story search share: a study, its suggested plan, a scripted Reddit page and one story.

import { RedditConnector } from '../../connectors/reddit/connector'
import { seedChannel, type RedditFakePage } from '../../connectors/test-helpers'
import type { SearchPlan, StudyRef } from '../../shared/research'
import { makeTestCore, type TestCore } from '../testing/fakes'

export const web = 'research.search.web'
export const pageRead = 'research.search.page'
export const extract = 'research.search.extract'
export const thread = 'https://www.reddit.com/r/test/comments/abc/party_for_Liam/?utm_source=test'
export const story = { summary: 'A family hired a cleaner.', relevance: 'A purchase after a home party.', sourceText: 'We paid somebody to tidy up the mess after our celebration at home, which saved us a lot of work.' }
export const pageStory = { ...story, url: 'https://www.forum.test/party?utm_source=ai', region: 'Miami' }
export const answer = (...finds: unknown[]) => JSON.stringify({ finds })

export interface SearchSetup {
  app: TestCore
  ref: StudyRef
  page: RedditFakePage
  channelId: string
  plan: SearchPlan
}

/** A study of a product with one Reddit channel, and the search plan the application suggests for it. */
export async function openSearch(): Promise<SearchSetup> {
  const app = makeTestCore({ connectors: [new RedditConnector({ pacingMs: 0 })] })
  const seeded = seedChannel(app)
  const study = await app.core.router.call('research.create', {
    productId: seeded.productId, question: 'What did parents pay for?', audience: 'families', geography: 'Miami', language: 'English', period: 'since 2022'
  })
  const ref = { productId: study.productId, studyId: study.id }
  const { plan } = await app.core.router.call('research.search', ref)
  return { app, ref, page: seeded.page, channelId: seeded.channel.id, plan }
}

/** The calls the tests make; `current` gives the set-up of the test that runs. */
export function searchCalls(current: () => Pick<SearchSetup, 'app' | 'ref' | 'plan'>) {
  const search = () => current().app.core.router.call('research.search', current().ref)
  const run = (changes: Partial<SearchPlan> = {}) => current().app.core.router.call('research.search.run', { ...current().ref, version: 1, plan: { ...current().plan, ...changes } })
  const retry = (runId: string, index: number) => current().app.core.router.call('research.search.retry', { ...current().ref, runId, index })
  const items = () => current().app.core.services.researchEvidence!.list(current().ref)
  const stored = () => ['research_evidence', 'research_threads', 'research_searches', 'discussions', 'comments', 'opportunities', 'send_actions', 'log_events']
    .map((table) => JSON.stringify(current().app.core.db.prepare(`SELECT * FROM ${table}`).all())).join('\n')
  return { search, run, retry, items, stored }
}
