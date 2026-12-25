// Shared set-up for the tests of the post mission. Not imported by production code.

import { expect } from 'vitest'
import type { ApprovedContent, PostMissionOutcome, PostMissionRequest } from '../browser-agent/post-submit'
import { TestAuthority } from '../browser-agent/post-test-helpers'
import { makeReadyWorld, type World } from './test-helpers'

export const REPLY: ApprovedContent = { kind: 'reply', title: null, text: 'Glad it helps. I work on Natal Mystic, so I am biased.', link: null, destination: 'https://fake.test/r/test/comments/abc/slug/def' }

export const thread = {
  url: 'https://fake.test/r/test/comments/abc/slug/',
  title: 'A thread',
  text: 'A thread about charts',
  alerts: [] as string[],
  humanCheck: '',
  elements: [
    { ref: 'e1', role: 'textarea', name: 'Add a comment' },
    { ref: 'e4', role: 'button', name: 'Reply' }
  ]
}

export async function ready(): Promise<{ w: World; authority: TestAuthority; request: PostMissionRequest }> {
  const w = await makeReadyWorld()
  const page = w.t.browser.page(w.account.id)
  page.responses = [
    { match: 'agent-snapshot', value: thread },
    { match: 'ppd-field e1', value: REPLY.text },
    // The form is empty, as the page the AI opened.
    { match: 'ppd-form-text', value: [] },
    // After a press the page shows nothing that is still sending.
    { match: 'ppd-sending', value: { busy: [], done: null, textShown: false } }
  ]
  const authority = new TestAuthority(w.core.tickets, REPLY, w.account.id)
  const request: PostMissionRequest = {
    accountId: w.account.id,
    accountLabel: w.account.label,
    authority,
    hosts: ['fake.test'],
    platform: 'Fake',
    facts: ['The reply speaks as "astrologer".'],
    quoted: 'How does the natal chart work?'
  }
  return { w, authority, request }
}

export const run = (w: World, request: PostMissionRequest): Promise<PostMissionOutcome> => (w.core.services.postMissions as NonNullable<typeof w.core.services.postMissions>).run(request)
export const state = (w: World) => w.call('agent.state', { accountId: w.account.id })
export const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
/** Waits, by short real steps, until the condition holds; a mission waiting its turn looks again every half second. */
export const untilTrue = async (done: () => boolean): Promise<void> => {
  for (let i = 0; i < 300 && !done(); i++) await tick(10)
  expect(done()).toBe(true)
}

/** What the AI does: a script that uses the tools through the host the application offered, as the engine would. */
export const asTheAI = (w: World, work: (call: (name: string, args?: Record<string, unknown>) => Promise<{ text: string; isError?: boolean }>) => Promise<string | void>): void => {
  w.t.engine.on('agent.post', async () => {
    const tools = w.t.bridge.host
    return (await work((name, args = {}) => tools.call(name, args))) ?? 'Done.'
  })
}
