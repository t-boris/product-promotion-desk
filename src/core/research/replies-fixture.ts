// The set-up the tests of linked research threads share: a study, a scripted Reddit page and an AI that extracts stories.

import { RedditConnector } from '../../connectors/reddit/connector'
import { seedChannel, threadJson, type Seeded } from '../../connectors/test-helpers'
import type { StudyRef } from '../../shared/research'
import { FakeEngine, makeTestCore, type TestCore } from '../testing/fakes'

export const threadUrl = 'https://www.reddit.com/r/test/comments/abc/title/?utm_source=share'
export const threadPath = '/r/test/comments/abc.json'
export const listingPath = '/r/test/new.json'

export function fakeTimers() {
  return {
    setInterval: () => 1,
    clearInterval: () => undefined,
    setTimeout: () => 1,
    clearTimeout: () => undefined
  }
}

export interface RepliesSetup {
  app: TestCore
  seeded: Seeded
  engine: FakeEngine
  ref: StudyRef
}

/** What a reply says about money and the kind of story, read from the words the tests use. */
function purchaseIn(text: string) {
  const paid = text.includes('$250')
  const free = text.includes('free')
  return {
    spending: paid ? 'Paid $250' : free ? 'Free' : '',
    payment: paid ? 'paid' : free ? 'free' : 'no_data',
    price: paid ? '$250' : '',
    scenario: paid ? 'purchase' : text.includes('park') ? 'alternative' : 'other'
  }
}

/** The story the scripted AI extracts from one respondent's text. */
function extractedStory({ index, text }: { index: number; text: string }) {
  return {
    index,
    summary: `Summarized buyer story #${index + 1} (${text.length > 0 ? 'has details' : 'brief'}).`,
    relevance: 'Answers the research question from past experience.',
    quote: text.includes('$250') ? 'Paid $250 for full setup.' : text.includes('park') ? 'Simplified to a free park picnic.' : 'Shared past experience.',
    region: text.includes('Miami') ? 'Miami' : null,
    situation: 'Child birthday',
    difficulty: text.includes('cleanup') ? 'Cleanup took too long' : '',
    action: text.includes('park') ? 'Hosted in a park' : 'Hired help',
    outcome: 'Completed',
    ...purchaseIn(text),
    theme: 'Party setup', stances: [],
    names: text.includes('Toby') ? ['Toby'] : []
  }
}

/** A study of a product with one Reddit channel, its own login "maria_vivaa", and an AI that extracts stories from replies. */
export async function openReplies(): Promise<RepliesSetup> {
  const engine = new FakeEngine()
  engine.scripts.set('research.replies.extract', (task) => {
    const match = /<data>\n([\s\S]*?)\n<\/data>/.exec(task.prompt)
    const parsed = match ? JSON.parse(match[1]!) as { stories: { index: number; text: string }[] } : { stories: [] }
    return JSON.stringify({ stories: parsed.stories.map(extractedStory) })
  })
  const app = makeTestCore({ connectors: [new RedditConnector({ pacingMs: 0 })], engines: [engine] })
  const seeded = seedChannel(app, { identity: 'maria_vivaa' })
  app.core.db.prepare("UPDATE products SET name = 'VIVAA' WHERE id = ?").run(seeded.productId)
  app.core.db.prepare("INSERT INTO profiles (id, label, kind, role_name, created_at, updated_at) VALUES ('maria', 'Maria', 'personal', 'Founder', 'then', 'then')").run()
  app.core.db.prepare("UPDATE accounts SET profile_id = 'maria' WHERE id = ?").run(seeded.accountId)
  const study = await app.core.router.call('research.create', { productId: seeded.productId, question: 'What did parents pay for?' })
  return { app, seeded, engine, ref: { productId: study.productId, studyId: study.id } }
}

/** The calls the tests make; `current` gives the set-up of the test that runs. */
export function repliesCalls(current: () => Pick<RepliesSetup, 'app' | 'seeded' | 'ref'>) {
  const questionsView = () => current().app.core.router.call('research.questions', current().ref)
  const repliesView = () => current().app.core.router.call('research.replies', current().ref)
  const evidenceView = () => current().app.core.router.call('research.evidence', current().ref)
  const table = (name: string) => current().app.core.db.prepare(`SELECT * FROM ${name}`).all() as Record<string, unknown>[]

  async function linkThread(author = 'maria_vivaa', comments: unknown[] = [], postOver: Record<string, unknown> = {}) {
    current().seeded.page.route(threadPath, threadJson({ id: 'abc', author, title: 'How did you plan the birthday?', numComments: comments.length, ...postOver }, comments))
    const q = await questionsView()
    const target = q.targets[0]!
    return current().app.core.router.call('research.questions.link', {
      ...current().ref, questionVersion: q.questionVersion, channelId: target.channelId, targetKey: target.key, url: threadUrl
    })
  }

  return { questionsView, repliesView, evidenceView, table, linkThread }
}
