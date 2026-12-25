import { afterEach, describe, expect, it, vi } from 'vitest'
import { toJson } from '../db/database'
import { DEFAULT_PERIODIC, PeriodicTasks } from './scheduler-periodic'
import { RecordingSink } from './scheduler-harness'
import { dueAtMs, MIX_RETRY_GAP_MS, MIX_RETRY_MAX_MS, MIX_WAITING_CAP, mixBlocker, retryAtMs, retryGapMs } from './mix'
import { closeWorld, makeWorld, type World } from './test-fixture'
import { DAY, POST, UPDATE, mix, mixTools } from './mix-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const { withMix, run, drafts, count, script, note } = mixTools(() => world)


describe('when a draft of the mix is due', () => {
  it('prepares a draft of a post for the channel, and only a draft: nothing is approved, scheduled or sent', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', POST)
    withMix(mix({ kind: 'product_post' }))
    expect(await run()).toBe(1)
    const [opp] = drafts()
    expect(opp).toMatchObject({ state: 'draft' })
    expect(opp.reason).toMatch(/^From your content mix\. Suggested topic: Charts/)
    expect(world.core.repos.latestDraft(opp.id)).toMatchObject({ author: 'ai', text: POST.text })
    expect(count('approvals')).toBe(0)
    expect(count('send_actions')).toBe(0)
    expect(world.connector.published).toHaveLength(0)
    expect(world.opportunity(opp.id).scheduledAt).toBeNull()
  })

  it('does nothing for a kind that is off, a channel with no mix, or a mix that is empty', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', POST)
    expect(await run()).toBe(0)
    withMix(mix({ enabled: false }))
    expect(await run()).toBe(0)
    withMix([])
    expect(await run()).toBe(0)
    expect(world.engine.calls).toHaveLength(0)
  })

  it('waits for the rhythm of the kind, moved by a small steady jitter, and then prepares the next one', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', POST)
    withMix(mix({ everyDays: 4 }))
    expect(await run()).toBe(1)
    // 4 days ± 10%: not yet after 3 days, due after 4.5
    world.clock.advance(3 * DAY)
    expect(await run()).toBe(0)
    world.clock.advance(1.5 * DAY)
    expect(await run()).toBe(1)
    expect(drafts()).toHaveLength(2)
  })

  it('moves the due time by the same amount for the same inputs, within 10 percent', () => {
    const last = '2026-11-08T12:00:00.000Z'
    const later = Date.parse(last) + 100 * DAY
    const a = dueAtMs('ch1', 'own_update', 7, last, later)
    expect(dueAtMs('ch1', 'own_update', 7, last, later)).toBe(a)
    for (const kind of ['product_post', 'own_update', 'showcase'] as const) {
      for (const channel of ['a', 'b', 'c', 'd', 'e', 'f']) {
        const at = dueAtMs(channel, kind, 10, last, later)
        expect(at).toBeGreaterThanOrEqual(Date.parse(last) + 9 * DAY - 1)
        expect(at).toBeLessThanOrEqual(Date.parse(last) + 11 * DAY + 1)
      }
    }
    expect(new Set(['a', 'b', 'c', 'd', 'e', 'f'].map((c) => dueAtMs(c, 'showcase', 10, last, later))).size).toBeGreaterThan(1)
    expect(dueAtMs('ch1', 'showcase', 30, null, later)).toBe(0)
  })

  it('counts a last draft that lies in the future (the clock was set back) as now, so a kind never waits for months', () => {
    const now = Date.parse('2026-11-15T12:00:00.000Z')
    const future = new Date(now + 200 * DAY).toISOString()
    const at = dueAtMs('ch1', 'own_update', 7, future, now)
    expect(at).toBeLessThanOrEqual(now + 7.7 * DAY)
    expect(at).toBeGreaterThanOrEqual(now + 6.3 * DAY)
    expect(retryAtMs(future, 1, now)).toBe(now + retryGapMs(1))
  })

  it('waits longer after each failure in a row, up to a day', () => {
    expect([1, 2, 3, 4, 5, 9].map((n) => retryGapMs(n) / 3_600_000)).toEqual([3, 6, 12, 24, 24, 24])
    expect(retryGapMs(1)).toBe(MIX_RETRY_GAP_MS)
    expect(retryGapMs(50)).toBe(MIX_RETRY_MAX_MS)
    expect(retryAtMs(null, 3, 1000)).toBe(0)
    expect(retryAtMs('2026-11-15T12:00:00.000Z', 0, Date.parse('2026-11-16T00:00:00.000Z'))).toBe(0)
  })

  it('prepares one draft per channel per scan, for the first kind that is due', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', POST)
    withMix(mix({ kind: 'product_post' }, { kind: 'showcase' }))
    expect(await run()).toBe(1)
    expect(drafts()).toHaveLength(1)
    expect(await run()).toBe(1) // the next scan prepares the other kind
    expect(world.engine.calls).toHaveLength(2)
    expect(world.engine.calls[1].prompt).toMatch(/showcase/)
    expect(drafts()).toHaveLength(2)
  })

  it('prepares at most one draft per channel per scan when there are several channels, one for each', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', POST)
    const other = world.addChannel({ target: 'r/second', mode: 'approval', settings: { mix: mix({ kind: 'product_post' }, { kind: 'showcase' }) } })
    withMix(mix({ kind: 'product_post' }, { kind: 'showcase' }))
    expect(await run()).toBe(2)
    const perChannel = world.core.db.prepare("SELECT channel_id, COUNT(*) AS n FROM opportunities WHERE kind = 'standalone' GROUP BY channel_id").all() as { channel_id: string; n: number }[]
    expect(perChannel.map((r) => r.n)).toEqual([1, 1])
    expect(perChannel.map((r) => r.channel_id).sort()).toEqual([world.channel.id, other.id].sort())
  })

  it('serves the kind that has waited longest, so a short rhythm does not starve the others when one slot is free', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', POST)
    script('draft.update', UPDATE)
    await note()
    withMix(mix({ kind: 'product_post', everyDays: 1 }, { kind: 'own_update', everyDays: 7 }))
    expect(await run()).toBe(1) // never drafted, in the order of the list: the post about the product
    world.core.db.prepare("UPDATE opportunities SET state = 'cancelled'").run() // the owner decided: the slot is free
    world.clock.advance(2 * DAY) // the post about the product is due again; the update never was drafted
    expect(await run()).toBe(1)
    expect(drafts().map((d) => /Own update/.test(d.reason))).toEqual([false, true])
  })
})

