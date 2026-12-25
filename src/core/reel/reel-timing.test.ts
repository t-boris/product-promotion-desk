// The rules of an AI video that need no application: the time of the scenes, the way of the frame, the subtitles, and what is said about a failure.

import { describe, expect, it } from 'vitest'
import { frameWay } from '../../shared/reel'
import { subtitlesOf, timing } from './assembly'
import { failureOf } from './google'
import { hashOf } from './store'

describe('time, frame and words', () => {
  it('gives every scene the time its words need and never more than the video has', () => {
    expect(timing([5, 5], [4, 6], 30)).toEqual({ seconds: [5, 6.3], tempo: 1 })
    const tight = timing([10, 10, 10], [9, 9, 10.5], 30)
    expect(tight?.tempo).toBe(1)
    expect((tight?.seconds ?? []).reduce((a, b) => a + b, 0)).toBeCloseTo(30, 5)
    expect(timing([10, 10, 10], [10.5, 10.5, 10.5], 30)?.tempo).toBeGreaterThan(1)
    expect(timing([10, 10, 10], [12, 12, 12], 30)).toBeNull()
  })

  it('moves the frame only inside the picture', () => {
    for (const move of ['in', 'out', 'left', 'right', 'up', 'down'] as const)
      for (const focus of [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0.4, y: 0.6 }]) {
        const way = frameWay({ width: 1080, height: 1920 }, { width: 1920, height: 1080 }, move, focus)
        for (const at of [way.from, way.to]) {
          const height = (at.width * 1080 * 1080) / 1920 / 1920
          expect(at.x).toBeGreaterThanOrEqual(0)
          expect(at.x + at.width).toBeLessThanOrEqual(1.0001)
          expect(at.y).toBeGreaterThanOrEqual(0)
          expect(at.y + height).toBeLessThanOrEqual(1.0001)
        }
      }
  })

  it('shows every word once, in order, for the whole time it is spoken', () => {
    const text = 'Завтра у сына день рождения, а дома ещё ничего не готово? Команда приедет утром и сама украсит дом.'
    const parts = subtitlesOf(text, 7, 52)
    expect(parts.map((p) => p.text).join(' ')).toBe(text)
    expect(parts[0]?.from).toBe(0)
    expect(parts.at(-1)?.to).toBe(7)
    expect(parts.every((p) => p.text.length <= 52 && p.to > p.from)).toBe(true)
  })

  it('never repeats a key in what it says about a failure', () => {
    expect(failureOf(400, 'x', 'bad key AIzaSyD-abc_123').message).not.toContain('AIza')
    expect(failureOf(402, 'payment_required', '').kind).toBe('money')
    expect(failureOf(429, '', '').kind).toBe('limit')
    expect(hashOf([1])).toBe(hashOf([1]))
  })
})
