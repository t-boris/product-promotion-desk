import { describe, expect, it } from 'vitest'
import { TEST_SCHEDULER, makeHarness } from '../pipeline/scheduler-harness'
import { TicketError } from '../ports'
import type { DeskGate } from '../services'
import { makeTestCore } from '../testing/fakes'

/** A desk the test moves by hand: the active computer, one handing over, one that does not hold the work. */
function deskGate(): DeskGate & { set(state: 'active' | 'handing-over' | 'elsewhere'): void } {
  let state: 'active' | 'handing-over' | 'elsewhere' = 'active'
  return {
    isActiveComputer: () => state !== 'elsewhere',
    acceptsNewWork: () => state === 'active',
    set: (next) => void (state = next)
  }
}

const params = { actionId: 'a1', contentHash: 'h', accountId: 'acc', destination: 'd' }

describe('one active computer', () => {
  it('a computer that does not hold the work starts no automation, and starts it once it becomes the active one', async () => {
    const h = makeHarness()
    const desk = deskGate()
    h.core.services.desk = desk
    desk.set('elsewhere')
    await h.start()
    expect(h.automation.started()).toBe(false)
    expect(h.sending.reconcileCalls).toBe(0)
    desk.set('active')
    await h.start()
    expect(h.automation.started()).toBe(true)
    expect(h.sending.reconcileCalls).toBe(1)
    await h.core.shutdown()
  })

  it('nothing periodic runs on a computer that does not hold the work or hands it over, not even what runs while paused', async () => {
    const h = makeHarness()
    const desk = deskGate()
    h.core.services.desk = desk
    let kept = 0
    h.sending.keepOwnSchedules = async () => {
      kept += 1
      return 0
    }
    h.channel()
    await h.start()
    expect(h.log.filter((line) => line.startsWith('monitor:'))).toHaveLength(1)
    h.automation.setPaused(true)
    await h.elapse(TEST_SCHEDULER.tickMs)
    const before = kept
    expect(before).toBeGreaterThan(0)

    for (const state of ['handing-over', 'elsewhere'] as const) {
      desk.set(state)
      await h.elapse(TEST_SCHEDULER.tickMs * 4)
      expect(kept, state).toBe(before)
    }
    desk.set('active')
    await h.elapse(TEST_SCHEDULER.tickMs)
    expect(kept).toBeGreaterThan(before)
    await h.core.shutdown()
  })

  it('scheduled checks of channels do not start on a computer that does not hold the work', async () => {
    const h = makeHarness()
    const desk = deskGate()
    h.core.services.desk = desk
    h.channel()
    await h.start()
    const checks = (): number => h.log.filter((line) => line.startsWith('monitor:')).length
    expect(checks()).toBe(1)
    desk.set('elsewhere')
    await h.elapse(3 * 60 * 60_000)
    expect(checks()).toBe(1)
    desk.set('active')
    await h.elapse(TEST_SCHEDULER.tickMs)
    expect(checks()).toBe(2)
    await h.core.shutdown()
  })

  it('a send ticket is neither issued nor honoured on a computer that does not hold the work; a hand-over lets the send in progress finish', () => {
    const { core } = makeTestCore()
    const desk = deskGate()
    core.services.desk = desk
    const ticket = core.tickets.issue(params)
    desk.set('handing-over')
    expect(() => core.tickets.assertValid(ticket)).not.toThrow()
    expect(core.acceptsNewWork()).toBe(false)
    desk.set('elsewhere')
    expect(() => core.tickets.assertValid(ticket)).toThrow(TicketError)
    expect(() => core.tickets.issue(params)).toThrow('The work is on another computer, so nothing is sent from this one.')
  })
})