describe('the link of a draft of the mix where the platform has no link field (DEC-036)', () => {
  it('tells the AI of an update and of a post what its platform does with a link, and writes nothing about it for a platform that has a field', async () => {
    const ruleSeenBy = async (platform: string, kind: 'own_update' | 'product_post'): Promise<string | undefined> => {
      world = makeWorld({ mode: 'approval' })
      world.core.db.prepare('UPDATE channels SET platform = ? WHERE id = ?').run(platform, world.channel.id)
      script(kind === 'own_update' ? 'draft.update' : 'draft.publication', kind === 'own_update' ? UPDATE : POST)
      if (kind === 'own_update') await note()
      withMix(mix({ kind }))
      expect(await run()).toBe(1)
      const task = world.engine.calls.find((c) => c.label === (kind === 'own_update' ? 'draft.update' : 'draft.publication'))!
      return (JSON.parse(task.prompt.slice(task.prompt.indexOf('{'))) as { channel: { linkRule?: string } }).channel.linkRule
    }
    expect(await ruleSeenBy('instagram', 'own_update')).toMatch(/leave "link" empty/)
    expect(await ruleSeenBy('facebook', 'own_update')).toMatch(/added at the end of the text/)
    expect(await ruleSeenBy('instagram', 'product_post')).toMatch(/leave "link" empty/)
    expect(await ruleSeenBy('reddit', 'own_update')).toBeUndefined()
  })
})

