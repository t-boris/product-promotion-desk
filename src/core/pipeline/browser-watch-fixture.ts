// Shared set-up of the browser-watch tests: a channel the app does not read, and an AI agent service whose look is a script.

import { expect } from 'vitest'
import type { WatchItem, WatchMissionRequest, WatchMissionService, WatchOutcome } from '../browser-agent/watch'
import { FindingStore } from './findings'
import type { World } from './test-fixture'

export const MINUTE = 60_000
export const DAY = 24 * 60 * MINUTE

/** The AI agent service as the flow sees it: what it is asked, and what it answers. */
export class ScriptedWatch implements WatchMissionService {
  readonly requests: WatchMissionRequest[] = []
  /** Whether each readiness question was asked for a look the schedule started. */
  readonly asked: boolean[] = []
  readiness: { ready: boolean; reason: string | null } = { ready: true, reason: null }
  /** What the AI does during the look; it records through the flow's own recorder, as the toolbox does. */
  script: (request: WatchMissionRequest) => Promise<WatchOutcome> | WatchOutcome = () => done()
  async watchReady(_accountId: string, options: { scheduled?: boolean } = {}): Promise<{ ready: boolean; reason: string | null }> {
    this.asked.push(options.scheduled === true)
    return this.readiness
  }
  async watch(request: WatchMissionRequest): Promise<WatchOutcome> {
    this.requests.push(request)
    return this.script(request)
  }
}

export const done = (over: Partial<WatchOutcome> = {}): WatchOutcome => ({ ended: 'finished', reported: { status: 'done', reason: 'Looked at it all.' }, humanCheck: null, error: null, said: '', outOfCalls: false, ...over })
export const item = (n: number | string, over: Partial<WatchItem> = {}): WatchItem => ({ url: `https://www.instagram.com/p/P${n}`, title: `Post ${n}`, author: 'someone', label: 'notice', relation: 'Astrology fans talk about birth charts.', about: '', thread: '', replyTo: '', comment: '', comments: [], analysis: '', topics: [], images: [], own: false, replies: null, score: null, ...over })

export interface Watched {
  w: World
  ai: ScriptedWatch
  channelId: string
}

export interface WatchedOptions {
  settings?: Record<string, unknown>
  status?: 'active' | 'setup' | 'paused'
  platform?: string
  accountStatus?: 'ready' | 'login_required'
}

/** This world with one Instagram channel the app does not read, and the AI service scripted. */
export function watchedIn(world: World, over: WatchedOptions = {}): Watched {
  const ai = new ScriptedWatch()
  world.core.services.watchMissions = ai
  if (over.accountStatus) world.core.db.prepare('UPDATE accounts SET status = ? WHERE id = ?').run(over.accountStatus, world.account.id)
  const channel = world.addChannel({ platform: over.platform ?? 'instagram', reads: false, target: '@natalmystic', status: over.status ?? 'active', settings: { checkIntervalMin: 180, queries: ['natal chart', 'birth chart app', 'astrology', 'a fourth one'], topics: ['astrology'], ...over.settings } })
  return { w: world, ai, channelId: channel.id }
}

export const check = (x: Watched) => x.w.monitor.runChannel(x.channelId)
export const channelOf = (x: Watched) => x.w.refresh(x.w.core.repos.channel(x.channelId))
export const rows = (x: Watched) => x.w.core.db.prepare('SELECT external_id, title, stage, label, relation, first_look, opportunity_id FROM findings WHERE channel_id = ? ORDER BY external_id').all(x.channelId) as { external_id: string; title: string; stage: string; label: string; relation: string; first_look: number; opportunity_id: string | null }[]
export const count = (x: Watched, table: string): number => (x.w.core.db.prepare(`SELECT COUNT(*) c FROM ${table}`).get() as { c: number }).c
/** What a look may never create: not one of these exists after any of the tests. */
export const nothingToAct = (x: Watched): void => {
  for (const table of ['opportunities', 'drafts', 'approvals', 'send_actions', 'comments', 'discussions']) expect(count(x, table), table).toBe(0)
}
export const cursor = (x: Watched): string | null => new FindingStore(x.w.core).listedThrough(x.channelId)
