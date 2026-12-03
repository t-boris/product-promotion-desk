// A few tasks at a time (`limiter.ts`), as `media.read` reads the pieces of videos.

import { describe, expect, it } from 'vitest'
import { createLimiter } from './limiter'

/** A task the test finishes by hand, which counts how many run at once. */
function gated(count: { now: number; peak: number }, fail = false) {
  let finish: () => void = () => undefined
  const done = new Promise<void>((resolve) => (finish = resolve))
  const task = async (): Promise<string> => {
    count.now += 1
    count.peak = Math.max(count.peak, count.now)
    await done
    count.now -= 1
    if (fail) throw new Error('The read failed.')
    return 'read'
  }
  return { task, finish }
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('a few tasks at a time', () => {
  it('runs at most four at once, and the waiting ones in turn', async () => {
    const run = createLimiter(4, 8, () => new Error('busy'))
    const count = { now: 0, peak: 0 }
    const tasks = Array.from({ length: 12 }, () => gated(count))
    const answers = tasks.map((t) => run(t.task))
    await tick()
    expect(count.now).toBe(4)
    for (const t of tasks) {
      t.finish()
      await tick()
    }
    expect(await Promise.all(answers)).toHaveLength(12)
    expect(count.peak).toBe(4)
  })

  it('refuses at once a task beyond the few waiting', async () => {
    const run = createLimiter(2, 1, () => new Error('busy'))
    const count = { now: 0, peak: 0 }
    const tasks = Array.from({ length: 3 }, () => gated(count))
    const answers = tasks.map((t) => run(t.task))
    await expect(run(async () => 'late')).rejects.toThrow('busy')
    for (const t of tasks) t.finish()
    expect(await Promise.all(answers)).toEqual(['read', 'read', 'read'])
  })

  it('hands the place of a finished task to the one waiting, before a newcomer that comes at any moment after', async () => {
    // The newcomer is sent 0 to 5 microtasks after the task finished: one of these lands between the task giving its place up and the waiter
    // taking it, where a limiter that gives the place back (instead of handing it on) lets the newcomer in first.
    for (let ticks = 0; ticks <= 5; ticks += 1) {
      // Two may wait: a newcomer sent before the task finished waits too (behind the waiter).
      const run = createLimiter(1, 2, () => new Error('busy'))
      const count = { now: 0, peak: 0 }
      const order: string[] = []
      const first = gated(count)
      const done = run(first.task)
      const waiter = run(async () => order.push('waiter'))
      first.finish()
      let later: Promise<void> = Promise.resolve()
      for (let i = 0; i < ticks; i += 1) later = later.then(() => undefined)
      const newcomer = later.then(() => run(async () => order.push('newcomer')))
      await Promise.all([done, waiter, newcomer])
      expect(order, `newcomer ${ticks} microtasks after`).toEqual(['waiter', 'newcomer'])
    }
  })

  it('gives the place of a failed task back, so the next one runs', async () => {
    const run = createLimiter(1, 8, () => new Error('busy'))
    const count = { now: 0, peak: 0 }
    const failing = Array.from({ length: 5 }, () => gated(count, true))
    const failed = failing.map((t) => run(t.task).catch((error: Error) => error.message))
    const last = run(async () => 'after')
    for (const t of failing) {
      t.finish()
      await tick()
    }
    expect(await Promise.all(failed)).toEqual(Array(5).fill('The read failed.'))
    expect(await last).toBe('after')
  })
})
