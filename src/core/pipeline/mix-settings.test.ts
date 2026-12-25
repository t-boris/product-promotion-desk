// The content mix on the screens (DEC-033): its card, how it is saved with the channel, and the proposal made from the channel's plan.

import { afterEach, describe, expect, it } from 'vitest'
import type { Channel, ChannelPlan } from '../../shared/types'
import { toJson } from '../db/database'
import { DEFAULT_EVERY_DAYS, MIX_WAITING_CAP, proposalFromPlan } from './mix'
import { closeWorld, makeWorld, type World } from './test-fixture'
import { DAY, POST, mix, mixTools } from './mix-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const { withMix, run, script, note } = mixTools(() => world)

describe('the card of the mix', () => {
  it('shows each kind with when the next draft is due, what waits and what is unused', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', POST)
    await note()
    withMix(mix({ kind: 'product_post', everyDays: 10 }, { kind: 'own_update', enabled: false, everyDays: 3 }))
    const before = await world.core.router.call('mix.get', { channelId: world.channel.id })
    expect(before.kinds.map((k) => [k.kind, k.enabled, k.everyDays])).toEqual([
      ['product_post', true, 10],
      ['own_update', false, 3],
      ['showcase', false, DEFAULT_EVERY_DAYS.showcase],
      ['personal_post', false, DEFAULT_EVERY_DAYS.personal_post]
    ])
    expect(before.kinds[0]?.lastDraftAt).toBeNull()
    expect(before.kinds[0]?.nextAt).toBe(world.core.clock.now().toISOString()) // starts at once
    expect(before.kinds[1]?.nextAt).toBeNull()
    expect(before).toMatchObject({ waiting: 0, cap: MIX_WAITING_CAP, unusedUpdates: 1, blocked: null })
    await run()
    const after = await world.core.router.call('mix.get', { channelId: world.channel.id })
    expect(after.kinds[0]?.lastDraftAt).toBe(world.core.clock.now().toISOString())
    expect(Date.parse(after.kinds[0]!.nextAt!)).toBeGreaterThan(world.core.clock.now().getTime() + 8 * DAY)
    expect(after.waiting).toBe(1)
    world.setMode(world.channel.id, 'observe')
    expect((await world.core.router.call('mix.get', { channelId: world.channel.id })).blocked).toMatch(/only watches/)
    world.setMode(world.channel.id, 'approval')
    world.core.db.prepare("UPDATE channels SET status = 'paused' WHERE id = ?").run(world.channel.id)
    expect((await world.core.router.call('mix.get', { channelId: world.channel.id })).blocked).toMatch(/paused/)
  })

  it('says how many posts wait when the cap is reached', async () => {
    world = makeWorld({ mode: 'approval' })
    for (let i = 0; i < MIX_WAITING_CAP; i += 1) await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { text: `Mine ${i}` } })
    withMix(mix())
    const card = await world.core.router.call('mix.get', { channelId: world.channel.id })
    expect(card.kinds[0]?.problem).toBe(`${MIX_WAITING_CAP} posts of this channel are waiting for you.`)
  })
})

describe('the mix is saved with the channel settings', () => {
  it('accepts a valid mix and refuses a kind it does not know, a kind twice, a rhythm out of range and an unknown field', async () => {
    world = makeWorld({ mode: 'approval' })
    const save = (m: unknown): Promise<Channel> => world.core.router.call('channels.updateSettings', { channelId: world.channel.id, settings: { mix: m } as never })
    const saved = await save(mix({ kind: 'own_update', everyDays: 7 }, { kind: 'showcase', enabled: false, everyDays: 30 }))
    expect(saved.settings.mix).toEqual([
      { kind: 'own_update', enabled: true, everyDays: 7 },
      { kind: 'showcase', enabled: false, everyDays: 30 }
    ])
    for (const bad of [[{ kind: 'sell', enabled: true, everyDays: 3 }], [{ kind: 'showcase', enabled: true, everyDays: 3 }, { kind: 'showcase', enabled: true, everyDays: 4 }], [{ kind: 'showcase', enabled: true, everyDays: 0 }], [{ kind: 'showcase', enabled: true, everyDays: 91 }], [{ kind: 'showcase', enabled: true, everyDays: 2.5 }], [{ kind: 'showcase', enabled: 'yes', everyDays: 3 }], [{ kind: 'showcase', enabled: true, everyDays: 3, extra: 1 }], 'weekly']) {
      await expect(save(bad)).rejects.toMatchObject({ code: 'invalid_input' })
    }
    expect(world.refresh().settings.mix).toHaveLength(2)
  })
})

describe('the proposal of a mix', () => {
  const plan = (steps: ChannelPlan['steps']): ChannelPlan => ({ generatedAt: '2026-11-08T12:00:00.000Z', engineId: 'claude', summary: 's', steps, watchOut: [] })
  const step = (extra: Record<string, unknown>) => ({ title: 'T', detail: 'D', format: 'text' as const, youPrepare: null, frequency: null, ...extra })

  it('takes the first step of each kind a post can have, with its rhythm, and leaves out replies and what has no kind', () => {
    expect(
      proposalFromPlan(
        plan([step({ kind: 'replies', everyDays: 1 }), step({ kind: 'own_update', everyDays: 5 }), step({ kind: 'own_update', everyDays: 9 }), step({ kind: 'showcase' }), step({ kind: null }), step({})])
      )
    ).toEqual([
      { kind: 'own_update', enabled: true, everyDays: 5 },
      { kind: 'showcase', enabled: true, everyDays: DEFAULT_EVERY_DAYS.showcase }
    ])
    expect(proposalFromPlan(null)).toEqual([])
  })

  it('uses the plan of the channel when it has a rhythm, saves nothing and asks the AI for nothing', async () => {
    world = makeWorld({ mode: 'approval' })
    world.core.db.prepare('UPDATE channels SET plan_json = ? WHERE id = ?').run(toJson(plan([step({ kind: 'product_post', everyDays: 12 })])), world.channel.id)
    const proposal = await world.core.router.call('mix.propose', { channelId: world.channel.id })
    expect(proposal).toEqual([{ kind: 'product_post', enabled: true, everyDays: 12 }])
    expect(world.refresh().settings.mix).toEqual([])
    expect(world.engine.calls).toHaveLength(0)
  })

  it('plans the channel first when the plan has no rhythm, and refuses when even that gives none', async () => {
    world = makeWorld({ mode: 'approval' })
    let prepared = 0
    world.core.services.channels = {
      markCapabilityVerified: () => undefined,
      preparePlan: async (channelId) => {
        prepared += 1
        world.core.db.prepare('UPDATE channels SET plan_json = ? WHERE id = ?').run(toJson(plan([step({ kind: 'own_update', everyDays: 6 })])), channelId)
        return world.refresh()
      }
    }
    expect(await world.core.router.call('mix.propose', { channelId: world.channel.id })).toEqual([{ kind: 'own_update', enabled: true, everyDays: 6 }])
    expect(prepared).toBe(1)
    world.core.db.prepare('UPDATE channels SET plan_json = NULL WHERE id = ?').run(world.channel.id)
    world.core.services.channels = { markCapabilityVerified: () => undefined, preparePlan: async () => world.refresh() }
    await expect(world.core.router.call('mix.propose', { channelId: world.channel.id })).rejects.toMatchObject({ code: 'no_proposal' })
  })
})