describe('what stops the mix', () => {
  it(`prepares nothing while ${MIX_WAITING_CAP} posts of the channel wait for the owner, and goes on when one is decided`, async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', POST)
    for (let i = 0; i < MIX_WAITING_CAP; i += 1) await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { text: `Mine ${i}` } })
    withMix(mix())
    expect(await run()).toBe(0)
    const first = drafts()[0]!
    await world.core.router.call('opportunities.approve', { id: first.id })
    expect(await run()).toBe(1) // an approved post waits for a send, not for a decision
    expect(world.engine.calls).toHaveLength(1)
  })

  it('does not count replies that wait: they have their own queue', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', POST)
    for (let i = 0; i < MIX_WAITING_CAP + 1; i += 1) {
      const reply = await world.newOpportunity({ commentId: `t1_wait${i}` })
      world.core.db.prepare("UPDATE opportunities SET state = 'awaiting_approval' WHERE id = ?").run(reply.id)
    }
    withMix(mix())
    expect(await run()).toBe(1)
    expect((await world.core.router.call('mix.get', { channelId: world.channel.id })).waiting).toBe(1)
  })

  it('does nothing while the owner has paused automation, and when it runs again prepares what is due', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', POST)
    withMix(mix())
    const tasks = new PeriodicTasks(world.core, DEFAULT_PERIODIC, new RecordingSink())
    await tasks.reconcileAtStartup()
    const now = world.core.clock.now().getTime()
    tasks.tick(now, true)
    await tasks.idle()
    expect(drafts()).toHaveLength(0)
    tasks.tick(now + 1, false)
    await tasks.idle()
    expect(drafts()).toHaveLength(1)
  })

  it('does nothing before the uncertain sends of the last run were reconciled, and prepares what is due once they were', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', POST)
    withMix(mix())
    const tasks = new PeriodicTasks(world.core, DEFAULT_PERIODIC, new RecordingSink())
    const start = world.core.clock.now().getTime()
    tasks.tick(start, false) // the gate is closed: only the reconciliation starts
    await tasks.idle()
    expect(drafts()).toHaveLength(0)
    expect(tasks.gateOpen).toBe(true)
    tasks.tick(start + 1000, false)
    await tasks.idle()
    expect(drafts()).toHaveLength(1)
  })

  it('stays quiet for good while the reconciliation keeps failing', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', POST)
    withMix(mix())
    vi.spyOn(world.core.services.sending!, 'reconcileAllUnknown').mockRejectedValue(new Error('the platform is not reachable'))
    const tasks = new PeriodicTasks(world.core, DEFAULT_PERIODIC, new RecordingSink())
    const start = world.core.clock.now().getTime()
    for (let i = 0; i < 6; i += 1) {
      tasks.tick(start + i * 10 * 60_000, false)
      await tasks.idle()
    }
    expect(tasks.gateOpen).toBe(false)
    expect(drafts()).toHaveLength(0)
    expect(world.engine.calls).toHaveLength(0)
  })

  it('looks again after the clock was set back instead of waiting for the old next scan', async () => {
    world = makeWorld({ mode: 'approval' })
    withMix(mix())
    const scans = vi.spyOn(world.core.services.mix!, 'runDue').mockResolvedValue(0)
    const tasks = new PeriodicTasks(world.core, DEFAULT_PERIODIC, new RecordingSink())
    const start = world.core.clock.now().getTime()
    tasks.tick(start, false)
    await tasks.idle()
    tasks.tick(start + 1000, false)
    await tasks.idle()
    expect(scans).toHaveBeenCalledTimes(1)
    tasks.tick(start + 2000, false) // not yet the next scan
    await tasks.idle()
    expect(scans).toHaveBeenCalledTimes(1)
    tasks.tick(start - 30 * DAY, false) // the clock was set back a month
    await tasks.idle()
    expect(scans).toHaveBeenCalledTimes(2)
  })

  for (const [what, stopIt] of [
    ['automation is paused', (tasks: PeriodicTasks, at: number) => tasks.tick(at, true)],
    ['the app is closing', (tasks: PeriodicTasks) => tasks.halt()]
  ] as const) {
    it(`ends a scan that the scheduler runs, between channels, when ${what}`, async () => {
      world = makeWorld({ mode: 'approval' })
      world.addChannel({ target: 'r/second', mode: 'approval', settings: { mix: mix() } })
      withMix(mix())
      const tasks = new PeriodicTasks(world.core, DEFAULT_PERIODIC, new RecordingSink())
      const start = world.core.clock.now().getTime()
      world.engine.on('draft.publication', async () => {
        stopIt(tasks, start + 5000) // while the first channel is being written
        return JSON.stringify(POST)
      })
      tasks.tick(start, false)
      await tasks.idle()
      tasks.tick(start + 1000, false)
      await tasks.idle()
      expect(world.engine.calls).toHaveLength(1)
      expect(drafts()).toHaveLength(1)
    })
  }

  it('ends a scan between channels when automation is paused or the app is closing', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', POST)
    world.addChannel({ target: 'r/second', mode: 'approval', settings: { mix: mix() } })
    withMix(mix())
    expect(await world.core.services.mix!.runDue(() => true)).toBe(0)
    expect(world.engine.calls).toHaveLength(0)
    let asked = 0
    expect(await world.core.services.mix!.runDue(() => (asked += 1) > 1)).toBe(1) // it may start the first channel, not the second
    expect(drafts()).toHaveLength(1)
  })

  it('leaves an observe-only channel, a paused one, one that cannot publish and one that needs the owner alone', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', POST)
    withMix(mix())
    world.setMode(world.channel.id, 'observe')
    expect(await run()).toBe(0)
    world.setMode(world.channel.id, 'approval')
    world.core.db.prepare("UPDATE channels SET status = 'paused' WHERE id = ?").run(world.channel.id)
    expect(await run()).toBe(0)
    world.core.db.prepare("UPDATE channels SET status = 'needs_user' WHERE id = ?").run(world.channel.id)
    expect(await run()).toBe(0)
    world.core.db.prepare("UPDATE channels SET status = 'active' WHERE id = ?").run(world.channel.id)
    const caps = world.channel.capabilities.map((c) => (c.key === 'publish_post' ? { ...c, status: 'restricted' } : c))
    world.core.db.prepare('UPDATE channels SET capabilities_json = ? WHERE id = ?').run(toJson(caps), world.channel.id)
    expect(await run()).toBe(0)
    expect(world.engine.calls).toHaveLength(0)
    expect(mixBlocker(world.refresh())).toMatch(/restricted/)
  })

  it('does not treat the mode "observe" as a reason to stop on a channel the app does not read: it has no replies to watch (DEC-034)', async () => {
    world = makeWorld({ mode: 'observe', baselineDone: false })
    const own = world.addChannel({ reads: false, mode: 'observe', target: '@brand' })
    script('draft.publication', POST)
    world.core.db.prepare('UPDATE channels SET settings_json = ? WHERE id = ?').run(toJson({ ...own.settings, mix: mix() }), own.id)
    expect(mixBlocker(world.refresh(own))).toBeNull()
    expect(await run()).toBe(1)
    expect(drafts()).toHaveLength(1)
    // The same mode on a channel the app reads still means "only watches".
    const read = world.addChannel({ reads: true, mode: 'observe', target: 'r/read' })
    expect(mixBlocker(world.refresh(read))).toMatch(/only watches/)
  })

  it('does nothing when the account needs the owner to sign in', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', POST)
    withMix(mix())
    world.core.db.prepare("UPDATE accounts SET status = 'login_required' WHERE id = ?").run(world.account.id)
    expect(await run()).toBe(0)
    expect(world.engine.calls).toHaveLength(0)
  })

  it('does nothing when no AI engine is chosen', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', POST)
    withMix(mix())
    world.core.settings.updateApp({ engineId: null })
    expect(await run()).toBe(0)
    expect(world.engine.calls).toHaveLength(0)
    expect(count('mix_state')).toBe(0) // not tried, so not a failed try either
  })

  it('does not try a post about the product while no fact is approved, and does not count that as a failure', async () => {
    world = makeWorld({ mode: 'approval', claims: [] })
    script('draft.publication', POST)
    withMix(mix({ kind: 'product_post' }, { kind: 'showcase' }))
    expect(await run()).toBe(0)
    expect(world.engine.calls).toHaveLength(0)
    expect(count('mix_state')).toBe(0)
    const card = await world.core.router.call('mix.get', { channelId: world.channel.id })
    expect(card.kinds.find((k) => k.kind === 'product_post')?.problem).toMatch(/no approved facts/)
  })

  it('does not go on while a scan is still running', async () => {
    world = makeWorld({ mode: 'approval' })
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    world.engine.on('draft.publication', async () => {
      await gate
      return JSON.stringify(POST)
    })
    withMix(mix())
    const first = run()
    await new Promise((resolve) => setImmediate(resolve))
    expect(await run()).toBe(0)
    release()
    expect(await first).toBe(1)
    expect(world.engine.calls).toHaveLength(1)
  })
})

