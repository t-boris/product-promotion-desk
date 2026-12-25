// What the acceptance check of the assistant found missing, gap by gap.

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppNotification } from '../pipeline/attention-notify'
import { webFinds } from '../research/testkit'
import type { TestCore } from '../testing/fakes'
import { assistantCalls, card, chat, improvement, last, place, searchCalls, soon, startDesk, step, story, summary } from './assistant-fixture'

const DAY = 86_400_000

describe('the marketing assistant', () => {
  let app: TestCore
  let productId: string
  const desk = () => ({ app, productId })
  const { call, view, asked, prompt, settled, say, open } = assistantCalls(desk)
  const { search, again, held } = searchCalls(desk)

  beforeEach(async () => { ({ app, productId } = await startDesk()) })
  afterEach(async () => { await app.core.shutdown() })

  describe('closing the gaps of the acceptance check', () => {
    let sent: AppNotification[]
    const titles = (): string[] => sent.map((item) => item.title.replace('VIVAA: ', ''))
    const assistant = () => app.core.services.assistant as unknown as { recover(): void; searchEnded(ref: object, ended: object): void }
    beforeEach(() => {
      sent = []
      app.core.services.assistant!.notifyThrough({ notify: (item) => sent.push(item) })
    })

    it('reports a source that did not work beside stories that were found, and asks for the owner (gap 1)', async () => {
      const studyId = last(await search(3, summary())).summary!.studyId
      sent.length = 0
      webFinds(app.engine, [{ ...story(9), url: 'https://news.test/a' }])
      const page = app.engine.scripts.get('research.search.page') as (task: { prompt: string }) => string
      app.engine.on('research.search.page', (task) => (task.prompt.includes('https://closed.test/b') ? JSON.stringify({ issue: 'login', finds: [] }) : page(task)))
      const now = last(await again(studyId, { links: [{ url: 'https://closed.test/b', channelId: null }] }))
      expect(now.summary).toMatchObject({ end: 'partial', added: 1, detail: 'A source of the search needs you to sign in.' })
      expect(prompt('assistant.summary')).toContain('"search":"partial"')
      expect(titles()).toEqual(['part of the search did not work, you are needed'])
      expect(sent[0]!.body).toBe('A source of the search needs you to sign in.')
    })

    it('asks for the owner when a search reached its limit, with stories or without (gap 2)', async () => {
      const study = await call('research.create', { productId, question: 'Who pays?' } as never) as { id: string }
      assistant().searchEnded({ productId, studyId: study.id }, { key: 'a', end: 'limit', added: 0, detail: null })
      expect(titles()).toEqual(['the search reached its limit and needs you'])
      app.engine.on('assistant.summary', JSON.stringify(summary({ judgement: null })))
      assistant().searchEnded({ productId, studyId: study.id }, { key: 'b', end: 'limit', added: 2, detail: null })
      await settled()
      expect(titles()).toEqual(['the search reached its limit and needs you', 'the search reached its limit and needs you'])
    })

    it('keeps the last judgement of the condition after a search without new stories (gap 3)', async () => {
      const first = last(await search(4, summary())).summary!
      webFinds(app.engine, [])
      const now = last(await again(first.studyId))
      expect(now).toMatchObject({ program: true, summary: { end: 'empty', added: 0 } })
      expect(now.summary!.judgement).toEqual(first.judgement)
      expect(asked('assistant.summary')).toHaveLength(1)
    })

    it('hides an answer that relied on or repeats a fact forgotten while it was written, and gives no title of it to the AI (gap 4)', async () => {
      const id = (await say('Чек 480 долларов', { remember: ['Чек 480 долларов.'] })).memory[0]!.id
      const release = held('assistant.chat', chat({ reply: 'При чеке 480 долларов начните с пакетов.', remember: ['Чек 480 долларов'], card: card({ question: 'Почему чек 480 долларов?' }) }))
      await call('assistant.send', { productId, text: 'Что дальше?', place })
      await soon()
      await call('assistant.memory.forget', { productId, id })
      release()
      const after = await settled()
      expect(last(after)).toMatchObject({ forgotten: true })
      expect(after.memory).toEqual([])
      await say('Продолжим')
      expect(prompt()).not.toContain('480')

      // The same for a proposal, and for one put aside before its fact was forgotten.
      const second = (await say('Работаем по выходным', { remember: ['Работают только по выходным.'] })).memory[0]!.id
      app.engine.on('assistant.first', JSON.stringify(step('Работают только по выходным: кому это важно', { basedOn: [`memory.${second}`] })))
      const shown = (await open()).proposal!.id
      const letGo = held('assistant.next', step('Проверить: работают только по выходным', { step: 'pain' }))
      await call('assistant.notNow', { productId, proposalId: shown })
      await soon()
      await call('assistant.memory.forget', { productId, id: second })
      letGo()
      expect(await settled()).toMatchObject({ proposal: null, proposalState: 'none' })
      app.engine.on('assistant.next', JSON.stringify(step('Prove the pain', { step: 'pain' })))
      await call('assistant.propose', { productId })
      expect((await settled()).proposal?.proposal?.title).toBe('Prove the pain')
      expect(prompt('assistant.next')).not.toContain('выходным')
    })

    it('hands back a judgement with a count of its own, in digits or words, and "met" on fewer stories than the minimum (gap 5)', async () => {
      const judged = (value: string, text: string, stories = ['S1', 'S2', 'S3']) => summary({ judgement: { value, text, stories } })
      let message = last(await search(4, judged('not_met', 'Об этом сказали 7 семей')))
      expect(message.status).toBe('failed')
      const retry = async (answer: object) => {
        app.engine.on('assistant.summary', JSON.stringify(answer))
        await call('assistant.retry', { productId, messageId: message.id })
        message = last(await settled())
        return message
      }
      expect((await retry(judged('not_met', 'Об этом сказали сто родителей'))).status).toBe('failed')
      expect((await retry(judged('not_met', 'Dozens of parents said so'))).status).toBe('failed')
      expect((await retry(judged('met', 'Уборка их не волновала', ['S1']))).summary!.judgement).toMatchObject({ value: 'too_early', text: '' })
    })

    it('repeats the number of the owner\'s condition in a judgement without handing it back (gap 5)', async () => {
      const done = last(await search(4, summary({ judgement: { value: 'met', text: 'Три семьи сказали, что уборка их не волновала', stories: ['S1', 'S2', 'S3'] } })))
      expect(done).toMatchObject({ status: 'done', summary: { judgement: { value: 'met' } } })
    })

    it('says after a restart that a proposal and a summary were cut off, once, and does not ask again by itself (gap 7)', async () => {
      const study = await call('research.create', { productId, question: 'Who pays?' } as never) as { id: string }
      held('assistant.first', step('Late'))
      await call('assistant.open', { productId })
      held('assistant.summary', summary())
      assistant().searchEnded({ productId, studyId: study.id }, { key: 'c', end: 'read', added: 2, detail: null })
      await soon()
      sent.length = 0
      assistant().recover()
      assistant().recover()
      const now = await view()
      expect(titles().sort()).toEqual(['the proposal is not ready, you are needed', 'the search has ended, but its summary needs you'])
      expect(now).toMatchObject({ proposalState: 'failed', unseen: true })
      app.clock.advance(2 * DAY)
      await call('assistant.open', { productId })
      expect(asked('assistant.first')).toHaveLength(1)
    })

    describe('checks', () => {
      const definition = 'A group of buyers alike in what they need.'
      const segment = (extra: object = {}) => [{ term: 'Segment', definition, lesson: `${definition} It matters because one promise cannot fit all.`, ...extra }]
      const check = { check: 'Segment', question: 'What is a segment, in your own words?', picks: [], reply: 'Good.' }
      beforeEach(async () => {
        await say('Who?', { terms: segment() })
        await say('And?', { terms: segment() })
      })

      it('makes the check the only question, without quick answers and without the definition (gap 8)', async () => {
        expect(last(await say('Go on', { ...check, reply: 'Good. Who bought last?' })).status).toBe('failed')
        expect(last(await say('Go on', { ...check, reply: `It is a group of buyers alike in what they need.` })).status).toBe('failed')
        expect(last(await say('Go on', { ...check, picks: ['Mothers', 'Fathers'] }))).toMatchObject({ status: 'done', picks: [], check: { term: 'Segment' } })
      })

      it('leaves eight messages between two checks (gap 8)', async () => {
        await say('Go on', check)
        await say('Later')
        await call('assistant.term', { productId, key: 'segment', state: 'explained' })
        await say('And?', { terms: segment() })
        await say('Hm')
        // Seven messages stand between the check and the answer being written: one too few.
        expect(last(await say('Go on', check)).status).toBe('failed')
        await say('Hm')
        expect(last(await say('Go on', check))).toMatchObject({ status: 'done', check: { term: 'Segment' } })
      })

      it('takes the button "I do not remember" as forgotten whatever the AI says, and explains again (gap 9)', async () => {
        app.core.settings.updateApp({ language: 'ru' })
        await say('Go on', check)
        expect(last(await say('Не помню', { checked: null })).status).toBe('failed')
        await call('assistant.term', { productId, key: 'segment', state: 'explained' })
        app.engine.on('assistant.chat', JSON.stringify(chat({ checked: 'remembered', terms: segment({ again: true }) })))
        await call('assistant.retry', { productId, messageId: last(await view()).id })
        const now = await settled()
        expect(last(now)).toMatchObject({ checked: { term: 'Segment', remembered: false }, terms: [{ lesson: expect.stringContaining('one promise') }] })
        expect(now.terms[0]!.state).toBe('repeat')
      })
    })

    it('lets a step back when the facts change, though the fact behind it was already gone at "Not now" (gap 10)', async () => {
      const study = await call('research.create', { productId, question: 'Who pays?' } as never) as { id: string }
      app.engine.on('assistant.first', JSON.stringify(step('Go on with the study', { basedOn: [`research.study.${study.id}`] })))
      const shown = (await open()).proposal!.id
      await call('research.delete', { productId, studyId: study.id })
      await call('assistant.notNow', { productId, proposalId: shown })
      await settled()
      expect(prompt('assistant.next')).toContain('"title":"Go on with the study"')
      await call('products.update', { id: productId, description: 'Something else' })
      app.engine.on('assistant.next', JSON.stringify(step('Ask who pays')))
      await call('assistant.propose', { productId })
      expect((await settled()).proposal?.proposal?.step).toBe('who')
    })

    it('offers a proposal to improve the application with a proposal and with a summary, on its own account (gap 11)', async () => {
      app.engine.on('assistant.first', JSON.stringify(step('Compare the prices', { where: 'none', improvement })))
      expect((await open()).proposal!.improvement).toMatchObject({ title: improvement.title, basis: 'assistant' })
      const done = last(await search(4, summary({ improvement: { ...improvement, title: 'Анкета для клиентов' } })))
      expect(done.improvement).toMatchObject({ title: 'Анкета для клиентов', basis: 'assistant' })
    })

    it('does not offer the same improvement twice, however long ago, unless the owner asks for it (gap 12)', async () => {
      expect(last(await say('Цены?', { improvement })).improvement).not.toBeNull()
      for (let i = 0; i < 17; i++) await say('Дальше')
      expect(prompt()).toContain('<offered_improvements>')
      expect(last(await say('Ещё', { improvement: { ...improvement, title: 'Сравнение цен' } })).status).toBe('failed')
      expect(last(await say('Дай файл ещё раз', { improvement: { ...improvement, asked: true } })).improvement).not.toBeNull()
    })
  })
})
