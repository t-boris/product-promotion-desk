import { makeTestCore } from '../../core/testing/fakes'
import type { PublishRequest } from '../../core/ports'
import { commentThing, listing, postThing, routeHealthyReddit, seedChannel } from '../test-helpers'
import { RedditConnector } from './connector'
import { SEL } from './selectors'

// Test-only set-up shared by the tests of what the Reddit connector sends and reads back.

export const connector = new RedditConnector({ sleep: async () => undefined, pacingMs: 0 })

export const THREAD_URL = 'https://www.reddit.com/r/test/comments/p1/post/c1/'

export function setup() {
  const t = makeTestCore({ connectors: [connector] })
  const seeded = seedChannel(t)
  routeHealthyReddit(seeded.page)
  const ticketFor = (destination: string) => t.core.tickets.issue({ actionId: 'act-1', contentHash: 'hash', accountId: seeded.accountId, destination })
  return { ...t, ...seeded, ticketFor }
}

export const replyRequest = (over: Partial<PublishRequest> = {}): PublishRequest => ({
  kind: 'reply',
  destination: THREAD_URL,
  parentExternalId: 't1_c1',
  title: null,
  text: 'Thanks for the question!',
  link: null,
  attachments: [],
  ...over
})

export const postRequest = (over: Partial<PublishRequest> = {}): PublishRequest => ({
  kind: 'post',
  destination: 'https://www.reddit.com/r/test/',
  parentExternalId: null,
  title: 'A useful birth chart tip',
  text: 'Body of the post',
  link: null,
  attachments: [],
  ...over
})

/** Arrange the page so that a reply to t1_c1 succeeds and reads back. */
export function armReply(h: ReturnType<typeof setup>): void {
  h.page.selectors.add('div.thing[data-fullname="t1_c1"]').add(SEL.replyText('t1_c1'))
  h.page.postedReply = { fullname: 't1_new1', permalink: '/r/test/comments/p1/post/new1/' }
  h.page.route('/api/info.json?id=t1_new1', listing([commentThing({ id: 'new1', author: 'natal_bot', parent: 't1_c1', body: 'Thanks for the question!' })]))
}

export function armPost(h: ReturnType<typeof setup>, over: { title?: string } = {}): void {
  h.page.afterSubmitUrl = 'https://old.reddit.com/r/test/comments/n1/a_useful_birth_chart_tip/'
  h.page.route('/api/info.json?id=t3_n1', listing([postThing({ id: 'n1', author: 'natal_bot', title: over.title ?? 'A useful birth chart tip' })]))
}