describe('a failed try', () => {
  it('is recorded and told, and is not repeated before the gap, then is tried again', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', { ...POST, text: 'Use the code SAVE and get 90% off.' })
    withMix(mix())
    expect(await run()).toBe(0)
    expect(world.engine.calls).toHaveLength(1)
    expect(drafts()).toHaveLength(0)
    const card = await world.core.router.call('mix.get', { channelId: world.channel.id })
    expect(card.kinds[0]?.problem).toMatch(/last try failed.*safety checks/)
    expect(Date.parse(card.kinds[0]!.nextAt!)).toBeGreaterThanOrEqual(world.core.clock.now().getTime() + MIX_RETRY_GAP_MS - 1000)

    world.clock.advance(MIX_RETRY_GAP_MS - 60_000)
    expect(await run()).toBe(0)
    expect(world.engine.calls).toHaveLength(1)

    script('draft.publication', POST)
    world.clock.advance(120_000)
    expect(await run()).toBe(1)
    expect(world.engine.calls).toHaveLength(2)
    const after = await world.core.router.call('mix.get', { channelId: world.channel.id })
    expect(after.kinds[0]?.problem).toBeNull()
  })

  it('waits twice as long after the second failure in a row, and starts again from the short wait after a success', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.publication', { ...POST, text: 'Use the code SAVE and get 90% off.' })
    withMix(mix())
    expect(await run()).toBe(0)
    world.clock.advance(MIX_RETRY_GAP_MS + 1000)
    expect(await run()).toBe(0)
    expect(world.engine.calls).toHaveLength(2)
    world.clock.advance(MIX_RETRY_GAP_MS + 1000) // 3 hours is not enough any more
    expect(await run()).toBe(0)
    expect(world.engine.calls).toHaveLength(2)
    script('draft.publication', POST)
    world.clock.advance(MIX_RETRY_GAP_MS)
    expect(await run()).toBe(1)
    expect((world.core.db.prepare('SELECT failures FROM mix_state').get() as { failures: number }).failures).toBe(0)
  })
})

