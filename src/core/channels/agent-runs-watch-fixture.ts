// Shared set-up for the tests of the watch mission. Not imported by production code.

import type { WatchBrief, WatchItem, WatchMissionRequest, WatchMissionService, WatchOutcome } from '../browser-agent/watch'
import { makeReadyWorld, type World } from './test-helpers'

export const POST = 'https://www.instagram.com/p/Abc123/'

export const feed = {
  url: 'https://www.instagram.com/explore/search/keyword/?q=astrology',
  title: 'Search',
  text: 'Some posts',
  alerts: [] as string[],
  humanCheck: '',
  elements: [
    { ref: 'e1', role: 'link', name: 'A post about natal charts', to: '/p/Abc123/', href: POST },
    { ref: 'e2', role: 'button', name: 'Follow' }
  ]
}

export const brief = (over: Partial<WatchBrief> = {}): WatchBrief => ({
  platform: 'Instagram',
  languages: ['en'],
  channelTarget: '@natalmystic',
  channelUrl: 'https://www.instagram.com/natalmystic/',
  accountLabel: 'Main',
  accountIdentity: 'natal_bot',
  product: { name: 'Natal Mystic', websiteUrl: null, description: null },
  goals: [],
  topics: ['astrology'],
  queries: ['astrology'],
  places: [
    { label: 'The channel', url: 'https://www.instagram.com/natalmystic/' },
    { label: 'Search', url: 'https://www.instagram.com/explore/search/keyword/?q=astrology' }
  ],
  firstLook: true,
  lookBackDays: 30,
  since: '2026-10-16T12:00:00.000Z',
  known: [],
  maxPosts: 60,
  maxCalls: 120,
  ...over
})

export interface Looking {
  w: World
  stored: WatchItem[]
  request: WatchMissionRequest
}

export async function ready(): Promise<Looking> {
  const w = await makeReadyWorld()
  w.core.db.prepare("UPDATE accounts SET status = 'ready', identity = 'natal_bot' WHERE id = ?").run(w.account.id)
  w.t.browser.page(w.account.id).responses = [{ match: 'agent-snapshot', value: feed }]
  const stored: WatchItem[] = []
  const request: WatchMissionRequest = {
    accountId: w.account.id,
    channelId: 'channel-1',
    hosts: ['instagram.com'],
    brief: brief(),
    record: (items) => {
      stored.push(...items)
      return { stored: items.length, known: 0 }
    }
  }
  return { w, stored, request }
}

export const service = (w: World): WatchMissionService => w.core.services.watchMissions as WatchMissionService
export const watch = (x: Looking): Promise<WatchOutcome> => service(x.w).watch(x.request)
export const state = (w: World) => w.call('agent.state', { accountId: w.account.id })
export const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
export type Call = (name: string, args?: Record<string, unknown>) => Promise<{ text: string; isError?: boolean }>

/** What the AI does: a script that uses the tools through the host the application offered, as the engine would. */
export const asTheAI = (w: World, work: (call: Call) => Promise<string | void>): void => {
  w.t.engine.on('agent.watch', async () => {
    const tools = w.t.bridge.host
    return (await work((name, args = {}) => tools.call(name, args))) ?? 'Done.'
  })
}

/** The account has an e-mail, a saved password and an approved profile, so a sign-up can run. */
export async function signUpPossible(x: Looking): Promise<void> {
  await x.w.call('accounts.setEmail', { accountId: x.w.account.id, email: 'natal.mystic@example.com' })
  await x.w.call('vault.savePassword', { accountId: x.w.account.id, loginName: 'natal.mystic@example.com', password: 'S3cret-Pa$$w0rd!' })
  const made = await x.w.call('profiles.create', { label: 'Selena', productId: x.w.productId, accountIds: [x.w.account.id] })
  await x.w.call('profiles.save', {
    id: made.id,
    profile: { firstName: 'Selena', lastName: 'Marlowe', displayName: 'Selena Marlowe', username: 'selena.builds', birthDate: '1989-04-02', gender: 'female', place: '', about: '', website: '', pictureIdea: '' },
    purpose: 'Be approachable'
  })
  await x.w.call('profiles.approve', { id: made.id })
}

/** A look that goes on until the application stops it: it keeps looking, and ends when a call is refused because its run was stopped. */
export const looksUntilStopped = (w: World): void =>
  asTheAI(w, async (call) => {
    for (let i = 0; i < 100; i++) {
      if ((await call('browser_snapshot')).isError) return 'Stopped.'
      await tick(5)
    }
  })
