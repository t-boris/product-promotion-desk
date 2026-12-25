import { describe, expect, it } from 'vitest'
import { FakeMetricsService } from './scheduler-fakes'
import { makeHarness } from './scheduler-harness'
import { MINUTE_MS } from './scheduler-timing'

describe('Scheduler: periodic tasks', () => {
  it('attempts scheduled publications on every tick and reconciles uncertain sends every 5 minutes', async () => {
    const h = makeHarness()
    await h.start()
    expect(h.sending.reconcileCalls).toBe(1)
    const dueBefore = h.sending.sendDueCalls

    for (let i = 0; i < 4; i++) await h.elapse(15_000)
    expect(h.sending.sendDueCalls - dueBefore).toBe(4)
    expect(h.sending.reconcileCalls).toBe(1)

    await h.elapse(5 * MINUTE_MS)
    expect(h.sending.reconcileCalls).toBe(2)
  })

  it('refreshes platform metrics for each active channel about once an hour', async () => {
    const h = makeHarness()
    const metrics = new FakeMetricsService()
    h.core.services.metrics = metrics
    const channel = h.channel()
    await h.start()
    expect(metrics.calls).toEqual([channel.id])

    await h.elapse(59 * MINUTE_MS)
    expect(metrics.calls).toHaveLength(1)
    await h.elapse(2 * MINUTE_MS)
    expect(metrics.calls).toHaveLength(2)
    expect(h.core.runs.list({ limit: 50 }).filter((r) => r.kind === 'metrics')).toHaveLength(2)
  })

  it('does not sweep the metrics of a channel the app does not read (DEC-034)', async () => {
    const h = makeHarness()
    const metrics = new FakeMetricsService()
    h.core.services.metrics = metrics
    h.channel({ target: '@brand', reads: false })
    const read = h.channel({ target: 'r/read' })
    await h.start()
    await h.elapse(2 * MINUTE_MS)
    expect(metrics.calls).toEqual([read.id])
  })

  it('looks again at confirmed posts on the scan interval, and tells the owner once of a post the site removed', async () => {
    const h = makeHarness()
    await h.start()
    expect(h.sending.standingCalls).toBeGreaterThan(0)
    expect(h.sink.sent.filter((n) => n.id.startsWith('standing:'))).toEqual([])

    h.sending.standingChanges = [{ actionId: 'act-1', channelId: 'c1', where: 'r/Laserengraving', url: 'https://www.reddit.com/r/x/comments/a/p/', from: 'live', to: 'removed', note: "Reddit's own filters removed it." }]
    await h.elapse(2 * MINUTE_MS)
    const told = h.sink.sent.filter((n) => n.id.startsWith('standing:'))
    expect(told).toHaveLength(1)
    expect(told[0]).toMatchObject({ id: 'standing:act-1:removed', kind: 'attention', title: 'Your post in r/Laserengraving was removed', body: "Reddit's own filters removed it." })

    h.sending.standingChanges = []
    await h.elapse(10 * MINUTE_MS)
    expect(h.sink.sent.filter((n) => n.id.startsWith('standing:'))).toHaveLength(1)
  })

  it('does not look at posts while automation is paused', async () => {
    const h = makeHarness()
    h.core.settings.setRaw('automation.paused', true)
    await h.start()
    const before = h.sending.standingCalls
    await h.elapse(10 * MINUTE_MS)
    expect(h.sending.standingCalls).toBe(before)
  })

  it('survives a failing background task without stopping the loop', async () => {
    const h = makeHarness()
    h.channel()
    h.sending.sendDuePublications = async () => {
      throw new Error('sending service exploded')
    }
    await h.start()
    await h.elapse(MINUTE_MS)

    expect(h.monitor.calls.length).toBeGreaterThan(0)
    const errors = h.core.log.list(50, 'error').filter((l) => l.message.includes('sending service exploded'))
    expect(errors).toHaveLength(1)
  })

  it('does no interval work after it was stopped', async () => {
    const h = makeHarness()
    h.channel()
    const automation = await h.start()
    const callsAtStop = h.monitor.calls.length
    const dueAtStop = h.sending.sendDueCalls

    await automation.stop()
    expect(h.timers.pending).toBe(0)
    await h.elapse(3 * 60 * MINUTE_MS)

    expect(h.monitor.calls).toHaveLength(callsAtStop)
    expect(h.sending.sendDueCalls).toBe(dueAtStop)
    expect(automation.state().running).toBe(false)
  })
})

describe('Scheduler: who follows and who liked', () => {
  it('asks for the readings that are due about once a minute, and not while automation is paused', async () => {
    const h = makeHarness()
    let scans = 0
    h.core.services.audience = { readDue: async () => ((scans += 1), 0) }
    await h.start()
    expect(scans).toBe(1)
    await h.elapse(MINUTE_MS)
    expect(scans).toBe(2)
    h.automation.setPaused(true)
    await h.elapse(5 * MINUTE_MS)
    expect(scans).toBe(2)
  })
})
