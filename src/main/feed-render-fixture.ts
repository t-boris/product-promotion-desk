// What the drawings of the Feed's parts share: the stubbed window, the markup of an element, the time of the tests and a post the AI noted.
// It imports nothing of the renderer, so a test that imports it first has the window in place before the renderer is loaded.

import { renderToStaticMarkup } from 'react-dom/server'
import { vi } from 'vitest'
import type { Finding, FindingCard } from '../shared/types'

// The finding pane opens a post in the account's browser, so it imports the application's transport, which wants the window of the preload script: stubbed before the imports run.
vi.stubGlobal('window', { ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} }, location: { search: '', hash: '' } })

export const html = (node: Parameters<typeof renderToStaticMarkup>[0]): string => renderToStaticMarkup(node)
export const NOW = new Date('2026-11-15T12:00:00.000Z')

export function finding(over: Partial<Finding> = {}): FindingCard {
  return {
    finding: {
      id: 'f1',
      productId: 'p1',
      channelId: 'c1',
      externalId: 't3_f1',
      title: 'Best birth chart apps?',
      url: 'https://www.reddit.com/r/astrology/comments/f1/',
      author: 'poster',
      postedAt: '2026-11-14T10:00:00.000Z',
      stage: 'read',
      label: 'notice',
      relation: 'Asks for tools like ours.',
      about: '',
      thread: '',
      replyTo: '',
      suggestedComment: '',
      firstLook: false,
      opportunityId: null,
      seenAt: null,
      starredAt: null,
      own: false,
      analysis: '',
      topics: [],
      readAt: null,
      replies: null,
      score: null,
      statsAt: null,
      body: '',
      bodyAt: null,
      createdAt: '2026-11-15T08:00:00.000Z',
      ...over
    },
    channelTarget: 'r/astrology',
    channelPlatform: 'reddit',
    tags: []
  }
}
