import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonOrUndefined, noteProblem, setProblemSink } from './problems'

afterEach(() => {
  setProblemSink(null)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('noteProblem', () => {
  it('gives the line and the words of the error to the log', () => {
    const lines: string[] = []
    setProblemSink((source, text) => lines.push(`${source}|${text}`))
    noteProblem('facebook', 'The cover was not taken', new Error('timeout'))
    noteProblem('vault', 'The file cannot be read')
    expect(lines).toEqual(['facebook|The cover was not taken: timeout', 'vault|The file cannot be read'])
  })

  it('writes the same line once, and again after a while', () => {
    vi.useFakeTimers()
    const lines: string[] = []
    setProblemSink((_source, text) => lines.push(text))
    noteProblem('browser', 'closed')
    noteProblem('browser', 'closed')
    expect(lines).toHaveLength(1)
    vi.advanceTimersByTime(11 * 60_000)
    noteProblem('browser', 'closed')
    expect(lines).toHaveLength(2)
  })

  it('gives the log what was said before it was open', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    noteProblem('vault', 'The file cannot be read')
    expect(warn).toHaveBeenCalledTimes(1)
    const lines: string[] = []
    setProblemSink((source, text) => lines.push(`${source}|${text}`))
    expect(lines).toEqual(['vault|The file cannot be read'])
  })

  it('goes to the console when the log itself fails, and never throws', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    setProblemSink(() => {
      throw new Error('The database connection is not open')
    })
    expect(() => noteProblem('scheduler', 'late')).not.toThrow()
    expect(warn).toHaveBeenCalledWith('[scheduler] late')
  })
})

it('reads JSON or gives undefined', () => {
  expect(jsonOrUndefined('{"a":1}')).toEqual({ a: 1 })
  expect(jsonOrUndefined('a page of an error')).toBeUndefined()
})