describe('what the mix can never do', () => {
  it('leaves every post it prepares as a draft through many scans: no approval, no send, nothing published, nothing scheduled', async () => {
    world = makeWorld({ mode: 'auto' })
    script('draft.publication', POST)
    script('draft.update', UPDATE)
    for (let i = 0; i < 6; i += 1) await note(`Did thing ${i}`)
    withMix(mix({ kind: 'product_post', everyDays: 1 }, { kind: 'own_update', everyDays: 1 }, { kind: 'showcase', everyDays: 1 }))
    for (let i = 0; i < 12; i += 1) {
      world.clock.advance(2 * DAY)
      await run()
      for (const opp of drafts()) await world.core.router.call('opportunities.reject', { id: opp.id, reason: 'x' }).catch(() => undefined)
    }
    expect(world.engine.calls.length).toBeGreaterThan(3)
    expect(count('approvals')).toBe(0)
    expect(count('send_actions')).toBe(0)
    expect(world.connector.published).toHaveLength(0)
    expect((world.core.db.prepare("SELECT COUNT(*) AS n FROM opportunities WHERE scheduled_at IS NOT NULL").get() as { n: number }).n).toBe(0)
    expect((world.core.db.prepare("SELECT DISTINCT state FROM opportunities").all() as { state: string }[]).map((r) => r.state).sort()).toEqual(['cancelled'])
  })
})
