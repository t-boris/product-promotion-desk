// The step runner is shared by every back end of the browser service, so what it refuses, what it does first and what it says are pinned here
// on a driver that records every call: the host check before any input, real input before scripts, a script only as the fallback.

import { describe, expect, it } from 'vitest'
import { dialogScrollPointScript, scrollStateScript } from './page-scripts'
import { runPageStep, type StepDriver } from './step-runner'
import { answersInOrder as then, fake, HOSTS, on, run, useFixedPacing } from './step-runner-fixture'

useFixedPacing()

describe('a scroll', () => {
  const at = (top: number, max = 2000, inner = false) => ({ ok: true, top, max, inner, vw: 1000, vh: 700 })

  it('is refused on a page that is not the platform, before any input', async () => {
    const f = fake('https://evil.example/')
    const result = await run(f, { do: 'scroll', direction: 'down', amount: 'screen' })
    expect(result.status).toBe('wrong_host')
    expect(f.calls).toEqual([])
  })

  it('turns the wheel down over the middle of the page by most of a screen, and says where the page is', async () => {
    const f = fake()
    on(f, scrollStateScript(400, 300), at(0))
    then(f, scrollStateScript(500, 350), at(0), at(560))
    const result = await run(f, { do: 'scroll', direction: 'down', amount: 'screen' })
    expect(result.status).toBe('done')
    expect(result.detail).toBe('It is now 28% of the way down. There is more below.')
    const wheels = f.calls.filter((c) => c.startsWith('wheel:'))
    expect(wheels.every((c) => c.startsWith('wheel:500,350,'))).toBe(true)
    expect(wheels.map((c) => Number(c.split(',')[2])).reduce((a, b) => a + b, 0)).toBe(560)
  })

  it('turns the wheel over the list of the open dialog when the step asks for it, so the list moves and not the page behind it', async () => {
    const f = fake()
    on(f, scrollStateScript(400, 300), at(0))
    // The dialog stands to the right of the middle of the window: its box is where the wheel goes.
    on(f, dialogScrollPointScript(), { ok: true, x: 780, y: 420 })
    then(f, scrollStateScript(780, 420), at(0, 900, true), at(560, 900, true))
    const result = await run(f, { do: 'scroll', direction: 'down', amount: 'screen', dialog: true })
    expect(result).toEqual({ status: 'done', detail: 'It is now 62% of the way down (the box under the pointer, not the whole page). There is more below.' })
    const wheels = f.calls.filter((c) => c.startsWith('wheel:'))
    expect(wheels.length).toBeGreaterThan(0)
    expect(wheels.every((c) => c.startsWith('wheel:780,420,'))).toBe(true)
  })

  it('turns it over the middle of the page when no dialog is open, when the point is outside the window, and whenever the step does not ask', async () => {
    for (const answer of [{ ok: false }, { ok: true, x: 5000, y: 420 }, { ok: true }, undefined]) {
      const f = fake()
      on(f, scrollStateScript(400, 300), at(0))
      if (answer) on(f, dialogScrollPointScript(), answer)
      then(f, scrollStateScript(500, 350), at(0), at(560))
      await run(f, { do: 'scroll', direction: 'down', amount: 'screen', dialog: true })
      expect(f.calls.filter((c) => c.startsWith('wheel:')).every((c) => c.startsWith('wheel:500,350,'))).toBe(true)
    }
    const plain = fake()
    on(plain, scrollStateScript(400, 300), at(0))
    on(plain, dialogScrollPointScript(), { ok: true, x: 780, y: 420 })
    then(plain, scrollStateScript(500, 350), at(0), at(560))
    const asked: string[] = []
    const driver: StepDriver = { ...plain.driver, read: async <T>(script: string): Promise<T> => (asked.push(script), plain.driver.read<T>(script)) }
    await runPageStep(driver, { do: 'scroll', direction: 'down', amount: 'screen' }, HOSTS)
    expect(plain.calls.filter((c) => c.startsWith('wheel:')).every((c) => c.startsWith('wheel:500,350,'))).toBe(true)
    // The dialog is not even asked about.
    expect(asked).toContain(scrollStateScript(500, 350))
    expect(asked).not.toContain(dialogScrollPointScript())
  })

  it('half a screen is half of that, and up turns the other way', async () => {
    const f = fake()
    on(f, scrollStateScript(400, 300), at(0))
    then(f, scrollStateScript(500, 350), at(800), at(660))
    const result = await run(f, { do: 'scroll', direction: 'up', amount: 'half' })
    const turns = f.calls.filter((c) => c.startsWith('wheel:')).map((c) => Number(c.split(',')[2]))
    expect(turns.every((dy) => dy < 0)).toBe(true)
    expect(turns.reduce((a, b) => a + b, 0)).toBe(-280)
    expect(result.detail).toBe('It is now 33% of the way down. There is more above.')
  })

  it('says when the page did not move because it is already at the end', async () => {
    const f = fake()
    on(f, scrollStateScript(400, 300), at(1300))
    on(f, scrollStateScript(500, 350), at(1300))
    const result = await run(f, { do: 'scroll', direction: 'down', amount: 'screen' })
    expect(result.status).toBe('done')
    expect(result.detail).toMatch(/did not move: it is already at the bottom/)
  })

  it('says when it is the box under the pointer that moved, not the whole page', async () => {
    const f = fake()
    on(f, scrollStateScript(400, 300), at(0))
    then(f, scrollStateScript(500, 350), at(0, 600, true), at(300, 600, true))
    const result = await run(f, { do: 'scroll', direction: 'down', amount: 'screen' })
    expect(result.detail).toMatch(/the box under the pointer, not the whole page/)
  })
})
