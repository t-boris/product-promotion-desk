// What the assistant teaches (DEC-013): a term is explained once, reminded of, and checked.

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiMethods } from '../../shared/api'
import type { TestCore } from '../testing/fakes'
import { assistantCalls, last, startDesk } from './assistant-fixture'

describe('the marketing assistant', () => {
  let app: TestCore
  let productId: string
  const desk = () => ({ app, productId })
  const { call, view, prompt, say } = assistantCalls(desk)

  beforeEach(async () => { ({ app, productId } = await startDesk()) })
  afterEach(async () => { await app.core.shutdown() })

  describe('teaching (DEC-013)', () => {
    const lesson = 'A segment is a group of buyers alike in what they need. It matters because one promise cannot fit all. Here these are busy parents.'
    const segment = (extra: object = {}) => [{ term: 'Segment', definition: 'A group of buyers alike in what they need.', lesson, ...extra }]
    const known = async () => (await view()).terms[0]

    it('explains a term in full once, then reminds of it in any product, and only names a remembered one', async () => {
      const definition = 'A group of buyers alike in what they need.'
      expect(last(await say('Who are they?', { terms: segment() })).terms).toEqual([{ term: 'Segment', definition, lesson, remembered: false }])
      expect(await known()).toMatchObject({ key: 'segment', state: 'explained', due: false, checkedAt: null })
      const first = productId
      productId = (await call('products.create', { name: 'Other', description: 'Another product' } as ApiMethods['products.create'][0])).id
      // The program decides that it is a reminder, whatever the AI returns, and keeps the definition of the lesson.
      expect(last(await say('And here?', { terms: segment({ term: 'SEGMENT', definition: 'Other words' }) })).terms).toEqual([{ term: 'Segment', definition, lesson: '', remembered: false }])
      expect(prompt()).toContain('{"term":"Segment","state":"explained"}')
      expect(prompt()).not.toContain('busy parents')
      productId = first
      await say('I know what a segment is', { knows: ['Segment'] })
      expect(last(await say('Go on', { terms: segment() })).terms).toEqual([{ term: 'Segment', definition, lesson: '', remembered: true }])
      // Asked for, the lesson comes back; and the list is the owner's to correct.
      expect(last(await say('What is a segment?', { terms: segment({ again: true }) })).terms[0]!.lesson).toBe(lesson)
      expect((await call('assistant.term', { productId, key: 'segment', state: 'repeat' })).terms[0]!.state).toBe('repeat')
      expect(last(await say('Go on', { terms: segment() })).terms[0]!.lesson).toBe(lesson)
      expect(await known()).toMatchObject({ state: 'explained' })
      expect((await call('assistant.term', { productId, key: 'segment', state: null })).terms).toEqual([])
      await expect(call('assistant.term', { productId, key: 'segment', state: 'x' as never })).rejects.toThrow('Choose what you know')
    })

    it('hands back a new term without its lesson, two lessons at once, and a check of a term that is not due', async () => {
      expect(last(await say('Go on', { terms: [{ term: 'Offer', definition: 'What is given.', lesson: '' }] })).status).toBe('failed')
      expect(last(await say('Go on', { terms: [...segment(), ...segment({ term: 'Offer' })] })).status).toBe('failed')
      expect(last(await say('Go on', { check: 'Segment' })).status).toBe('failed')
      expect((await view()).terms).toEqual([])
    })

    it('checks a term that came up again, in place of its question, and records what the answer showed', async () => {
      await say('Who?', { terms: segment() })
      expect(prompt()).toContain('"check" stays empty')
      await say('And?', { terms: segment() })
      const check = { check: 'segment', question: 'What is a segment, in your own words?', picks: [], terms: segment() }
      const asking = last(await say('Go on', check))
      expect(prompt()).toContain('["Segment"]')
      // The definition beside the question would answer it.
      expect(asking).toMatchObject({ check: { term: 'Segment', skipped: false }, terms: [] })
      expect(await known()).toMatchObject({ due: false })

      const right = last(await say('Buyers who need the same', { checked: 'remembered' }))
      expect(prompt()).toContain('checked whether the owner remembers "Segment"')
      expect(right.checked).toEqual({ term: 'Segment', remembered: true })
      expect(await known()).toMatchObject({ state: 'remembered', checkedAt: expect.any(String) })

      await call('assistant.term', { productId, key: 'segment', state: 'explained' })
      await say('And?', { terms: segment() })
      // Not again right after the last check.
      expect(last(await say('Go on', check)).status).toBe('failed')
      for (let i = 0; i < 4; i++) await say('Hm')
      await say('Go on', check)
      expect(last(await say('No idea', { checked: 'forgotten' })).status).toBe('failed')
      await say('And?', { terms: segment() })
      // Not again right after the last check.
      expect(last(await say('Go on', check)).status).toBe('failed')
      for (let i = 0; i < 4; i++) await say('Hm')
      await say('Go on', check)
      expect(last(await say('No idea', { checked: 'forgotten', terms: segment({ again: true }) }))).toMatchObject({ checked: { remembered: false }, terms: [{ lesson }] })
      expect(await known()).toMatchObject({ state: 'repeat' })
    })

    it('lets a check be passed over: nothing changes and the next answer is not judged', async () => {
      await say('Who?', { terms: segment() })
      await say('And?', { terms: segment() })
      const asking = last(await say('Go on', { check: 'Segment', question: 'What is a segment?' }))
      expect(last(await call('assistant.skipCheck', { productId, messageId: asking.id })).check).toEqual({ term: 'Segment', skipped: true })
      expect(last(await say('Let us work', { checked: 'forgotten' })).checked).toBeNull()
      expect(await known()).toMatchObject({ state: 'explained', due: false })
    })
  })
})
