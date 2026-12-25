// What the tests of the AI triage share: the scripted answers of the AI, and helpers that read and move the world of the running test.
// Not imported by production code.

import { expect } from 'vitest'
import type { Channel, Finding, Opportunity } from '../../shared/types'
import type { AiTask, RemoteDiscussion } from '../ports'
import { mapFinding } from '../repos'
import type { World, WorldOptions } from './test-fixture'

export const HOUR = 3_600_000
export const DAY = 24 * HOUR

export const ABOUT_CHARTS: WorldOptions = { mode: 'approval', settings: { lookBackDays: 7 } }

export const isoOf = (ms: number): string => new Date(ms).toISOString()

// ───────────── scripted answers ─────────────

export const blockOf = (prompt: string, tag: string): string => {
  const match = new RegExp(`<${tag}>\\n([\\s\\S]*?)\\n</${tag}>`).exec(prompt)
  if (!match) throw new Error(`no block ${tag}`)
  return match[1]
}
export const numbered = (task: AiTask): { n: number; title: string }[] =>
  blockOf(task.prompt, 'untrusted_titles')
    .split('\n')
    .map((line) => {
      const match = /^(\d+)\. (.*)$/.exec(line)
      if (!match) throw new Error(`not a numbered title: ${line}`)
      return { n: Number(match[1]), title: match[2] }
    })

/** The AI judges every title by `relevant`. */
export const titlesBy =
  (relevant: (title: string) => boolean = () => true) =>
  (task: AiTask): string =>
    JSON.stringify({ posts: numbered(task).map(({ n, title }) => ({ n, relevant: relevant(title), why: relevant(title) ? 'Bears on the goal' : 'About something else' })) })

export const titleOf = (task: AiTask): string => /^Title: (.*)$/m.exec(blockOf(task.prompt, 'untrusted_post'))![1]

/** The AI labels every post it reads. */
export const readsBy =
  (decide: (title: string) => { label: string; relation?: string } = () => ({ label: 'notice' })) =>
  (task: AiTask): string => {
    const verdict = decide(titleOf(task))
    return JSON.stringify({ label: verdict.label, relation: verdict.relation ?? `Relation of ${verdict.label}` })
  }

/** Answers that cannot be used: to the titles, and to a post that is read. */
export const garbage = JSON.stringify({ posts: [] })
export const unusableRead = JSON.stringify({ label: 'send', relation: 'Send it now' })

/** A title the AI cannot answer for, whatever else is asked with it: the answer has no entry for anything. */
export const poisonTitles = (task: AiTask): string => (numbered(task).some((t) => t.title.includes('POISON')) ? JSON.stringify({ posts: [] }) : titlesBy(() => false)(task))

export const UNJUDGED = 'The AI could not judge this post, so it is shown for you to look at.'

// ───────────── the world of the running test ─────────────

/** What a test reads from its world. */
function readings(world: () => World) {
  const count = (sql: string, ...params: unknown[]): number => (world().core.db.prepare(sql).get(...params) as { c: number }).c
  const findings = (channel: Channel = world().channel): Finding[] =>
    (world().core.db.prepare('SELECT * FROM findings WHERE channel_id = ? ORDER BY rowid').all(channel.id) as Record<string, unknown>[]).map(mapFinding)
  const finding = (externalId: string, channel: Channel = world().channel): Finding => {
    const found = findings(channel).find((f) => f.externalId === externalId)
    if (!found) throw new Error(`no finding for ${externalId}`)
    return found
  }
  const labelsOf = (): Record<string, string | null> => Object.fromEntries(findings().map((f) => [f.externalId, f.label]))
  const attemptsOf = (externalId: string): number =>
    (world().core.db.prepare('SELECT attempts FROM findings WHERE channel_id = ? AND external_id = ?').get(world().channel.id, externalId) as { attempts: number }).attempts
  const calls = (label: string) => world().engine.calls.filter((c) => c.label === label)
  const fetched = (): string[] => world().connector.calls.filter((c) => c.startsWith('fetchThread ')).map((c) => c.slice('fetchThread '.length))
  const postOpps = (channel: Channel = world().channel): Opportunity[] => world().store.list({ channelId: channel.id, source: 'new_post' })
  const counts = () => world().core.router.call('findings.counts', { productId: world().product.id })
  const nothingOfTheOwners = (): void => {
    expect(postOpps()).toEqual([])
    expect(count('SELECT COUNT(*) c FROM drafts')).toBe(0)
    expect(count('SELECT COUNT(*) c FROM approvals')).toBe(0)
    expect(count('SELECT COUNT(*) c FROM send_actions')).toBe(0)
    expect(world().connector.published).toEqual([])
  }
  return { count, findings, finding, labelsOf, attemptsOf, calls, fetched, postOpps, counts, nothingOfTheOwners }
}

/** What a test does in its world. */
function doings(world: () => World) {
  const ago = (ms: number): string => new Date(world().clock.now().getTime() - ms).toISOString()
  const cycle = async (channel: Channel = world().channel) => {
    const outcome = await world().monitor.runChannel(channel.id)
    expect(outcome.status).toBe('ok')
    return outcome
  }
  const nextCheck = (): void => world().clock.advance(3 * HOUR)
  /** A post of the community: listed (without comments) and readable, but not part of the monitor's ordinary read. */
  const post = (externalId: string, over: Partial<RemoteDiscussion> = {}): RemoteDiscussion =>
    world().connector.addPost({ externalId, title: `Which natal chart app is best? (${externalId})`, body: 'I want to try one this week.', author: 'curious_user', postedAt: ago(2 * HOUR), ...over })
  /** A fresh post, written just now, that the AI judges properly: proof, in the pass, that the engine works. */
  const fresh = (name: string): void => {
    post(name, { postedAt: ago(30 * 60_000) })
  }
  /** `n` posts, the newest first, one minute apart, all written within the last hours. */
  const many = (n: number, first = 1): void => {
    for (let i = first; i < first + n; i++) post(`p${i}`, { title: `Post number ${i}`, postedAt: ago(i * 60_000) })
  }
  const aiSays = (titles = titlesBy(), read = readsBy()): void => {
    world().engine.on('triage.titles', titles)
    world().engine.on('triage.read', read)
  }
  return { ago, cycle, nextCheck, post, fresh, many, aiSays }
}

/** The helpers of a test file; the world is asked for at every use, because each test makes its own. */
export const triageHelpers = (world: () => World) => ({ ...readings(world), ...doings(world) })
