// The recording driver that the step-runner*.test.ts files share. Not part of the application: only tests import this file.

import { afterEach, beforeEach } from 'vitest'
import type { PageStep } from '../core/ports'
import { mouseSeenScript, mouseWatchScript, scriptClickScript } from './page-scripts'
import { pacing, runPageStep, type StepDriver } from './step-runner'

export const HOSTS = ['facebook.com']

/** The waits a person's hands take are recorded and not waited for; the randomness is fixed so a path is the same every time. */
export const waits: number[] = []
const realSleep = pacing.sleep
const realRandom = pacing.random

/** Records the waits and fixes the randomness for every test of the file that calls it, and puts the real ones back afterwards. */
export function useFixedPacing(): void {
  beforeEach(() => {
    waits.length = 0
    pacing.sleep = async (ms) => void waits.push(ms)
    pacing.random = () => 0.5
  })
  afterEach(() => {
    pacing.sleep = realSleep
    pacing.random = realRandom
  })
}

export interface Fake {
  driver: StepDriver
  calls: string[]
  /** Answers by script text; a script that is not listed answers { ok: false }. */
  answers: Map<string, unknown>
  /** Answers given once each, in order, before `answers` (a page that changes while it is scrolled). */
  sequences: Map<string, unknown[]>
  url: string
  attachError: Error | null
}

export function fake(url = 'https://www.facebook.com/r.php'): Fake {
  const state: Fake = {
    calls: [],
    answers: new Map(),
    sequences: new Map(),
    url,
    attachError: null,
    driver: undefined as unknown as StepDriver
  }
  state.driver = {
    currentUrl: () => state.url,
    read: async <T>(script: string): Promise<T> => {
      const queued = state.sequences.get(script)
      if (queued && queued.length > 0) {
        state.calls.push('read:answered')
        return queued.shift() as T
      }
      state.calls.push(`read:${[...state.answers.keys()].includes(script) ? 'answered' : 'unanswered'}`)
      return (state.answers.has(script) ? state.answers.get(script) : { ok: false }) as T
    },
    pressKey: async (key) => void state.calls.push(`key:${key}`),
    mouseMove: async (x, y) => void state.calls.push(`move:${x},${y}`),
    mouseClick: async (x, y) => void state.calls.push(`mouse:${x},${y}`),
    wheel: async (x, y, dy) => void state.calls.push(`wheel:${x},${y},${dy}`),
    insertText: async (text) => void state.calls.push(`insert:${text}`),
    focus: async () => void state.calls.push('focus'),
    attachFile: async (_expression, paths, what) => {
      state.calls.push(`attach:${what}:${paths.join('|')}`)
      if (state.attachError) throw state.attachError
    }
  }
  return state
}

export const run = (f: Fake, step: PageStep) => runPageStep(f.driver, step, HOSTS)
export const on = (f: Fake, script: string, answer: unknown): void => void f.answers.set(script, answer)
/** Test files import it as `then`. It is not exported under that name: a module that exports `then` looks like a promise to `await import()`. */
export const answersInOrder = (f: Fake, script: string, ...answers: unknown[]): void => void f.sequences.set(script, answers)

/**
 * A page that watches the way the real one does: `mouseWatchScript` arms the listener and zeroes the count, a press that arrives while it is armed
 * is counted, and `mouseSeenScript` reads the count. A press the page drops (a tab that is not drawn) is not counted.
 */
export function watchingPage(f: Fake, options: { drops?: (press: number) => boolean } = {}) {
  const page = { armed: false, count: 0, presses: 0, scripted: 0, arms: 0 }
  const inner = f.driver.read
  const arm = (): { ok: boolean } => {
    page.armed = true
    page.count = 0
    page.arms += 1
    return { ok: true }
  }
  const read = async <T>(script: string): Promise<T> => {
    if (script === mouseWatchScript()) return arm() as T
    if (script === mouseSeenScript()) return { ok: page.count > 0 } as T
    if (script === scriptClickScript('e1')) page.scripted += 1
    return inner<T>(script)
  }
  const mouseClick = async (x: number, y: number): Promise<void> => {
    f.calls.push(`mouse:${x},${y}`)
    page.presses += 1
    if (page.armed && !options.drops?.(page.presses)) page.count += 1
  }
  f.driver = { ...f.driver, read, mouseClick }
  return page
}
